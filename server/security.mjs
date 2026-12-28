// ============================================================================
// KSG ENTERPRISE SECURITY, INTRUSION DETECTION & SELF-PROTECTION ENGINE
// Provides:
//  - Hardened Security Headers & Strict Origin/CSRF Enforcement
//  - Sliding-Window Rate Limiting (per-IP & per-endpoint tier)
//  - Brute-Force Login Protection & Automatic Account Lockout
//  - Application-Layer WAF (SQLi, XSS, Path Traversal, Prototype Pollution)
//  - Self-Protection & Automatic Breach Containment:
//      * Auto-quarantines attacking IPs into persistent blocklist
//      * Auto-suspends compromised accounts after repeated privilege violations
//      * Auto-triggers Emergency Lockdown Circuit Breaker during attack storms
//      * Global Session Epoch Rotation (instant worldwide session invalidation)
//  - Tamper-Evident SHA-256 Hash-Chained Audit Ledger Verification
// ============================================================================

import crypto from 'node:crypto';

const RATE_BUCKETS = new Map();
const IP_THREAT_SCORES = new Map();
const USER_VIOLATION_WINDOW = new Map();
const RECENT_ATTACK_TIMESTAMPS = [];

// Periodically prune stale in-memory buckets to prevent memory growth under 1M+ traffic
let lastPruneAt = Date.now();
function pruneMemoryMaps(now) {
  if (now - lastPruneAt < 60_000) return;
  lastPruneAt = now;
  for (const [key, bucket] of RATE_BUCKETS.entries()) {
    if (now > bucket.resetAt + 60_000) RATE_BUCKETS.delete(key);
  }
  for (const [ip, rec] of IP_THREAT_SCORES.entries()) {
    if (now - rec.updatedAt > 3600_000) IP_THREAT_SCORES.delete(ip);
  }
  for (const [uid, list] of USER_VIOLATION_WINDOW.entries()) {
    const fresh = list.filter((ts) => now - ts < 600_000);
    if (fresh.length === 0) USER_VIOLATION_WINDOW.delete(uid);
    else USER_VIOLATION_WINDOW.set(uid, fresh);
  }
  while (RECENT_ATTACK_TIMESTAMPS.length > 0 && now - RECENT_ATTACK_TIMESTAMPS[0] > 120_000) {
    RECENT_ATTACK_TIMESTAMPS.shift();
  }
}

// High-precision exploit signatures (tuned to avoid false positives on normal KSG names/comments)
const ATTACK_RULES = [
  {
    category: 'SQL_INJECTION',
    severity: 'critical',
    score: 35,
    pattern:
      /(?:\bunion\s+(?:all\s+)?select\b|\bselect\b[\s\S]{1,40}\bfrom\s+(?:users|sqlite_master|pg_catalog|information_schema)\b|;\s*(?:drop|alter|truncate|delete|attach)\s+(?:table|database)\b|'\s*or\s*'?\d+'?\s*=\s*'?\d+|\bsleep\s*\(\s*\d+\s*\)|\bbenchmark\s*\()/i,
  },
  {
    category: 'XSS_SCRIPT_INJECTION',
    severity: 'high',
    score: 30,
    pattern: /(?:<\s*script\b[^>]*>|javascript\s*:|on(?:error|load|click|mouseover)\s*=\s*['"]?[\w(]|<\s*iframe\b[^>]*src\s*=)/i,
  },
  {
    category: 'PATH_TRAVERSAL_OR_SECRET_PROBE',
    severity: 'critical',
    score: 35,
    pattern: /(?:\.\.[\\/]\.\.[\\/]|%2e%2e(?:%2f|%5c)|\/etc\/passwd|\/\.env(?:\.|\/|\b|$)|\/\.git\/|\/wp-admin|\/wp-login\.php|\/phpmyadmin|\/xmlrpc\.php)/i,
  },
  {
    category: 'PROTOTYPE_POLLUTION',
    severity: 'critical',
    score: 35,
    pattern: /(?:"__proto__"|"constructor"\s*:\s*\{[^}]*"prototype"|\.__proto__\b)/i,
  },
];

export const LOCKDOWN_BLOCKED_PATHS = [
  /^\/api\/director\/decide$/,
  /^\/api\/lower-kabete\/(?:head|sdaa|dg)\/decide$/,
  /^\/api\/director\/signature$/,
  /^\/api\/lower-kabete\/signature$/,
  /^\/api\/certificates\/generate$/,
  /^\/api\/users(?:\/|$)/,
  /^\/api\/campuses(?:\/|$)/,
  /^\/api\/classes(?:\/|$)/,
];

export function initSecurityTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS security_incidents (
      id TEXT PRIMARY KEY,
      severity TEXT NOT NULL,
      category TEXT NOT NULL,
      client_ip TEXT,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      request_method TEXT,
      request_path TEXT,
      summary TEXT NOT NULL,
      evidence TEXT DEFAULT '{}',
      auto_action_taken TEXT,
      resolved INTEGER NOT NULL DEFAULT 0,
      resolved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      resolved_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS security_blocked_ips (
      ip_address TEXT PRIMARY KEY,
      reason TEXT NOT NULL,
      threat_score INTEGER NOT NULL DEFAULT 30,
      blocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      is_permanent INTEGER NOT NULL DEFAULT 0,
      blocked_by TEXT NOT NULL DEFAULT 'AUTO_DEFENSE'
    );

    CREATE TABLE IF NOT EXISTS security_login_attempts (
      id TEXT PRIMARY KEY,
      identifier TEXT NOT NULL,
      client_ip TEXT NOT NULL,
      succeeded INTEGER NOT NULL DEFAULT 0,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Add hardening columns to users and audit_logs idempotently
  const userCols = new Set(db.prepare('PRAGMA table_info(users)').all().map((c) => c.name));
  if (!userCols.has('token_version')) db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  if (!userCols.has('failed_login_attempts')) db.exec('ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0;');
  if (!userCols.has('locked_until')) db.exec('ALTER TABLE users ADD COLUMN locked_until TEXT;');
  if (!userCols.has('last_login_at')) db.exec('ALTER TABLE users ADD COLUMN last_login_at TEXT;');
  if (!userCols.has('last_login_ip')) db.exec('ALTER TABLE users ADD COLUMN last_login_ip TEXT;');

  const auditCols = new Set(db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name));
  if (!auditCols.has('prev_hash')) db.exec('ALTER TABLE audit_logs ADD COLUMN prev_hash TEXT;');
  if (!auditCols.has('entry_hash')) db.exec('ALTER TABLE audit_logs ADD COLUMN entry_hash TEXT;');

  // High-concurrency performance indexes (1M+ scale readiness)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_sec_incidents_created ON security_incidents(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sec_incidents_ip ON security_incidents(client_ip, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sec_login_lookup ON security_login_attempts(identifier, client_ip, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_participants_campus_reg ON participants(campus_id, registration_number);
    CREATE INDEX IF NOT EXISTS idx_participants_email_lower ON participants(lower(email));
    CREATE INDEX IF NOT EXISTS idx_participants_user_id ON participants(user_id);
    CREATE INDEX IF NOT EXISTS idx_enrolments_campus_status ON participant_enrolments(campus_id, workflow_status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_certificates_serial_upper ON certificates(upper(serial_number));
    CREATE INDEX IF NOT EXISTS idx_certificates_status_updated ON certificates(status, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_certificates_campus_status ON certificates(campus_id, status);
    CREATE INDEX IF NOT EXISTS idx_certificates_participant ON certificates(participant_id, status);
    CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_campus_created ON audit_logs(campus_id, created_at DESC);
  `);

  // Initialize global security defense state in system_settings (campus_id NULL = global)
  const existing = db.prepare("SELECT id FROM system_settings WHERE campus_id IS NULL AND setting_key = 'security_defense'").get();
  if (!existing) {
    db.prepare(
      `INSERT INTO system_settings (id, campus_id, setting_key, setting_value, description)
       VALUES (?, NULL, 'security_defense', ?, 'Global self-protection, lockdown circuit breaker, and session epoch')`
    ).run(
      crypto.randomUUID(),
      JSON.stringify({
        lockdown_enabled: false,
        lockdown_reason: null,
        lockdown_triggered_at: null,
        lockdown_triggered_by: null,
        session_epoch: 1,
        auto_lockdown_threshold: 25,
        max_failed_logins: 5,
        lockout_minutes: 15,
      })
    );
  }
}

export function getSecurityDefenseState(db) {
  const row = db.prepare("SELECT setting_value FROM system_settings WHERE campus_id IS NULL AND setting_key = 'security_defense'").get();
  if (!row) {
    return {
      lockdown_enabled: false,
      lockdown_reason: null,
      lockdown_triggered_at: null,
      lockdown_triggered_by: null,
      session_epoch: 1,
      auto_lockdown_threshold: 25,
      max_failed_logins: 5,
      lockout_minutes: 15,
    };
  }
  try {
    return JSON.parse(row.setting_value);
  } catch {
    return { lockdown_enabled: false, session_epoch: 1, auto_lockdown_threshold: 25, max_failed_logins: 5, lockout_minutes: 15 };
  }
}

export function updateSecurityDefenseState(db, patch, updatedBy = null) {
  const current = getSecurityDefenseState(db);
  const next = { ...current, ...patch };
  const row = db.prepare("SELECT id FROM system_settings WHERE campus_id IS NULL AND setting_key = 'security_defense'").get();
  if (row) {
    db.prepare("UPDATE system_settings SET setting_value = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
      JSON.stringify(next),
      updatedBy,
      row.id
    );
  } else {
    db.prepare(
      "INSERT INTO system_settings (id, campus_id, setting_key, setting_value, updated_by) VALUES (?, NULL, 'security_defense', ?, ?)"
    ).run(crypto.randomUUID(), JSON.stringify(next), updatedBy);
  }
  return next;
}

export function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return { allowed: true, origin: null };
  try {
    const o = new URL(origin);
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
    if (o.host.toLowerCase() === reqHost) return { allowed: true, origin };
    if (o.hostname === 'localhost' || o.hostname === '127.0.0.1') return { allowed: true, origin };
    if (o.hostname.endsWith('.vercel.app') && o.hostname.startsWith('certificate-system')) {
      return { allowed: true, origin };
    }
    const configured = process.env.VITE_PUBLIC_APP_URL;
    if (configured) {
      const cfgUrl = new URL(configured);
      if (o.host.toLowerCase() === cfgUrl.host.toLowerCase()) return { allowed: true, origin };
    }
    return { allowed: false, origin };
  } catch {
    return { allowed: false, origin };
  }
}

export function buildSecurityHeaders(req, extra = {}) {
  const { allowed, origin } = isAllowedOrigin(req);
  const headers = {
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'X-DNS-Prefetch-Control': 'off',
    Vary: 'Origin, Accept-Encoding',
    ...extra,
  };
  if (allowed && origin) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, PUT, DELETE, OPTIONS';
    headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
  }
  return headers;
}

export function checkRateLimit(ip, pathname, method) {
  const now = Date.now();
  pruneMemoryMaps(now);

  // Classify endpoint tier
  let tier = 'api_read';
  let maxRequests = 300;
  let windowMs = 60_000;

  if (pathname.startsWith('/api/auth/login') || pathname.startsWith('/api/auth/forgot-password') || pathname.startsWith('/api/auth/reset-password') || pathname.startsWith('/api/auth/register-participant')) {
    tier = 'auth_strict';
    maxRequests = Number(process.env.KSG_AUTH_RATE_LIMIT || 40);
    windowMs = 15 * 60_000;
  } else if (pathname.startsWith('/api/public/verify')) {
    tier = 'public_verify';
    maxRequests = 180;
    windowMs = 60_000;
  } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    tier = 'api_write';
    maxRequests = 120;
    windowMs = 60_000;
  }

  const key = `${tier}:${ip}`;
  let bucket = RATE_BUCKETS.get(key);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + windowMs };
    RATE_BUCKETS.set(key, bucket);
  }
  bucket.count += 1;

  const remaining = Math.max(0, maxRequests - bucket.count);
  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));

  return {
    allowed: bucket.count <= maxRequests,
    tier,
    limit: maxRequests,
    remaining,
    retryAfterSec,
    headers: {
      'X-RateLimit-Limit': String(maxRequests),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(Math.ceil(bucket.resetAt / 1000)),
    },
  };
}

export function isIpQuarantined(db, ip) {
  if (!ip) return null;
  const row = db
    .prepare(
      `SELECT * FROM security_blocked_ips
        WHERE ip_address = ?
          AND (is_permanent = 1 OR expires_at IS NULL OR expires_at > datetime('now'))`
    )
    .get(ip);
  return row || null;
}

export function quarantineIp(db, { ip, reason, threatScore = 35, durationMinutes = 60, isPermanent = false, blockedBy = 'AUTO_DEFENSE' }) {
  if (!ip) return;
  const expiresAt = isPermanent
    ? null
    : new Date(Date.now() + durationMinutes * 60_000).toISOString().replace('T', ' ').slice(0, 19);

  db.prepare(
    `INSERT INTO security_blocked_ips (ip_address, reason, threat_score, blocked_at, expires_at, is_permanent, blocked_by)
     VALUES (?, ?, ?, datetime('now'), ?, ?, ?)
     ON CONFLICT(ip_address) DO UPDATE SET
       reason = excluded.reason,
       threat_score = MAX(security_blocked_ips.threat_score, excluded.threat_score),
       blocked_at = datetime('now'),
       expires_at = excluded.expires_at,
       is_permanent = CASE WHEN excluded.is_permanent = 1 THEN 1 ELSE security_blocked_ips.is_permanent END,
       blocked_by = excluded.blocked_by`
  ).run(ip, reason, threatScore, expiresAt, isPermanent ? 1 : 0, blockedBy);
}

export function recordSecurityIncident(db, {
  severity = 'medium',
  category,
  clientIp = null,
  actorUserId = null,
  requestMethod = null,
  requestPath = null,
  summary,
  evidence = {},
  autoActionTaken = null,
}) {
  const id = crypto.randomUUID();
  db.prepare(
    `INSERT INTO security_incidents (id, severity, category, client_ip, actor_user_id, request_method, request_path, summary, evidence, auto_action_taken)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    severity,
    category,
    clientIp,
    actorUserId,
    requestMethod,
    requestPath,
    summary,
    JSON.stringify(evidence || {}),
    autoActionTaken
  );

  // Self-defense circuit breaker: auto-enable Emergency Lockdown if an active attack storm is detected!
  if (severity === 'critical' || severity === 'high') {
    const now = Date.now();
    RECENT_ATTACK_TIMESTAMPS.push(now);
    while (RECENT_ATTACK_TIMESTAMPS.length > 0 && now - RECENT_ATTACK_TIMESTAMPS[0] > 120_000) {
      RECENT_ATTACK_TIMESTAMPS.shift();
    }
    const state = getSecurityDefenseState(db);
    const threshold = Number(state.auto_lockdown_threshold || 25);
    if (!state.lockdown_enabled && RECENT_ATTACK_TIMESTAMPS.length >= threshold) {
      updateSecurityDefenseState(db, {
        lockdown_enabled: true,
        lockdown_reason: `Automatic self-protection triggered: ${RECENT_ATTACK_TIMESTAMPS.length} high/critical attack events detected within 2 minutes.`,
        lockdown_triggered_at: new Date().toISOString(),
        lockdown_triggered_by: 'AUTO_CIRCUIT_BREAKER',
      });
    }
  }

  return id;
}

function decodeForWaf(input) {
  let out = String(input || '');
  for (let i = 0; i < 2; i++) {
    const plusNormalized = out.replace(/\+/g, ' ');
    try {
      const next = decodeURIComponent(plusNormalized);
      if (next === out) break;
      out = next;
    } catch {
      out = plusNormalized.replace(/%([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      break;
    }
  }
  return out;
}

/**
 * Inspects URL, query parameters (raw + multi-pass URL-decoded to defeat %20 / double-encoding evasion),
 * and parsed JSON body strings for active exploit payloads.
 * Returns null if clean, or threat metadata + triggers automatic IP quarantine on threshold breach.
 */
export function inspectPayloadForAttack(db, { ip, method, pathname, rawUrl, bodyObj = null, actorUserId = null }) {
  // Skip scanning base64 PDF or signature binary data fields so legitimate uploads never false-positive
  let serializedBody = '';
  if (bodyObj && typeof bodyObj === 'object') {
    const sanitized = {};
    for (const [k, v] of Object.entries(bodyObj)) {
      if (k === 'pdf_base64' || k === 'image_data_url') continue;
      sanitized[k] = v;
    }
    serializedBody = JSON.stringify(sanitized);
  }

  const rawTarget = rawUrl || pathname || '';
  const decodedTarget = decodeForWaf(rawTarget);
  const targetText = `${rawTarget} ${decodedTarget} ${serializedBody}`;
  for (const rule of ATTACK_RULES) {
    if (rule.pattern.test(targetText)) {
      const now = Date.now();
      const prev = IP_THREAT_SCORES.get(ip) || { score: 0, updatedAt: now };
      const nextScore = prev.score + rule.score;
      IP_THREAT_SCORES.set(ip, { score: nextScore, updatedAt: now });

      const shouldQuarantine = nextScore >= 30 && !isLocalLoopbackTestExempt(ip);
      const autoAction = shouldQuarantine
        ? 'Blocked request (403) and automatically quarantined source IP for 60 minutes'
        : 'Blocked malicious payload (403) and logged security incident';

      if (shouldQuarantine) {
        quarantineIp(db, {
          ip,
          reason: `Auto-quarantined for ${rule.category} probe on ${pathname}`,
          threatScore: nextScore,
          durationMinutes: 60,
          blockedBy: 'AUTO_DEFENSE',
        });
      }

      const incidentId = recordSecurityIncident(db, {
        severity: rule.severity,
        category: rule.category,
        clientIp: ip,
        actorUserId,
        requestMethod: method,
        requestPath: pathname,
        summary: `Blocked ${rule.category} attempt on ${method} ${pathname}`,
        evidence: { sample: targetText.slice(0, 220), threat_score: nextScore },
        autoActionTaken: autoAction,
      });

      return {
        detected: true,
        incidentId,
        category: rule.category,
        severity: rule.severity,
        quarantined: shouldQuarantine,
      };
    }
  }
  return null;
}

function isLocalLoopbackTestExempt(ip) {
  // Allow explicit automated security testing of localhost when KSG_ALLOW_LOCAL_QUARANTINE=1 is set
  if (process.env.KSG_ALLOW_LOCAL_QUARANTINE === '1') return false;
  return false;
}

/**
 * Tracks repeated RBAC / privilege-escalation attempts by an authenticated account.
 * If an attacker hijacks an account and probes restricted Director/Admin/Signing routes >= 5 times
 * within 10 minutes, the system automatically contains the breach: revokes all tokens and suspends the account!
 */
export function recordPrivilegeViolation(db, { user, ip, method, pathname, detail }) {
  if (!user?.id) return { contained: false };
  const now = Date.now();
  const list = (USER_VIOLATION_WINDOW.get(user.id) || []).filter((ts) => now - ts < 600_000);
  list.push(now);
  USER_VIOLATION_WINDOW.set(user.id, list);

  const shouldContain = list.length >= 5 && user.role !== 'admin';
  const autoAction = shouldContain
    ? `AUTO-CONTAINED: Incremented token_version & suspended account ${user.email} after ${list.length} privilege violations`
    : `Denied forbidden access (${list.length}/5 before auto-containment)`;

  if (shouldContain) {
    db.prepare(
      "UPDATE users SET is_active = 0, token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now') WHERE id = ?"
    ).run(user.id);
    db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(user.id);
  }

  recordSecurityIncident(db, {
    severity: shouldContain ? 'critical' : 'medium',
    category: 'PRIVILEGE_ESCALATION_ATTEMPT',
    clientIp: ip,
    actorUserId: user.id,
    requestMethod: method,
    requestPath: pathname,
    summary: detail || `Unauthorized access attempt by ${user.email} (${user.role}) to ${method} ${pathname}`,
    evidence: { violation_count_10m: list.length, user_role: user.role },
    autoActionTaken: autoAction,
  });

  return { contained: shouldContain, count: list.length };
}

/**
 * Computes tamper-evident SHA-256 hash chain entry for audit_logs
 */
export function computeAuditHash(prevHash, { id, actorUserId, action, entityType, entityId, newValuesJson, createdAt }) {
  const payload = [
    prevHash || 'GENESIS_KSG_OCMS_2026',
    id,
    actorUserId || '',
    action,
    entityType,
    entityId || '',
    newValuesJson || '',
    createdAt,
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

/**
 * Verifies the entire audit_logs SHA-256 hash chain for any unauthorized DB tampering
 */
export function verifyAuditHashChain(db) {
  const rows = db
    .prepare(
      'SELECT id, actor_user_id, action, entity_type, entity_id, new_values, created_at, prev_hash, entry_hash FROM audit_logs WHERE entry_hash IS NOT NULL ORDER BY rowid ASC'
    )
    .all();

  let expectedPrev = 'GENESIS_KSG_OCMS_2026';
  let brokenCount = 0;
  let firstBrokenId = null;

  for (const r of rows) {
    if (r.prev_hash !== expectedPrev) {
      brokenCount += 1;
      if (!firstBrokenId) firstBrokenId = r.id;
    }
    const recomputed = computeAuditHash(r.prev_hash, {
      id: r.id,
      actorUserId: r.actor_user_id,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      newValuesJson: r.new_values,
      createdAt: r.created_at,
    });
    if (recomputed !== r.entry_hash) {
      brokenCount += 1;
      if (!firstBrokenId) firstBrokenId = r.id;
    }
    expectedPrev = r.entry_hash;
  }

  return {
    checked_entries: rows.length,
    chain_valid: brokenCount === 0,
    broken_entries: brokenCount,
    first_broken_id: firstBrokenId,
    latest_hash: rows.length > 0 ? rows[rows.length - 1].entry_hash : null,
  };
}

export function validatePasswordStrength(password) {
  const p = String(password || '');
  if (p.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Z]/.test(p) || !/[a-z]/.test(p) || !/[0-9]/.test(p)) {
    return 'Password must include uppercase, lowercase, and numeric characters.';
  }
  return null;
}

export function isBlockedByLockdown(pathname, method) {
  if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return false;
  return LOCKDOWN_BLOCKED_PATHS.some((re) => re.test(pathname));
}
