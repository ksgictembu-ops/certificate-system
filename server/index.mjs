// ============================================================================
// KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
// Local Pilot API Server (Node HTTP + SQLite + Real PDF/PKCS#7 Signing)
// Enforces full RBAC, Campus Isolation, Workflow Rules, and Audit Logging
// ============================================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { URL, fileURLToPath } from 'node:url';
import {
  db,
  initSchema,
  seedDatabaseIfEmpty,
  ensureLowerKabeteHqSetup,
  ensureClassesAndLecturerAssignmentsSetup,
  materializeSignedCertificatePdf,
  recomputeEnrolmentWorkflow,
  writeAudit,
  createNotification,
  hashPassword,
  verifyPassword,
  uuid,
} from './db.mjs';
import {
  buildCertificatePdf,
  getInstitutionalSigningIdentity,
  getSigningIdentitySummaryFast,
  getSignatureFilePath,
  getCertificateFilePath,
  saveDirectorSignatureFile,
  verifyPdfSha256,
} from './crypto-pdf.mjs';
import {
  buildSecurityHeaders,
  checkRateLimit,
  getSecurityDefenseState,
  inspectPayloadForAttack,
  isAllowedOrigin,
  isBlockedByLockdown,
  isIpQuarantined,
  quarantineIp,
  recordPrivilegeViolation,
  recordSecurityIncident,
  updateSecurityDefenseState,
  verifyAuditHashChain,
} from './security.mjs';

const PORT = Number(process.env.API_PORT || 4000);
const DEFAULT_PUBLIC_APP_URL = process.env.VITE_PUBLIC_APP_URL || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : 'http://localhost:5173');
const SESSION_SECRET = process.env.KSG_SESSION_SECRET || 'ksg-ocms-embu-pilot-hmac-secret-2026-v1';
const revokedTokens = new Set();
// Precomputed scrypt timing-guard hash (0ms module startup cost; still executes full scryptSync during login)
const DUMMY_PASSWORD_HASH =
  '3e91b4c7a8205f6d1c4e9a7b208f3d51:11ccfedd1a581654e9f60e7ddcfee10f321ccf556a6b499bd6dada4bce775e9379ec50f2a503ced1e3fb0098d47ff9ea323e72632739703bfb8519aa3e566900';

function resolvePublicAppUrl(req) {
  if (process.env.VITE_PUBLIC_APP_URL) return process.env.VITE_PUBLIC_APP_URL;
  const host = req?.headers?.['x-forwarded-host'] || req?.headers?.host;
  if (host) {
    const proto = req?.headers?.['x-forwarded-proto'] || (String(host).includes('localhost') || String(host).startsWith('127.0.0.1') ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return DEFAULT_PUBLIC_APP_URL;
}

function issueSessionToken(user) {
  const defense = getSecurityDefenseState(db);
  const payload = {
    uid: user.id,
    email: String(user.email || '').toLowerCase(),
    ver: Number(user.token_version || 1),
    epoch: Number(defense.session_epoch || 1),
    exp: Date.now() + 1000 * 60 * 60 * 12,
    jti: crypto.randomBytes(8).toString('hex'),
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `ksg1.${encoded}.${sig}`;
}

function verifySignedSessionToken(token) {
  if (!token || !token.startsWith('ksg1.') || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload.exp || Date.now() > payload.exp) return null;
    const defense = getSecurityDefenseState(db);
    if (Number(payload.epoch || 1) !== Number(defense.session_epoch || 1)) return null;
    return payload;
  } catch {
    return null;
  }
}

function sendJson(res, status, data, extraHeaders = {}) {
  const req = res.__ksgReq || { headers: {} };
  const rateHeaders = res.__ksgRateHeaders || {};
  const rawPayload = Buffer.from(JSON.stringify(data), 'utf8');
  const acceptEnc = String(req.headers?.['accept-encoding'] || '');
  const canGzip = rawPayload.length > 1024 && acceptEnc.includes('gzip');
  const bodyBuf = canGzip ? zlib.gzipSync(rawPayload) : rawPayload;

  const baseHeaders = buildSecurityHeaders(req, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'private, no-store, max-age=0',
    ...rateHeaders,
    ...extraHeaders,
  });
  if (canGzip) {
    baseHeaders['Content-Encoding'] = 'gzip';
  }
  baseHeaders['Content-Length'] = String(bodyBuf.length);

  res.writeHead(status, baseHeaders);
  res.end(bodyBuf);
}

function sendBinary(res, status, buffer, contentType, headers = {}) {
  const req = res.__ksgReq || { headers: {} };
  const rateHeaders = res.__ksgRateHeaders || {};
  const baseHeaders = buildSecurityHeaders(req, {
    'Content-Type': contentType,
    'Content-Length': String(buffer.length),
    'Cache-Control': 'private, no-store',
    ...rateHeaders,
    ...headers,
  });
  res.writeHead(status, baseHeaders);
  res.end(buffer);
}

async function readBody(req, maxBytes = 12 * 1024 * 1024) {
  let parsed = {};
  // Vercel Node runtime may pre-parse JSON request bodies onto req.body
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      parsed = req.body;
    } else {
      const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
      if (raw.trim()) {
        try {
          parsed = JSON.parse(raw);
        } catch {
          throw new Error('Invalid JSON payload');
        }
      }
    }
  } else {
    parsed = await new Promise((resolve, reject) => {
      const chunks = [];
      let total = 0;
      req.on('data', (chunk) => {
        total += chunk.length;
        if (total > maxBytes) {
          reject(new Error('Request body too large'));
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      req.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        if (!raw.trim()) return resolve({});
        try {
          resolve(JSON.parse(raw));
        } catch {
          reject(new Error('Invalid JSON payload'));
        }
      });
      req.on('error', reject);
    });
  }

  // Strip dangerous prototype pollution keys & run active intrusion detection on JSON payload
  if (parsed && typeof parsed === 'object') {
    if (Object.prototype.hasOwnProperty.call(parsed, '__proto__') || Object.prototype.hasOwnProperty.call(parsed, 'constructor')) {
      recordSecurityIncident(db, {
        severity: 'critical',
        category: 'PROTOTYPE_POLLUTION',
        clientIp: req.__ksgIp || getClientIp(req),
        requestMethod: req.method || 'POST',
        requestPath: req.__ksgPathname || req.url || '',
        summary: `Blocked PROTOTYPE_POLLUTION attempt on ${req.method || 'POST'} ${req.__ksgPathname || req.url || ''}`,
        autoActionTaken: 'Blocked malicious JSON keys (403) and logged security incident',
      });
      const err = new Error('Malicious payload rejected by KSG Security Engine (PROTOTYPE_POLLUTION).');
      err.statusCode = 403;
      throw err;
    }
    const threat = inspectPayloadForAttack(db, {
      ip: req.__ksgIp || getClientIp(req),
      method: req.method || 'POST',
      pathname: req.__ksgPathname || req.url || '',
      rawUrl: '',
      bodyObj: parsed,
    });
    if (threat?.detected) {
      const err = new Error(`Request blocked by KSG Intrusion Defense (${threat.category}). Incident logged.`);
      err.statusCode = 403;
      throw err;
    }
  }

  return parsed;
}

function getClientIp(req) {
  return req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || '127.0.0.1';
}

function getAuthenticatedUser(req, urlObj) {
  const header = req.headers.authorization || '';
  let token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token && urlObj.searchParams.get('token')) {
    token = urlObj.searchParams.get('token');
  }
  if (!token || revokedTokens.has(token)) return null;

  const verifiedSigned = verifySignedSessionToken(token);
  const session = db
    .prepare("SELECT token, user_id, expires_at FROM auth_sessions WHERE token = ? AND expires_at > datetime('now')")
    .get(token);

  let user = null;
  if (session) {
    // If token is HMAC-signed, also enforce global session_epoch!
    if (token.startsWith('ksg1.') && !verifiedSigned) return null;
    user = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.phone, u.staff_number, u.campus_id, u.designation, u.department, u.is_active, u.token_version,
                c.name as campus_name, c.code as campus_code, c.min_payment_percentage
           FROM users u
           LEFT JOIN campuses c ON c.id = u.campus_id
          WHERE u.id = ? AND u.is_active = 1`
      )
      .get(session.user_id);
    if (user && verifiedSigned && Number(verifiedSigned.ver || 1) !== Number(user.token_version || 1)) {
      return null;
    }
  } else {
    // Stateless HMAC-signed token fallback for seamless serverless scaling / cold starts on Vercel
    if (!verifiedSigned) return null;
    user = db
      .prepare(
        `SELECT u.id, u.email, u.full_name, u.phone, u.staff_number, u.campus_id, u.designation, u.department, u.is_active, u.token_version,
                c.name as campus_name, c.code as campus_code, c.min_payment_percentage
           FROM users u
           LEFT JOIN campuses c ON c.id = u.campus_id
          WHERE (u.id = ? OR lower(u.email) = lower(?)) AND u.is_active = 1
          LIMIT 1`
      )
      .get(verifiedSigned.uid, verifiedSigned.email);
    if (user && Number(verifiedSigned.ver || 1) !== Number(user.token_version || 1)) {
      return null;
    }
  }
  if (!user) return null;

  const roleRows = db
    .prepare(
      `SELECT r.code, r.name, ur.campus_id
         FROM user_roles ur
         JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = ? AND ur.is_active = 1`
    )
    .all(user.id);

  const roles = roleRows.map((r) => r.code);
  const primaryRole = roles[0] || 'participant';

  const lecturerProgrammes = roles.includes('lecturer')
    ? db.prepare('SELECT programme_id FROM lecturers WHERE user_id = ? AND is_active = 1').all(user.id).map((r) => r.programme_id)
    : [];

  const lecturerClasses = roles.includes('lecturer')
    ? db.prepare('SELECT class_id FROM lecturer_class_assignments WHERE lecturer_user_id = ? AND is_active = 1').all(user.id).map((r) => r.class_id)
    : [];

  const paClasses = roles.includes('program_assistant')
    ? db.prepare('SELECT class_id FROM pa_class_assignments WHERE pa_user_id = ? AND is_active = 1').all(user.id).map((r) => r.class_id)
    : [];

  return {
    ...user,
    token,
    roles,
    role: primaryRole,
    role_name: roleRows[0]?.name || 'Participant',
    lecturer_programme_ids: lecturerProgrammes,
    lecturer_class_ids: lecturerClasses,
    pa_class_ids: paClasses,
  };
}

function canLecturerAccessEnrolment(user, enrolment) {
  if (!user || !enrolment) return false;
  if (enrolment.class_id) {
    return (user.lecturer_class_ids || []).includes(enrolment.class_id);
  }
  return (user.lecturer_programme_ids || []).includes(enrolment.programme_id);
}

function appendLecturerEnrolmentScope(user, alias = 'pe') {
  const classIds = user.lecturer_class_ids || [];
  const progIds = user.lecturer_programme_ids || [];
  const clauses = [];
  const params = [];

  if (classIds.length > 0) {
    clauses.push(`(${alias}.class_id IS NOT NULL AND ${alias}.class_id IN (${classIds.map(() => '?').join(',')}))`);
    params.push(...classIds);
  }
  if (progIds.length > 0) {
    clauses.push(`(${alias}.class_id IS NULL AND ${alias}.programme_id IN (${progIds.map(() => '?').join(',')}))`);
    params.push(...progIds);
  }

  if (clauses.length === 0) {
    return { sql: ' AND 1 = 0', params: [] };
  }
  return { sql: ` AND (${clauses.join(' OR ')})`, params };
}

function hasRole(user, ...allowed) {
  return Boolean(user && allowed.some((r) => user.roles.includes(r)));
}

function getEffectiveCampusId(user, requestedCampusId) {
  if (hasRole(user, 'admin', 'lk_certificate_head', 'senior_director_academic', 'director_general')) {
    return requestedCampusId && requestedCampusId !== 'all' ? requestedCampusId : null;
  }
  return user.campus_id;
}

function computeEligibilityForEnrolment(enrolmentId) {
  const row = db
    .prepare(
      `SELECT pe.id as enrolment_id, pe.participant_id, pe.programme_id, pe.campus_id,
              pe.training_start_date, pe.training_completion_date, pe.cohort, pe.workflow_status,
              p.full_name, p.registration_number, p.email, p.phone, p.national_id, p.organization,
              p.is_verified, p.correction_requested, p.correction_notes,
              pr.code as programme_code, pr.title as programme_title, pr.department, pr.certificate_type, pr.duration_label,
              c.name as campus_name, c.code as campus_code,
              ac.status as academic_status, ac.attended_training, ac.completed_course, ac.fulfilled_requirements, ac.comments as academic_comments,
              fc.status as financial_status, fc.meets_requirement, fc.comments as financial_comments,
              fr.total_programme_fees, fr.total_amount_paid, fr.outstanding_balance
         FROM participant_enrolments pe
         JOIN participants p ON p.id = pe.participant_id
         JOIN programmes pr ON pr.id = pe.programme_id
         JOIN campuses c ON c.id = pe.campus_id
         LEFT JOIN academic_clearances ac ON ac.enrolment_id = pe.id
         LEFT JOIN financial_clearances fc ON fc.enrolment_id = pe.id
         LEFT JOIN financial_records fr ON fr.enrolment_id = pe.id
        WHERE pe.id = ?`
    )
    .get(enrolmentId);

  if (!row) return null;

  const existingCert = db
    .prepare("SELECT id, serial_number, status FROM certificates WHERE enrolment_id = ? AND status <> 'Director Rejected' ORDER BY created_at DESC LIMIT 1")
    .get(enrolmentId);

  const checks = {
    registration_exists: Boolean(row.participant_id && row.registration_number),
    academic_approved: row.academic_status === 'Approved',
    financial_approved: row.financial_status === 'Approved',
    info_complete: Boolean(
      row.full_name?.trim() &&
      row.registration_number?.trim() &&
      row.email?.trim() &&
      row.phone?.trim() &&
      !row.correction_requested
    ),
    no_duplicate_certificate: !existingCert,
  };

  const is_eligible =
    checks.registration_exists &&
    checks.academic_approved &&
    checks.financial_approved &&
    checks.info_complete &&
    checks.no_duplicate_certificate;

  const blocking_reasons = [];
  if (!checks.academic_approved) blocking_reasons.push(`Academic clearance is ${row.academic_status || 'Pending'}`);
  if (!checks.financial_approved) blocking_reasons.push(`Financial clearance is ${row.financial_status || 'Pending'}`);
  if (!checks.info_complete) blocking_reasons.push(row.correction_requested ? 'Correction requested and pending resubmission' : 'Required participant information is incomplete');
  if (!checks.no_duplicate_certificate) blocking_reasons.push(`Active certificate already exists (${existingCert.serial_number})`);

  return {
    ...row,
    existing_certificate: existingCert || null,
    checks,
    is_eligible,
    blocking_reasons,
  };
}

function nextCertificateSerial(campusCode, programmeCode) {
  const year = new Date().getFullYear();
  const countRow = db.prepare('SELECT COUNT(*) as c FROM certificates').get();
  let seq = Number(countRow.c || 0) + 1;
  let serial = `${campusCode}-${programmeCode.split('-')[0]}-${year}-${String(seq).padStart(5, '0')}`;
  while (db.prepare('SELECT id FROM certificates WHERE serial_number = ?').get(serial)) {
    seq += 1;
    serial = `${campusCode}-${programmeCode.split('-')[0]}-${year}-${String(seq).padStart(5, '0')}`;
  }
  return serial;
}

function generateNextRegistrationNumber(campusId, classId, programmeId) {
  const campus = db.prepare('SELECT code FROM campuses WHERE id = ?').get(campusId);
  const cls = classId ? db.prepare('SELECT id, code, programme_id FROM training_classes WHERE id = ?').get(classId) : null;
  const effectiveProgId = cls?.programme_id || programmeId;
  const prog = effectiveProgId ? db.prepare('SELECT code FROM programmes WHERE id = ?').get(effectiveProgId) : null;

  const rawCampus = String(campus?.code || 'KSG-EMB').toUpperCase();
  const shortCampus = rawCampus.startsWith('KSG-') ? rawCampus.slice(4) : rawCampus;
  const classOrProg = String(cls?.code || prog?.code || new Date().getFullYear()).toUpperCase();
  const prefix = `KSG/${shortCampus}/${classOrProg}/`;

  const existing = db
    .prepare('SELECT registration_number FROM participants WHERE upper(registration_number) LIKE upper(?)')
    .all(`${prefix}%`);

  let maxSeq = 0;
  for (const row of existing) {
    const suffix = String(row.registration_number || '').slice(prefix.length);
    const num = Number.parseInt(suffix, 10);
    if (Number.isFinite(num) && num > maxSeq) maxSeq = num;
  }

  if (cls) {
    const enrolledCount = Number(
      db.prepare('SELECT COUNT(*) as c FROM participant_enrolments WHERE class_id = ?').get(cls.id)?.c || 0
    );
    if (enrolledCount > maxSeq) maxSeq = enrolledCount;
  }

  let seq = maxSeq + 1;
  let candidate = `${prefix}${String(seq).padStart(3, '0')}`;
  while (db.prepare('SELECT id FROM participants WHERE upper(registration_number) = upper(?)').get(candidate)) {
    seq += 1;
    candidate = `${prefix}${String(seq).padStart(3, '0')}`;
  }

  return {
    registration_number: candidate,
    prefix,
    sequence: seq,
    class_code: cls?.code || null,
    programme_code: prog?.code || null,
  };
}

function getParticipantIdsForUser(user) {
  return db
    .prepare('SELECT id FROM participants WHERE user_id = ? OR lower(email) = lower(?)')
    .all(user.id, user.email)
    .map((r) => r.id);
}

function generateTemporaryPassword() {
  return `Ksg#${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function provisionParticipantPortalAccount({
  participantId,
  email,
  fullName,
  phone,
  registrationNumber,
  organization,
  campusId,
  actorUser,
  customPassword,
  resetExistingPassword = false,
  ip = '127.0.0.1',
}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanReg = String(registrationNumber || '').trim().toUpperCase();
  const existingUser = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(cleanEmail);
  const participantRole = db.prepare("SELECT id FROM roles WHERE code = 'participant'").get();

  if (existingUser) {
    const existingRoles = db
      .prepare('SELECT r.code FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? AND ur.is_active = 1')
      .all(existingUser.id)
      .map((r) => r.code);

    const isStaff = existingRoles.some((code) => code !== 'participant');
    if (isStaff) {
      throw new Error(`Email ${cleanEmail} belongs to an institutional staff account and cannot be provisioned as a participant portal login.`);
    }

    let issuedPassword = null;
    if (resetExistingPassword || (customPassword && String(customPassword).trim().length >= 8)) {
      issuedPassword = customPassword && String(customPassword).trim() ? String(customPassword).trim() : generateTemporaryPassword();
      if (issuedPassword.length < 8) {
        throw new Error('Portal password must be at least 8 characters long.');
      }
      db.prepare("UPDATE users SET password_hash = ?, full_name = ?, phone = ?, staff_number = COALESCE(staff_number, ?), is_active = 1, updated_at = datetime('now') WHERE id = ?").run(
        hashPassword(issuedPassword),
        fullName || existingUser.full_name,
        phone || existingUser.phone,
        cleanReg || null,
        existingUser.id
      );
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(existingUser.id);
    }

    db.prepare('UPDATE participants SET user_id = ? WHERE id = ?').run(existingUser.id, participantId);

    if (!existingRoles.includes('participant') && participantRole) {
      db.prepare('INSERT OR IGNORE INTO user_roles (id, user_id, role_id, campus_id, assigned_by, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
        uuid(), existingUser.id, participantRole.id, campusId, actorUser.id
      );
    }

    writeAudit({
      actorUserId: actorUser.id,
      actorName: actorUser.full_name,
      actorRole: actorUser.role,
      campusId,
      action: issuedPassword ? 'PARTICIPANT_PORTAL_PASSWORD_RESET' : 'PARTICIPANT_PORTAL_LINKED',
      entityType: 'users',
      entityId: existingUser.id,
      newValues: { participant_id: participantId, email: cleanEmail, registration_number: cleanReg },
      ip,
    });

    return {
      created: false,
      linked_existing: true,
      password_reset: Boolean(issuedPassword),
      user_id: existingUser.id,
      email: cleanEmail,
      registration_number: cleanReg,
      temporary_password: issuedPassword,
    };
  }

  const rawPass = customPassword && String(customPassword).trim() ? String(customPassword).trim() : generateTemporaryPassword();
  if (rawPass.length < 8) {
    throw new Error('Portal password must be at least 8 characters long.');
  }

  const userId = uuid();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'Training Participant', ?, 1)`
  ).run(
    userId,
    cleanEmail,
    hashPassword(rawPass),
    fullName,
    phone || null,
    cleanReg || null,
    campusId,
    organization || 'Public Service Participant'
  );

  db.prepare('INSERT INTO user_roles (id, user_id, role_id, campus_id, assigned_by, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
    uuid(), userId, participantRole.id, campusId, actorUser.id
  );
  db.prepare('UPDATE participants SET user_id = ? WHERE id = ?').run(userId, participantId);

  writeAudit({
    actorUserId: actorUser.id,
    actorName: actorUser.full_name,
    actorRole: actorUser.role,
    campusId,
    action: 'PARTICIPANT_PORTAL_PROVISIONED',
    entityType: 'users',
    entityId: userId,
    newValues: { participant_id: participantId, email: cleanEmail, registration_number: cleanReg, provisioned_by_role: actorUser.role },
    ip,
  });

  return {
    created: true,
    linked_existing: false,
    password_reset: false,
    user_id: userId,
    email: cleanEmail,
    registration_number: cleanReg,
    temporary_password: rawPass,
  };
}

function notifyGlobalRole(roleCode, { title, message, eventType, portalLink, participantId = null, campusId = null }) {
  const officers = db
    .prepare(
      `SELECT u.id, u.email, u.phone, u.campus_id
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
         JOIN roles r ON r.id = ur.role_id
        WHERE r.code = ? AND u.is_active = 1`
    )
    .all(roleCode);
  for (const o of officers) {
    createNotification({
      userId: o.id,
      campusId: campusId || o.campus_id,
      participantId,
      title,
      message,
      eventType,
      channel: 'email',
      portalLink,
      recipientEmail: o.email,
      recipientPhone: o.phone,
    });
  }
}

function notifyRoleUsersInCampus(campusId, roleCode, { title, message, eventType, portalLink, participantId = null }) {
  const staff = db
    .prepare(
      `SELECT u.id, u.email, u.phone
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
         JOIN roles r ON r.id = ur.role_id
        WHERE r.code = ? AND u.campus_id = ? AND u.is_active = 1`
    )
    .all(roleCode, campusId);
  for (const s of staff) {
    createNotification({
      userId: s.id,
      campusId,
      participantId,
      title,
      message,
      eventType,
      channel: 'email',
      portalLink,
      recipientEmail: s.email,
      recipientPhone: s.phone,
    });
  }
}

async function handleRequest(req, res) {
  res.__ksgReq = req;
  if (req.method === 'OPTIONS') {
    const corsCheck = isAllowedOrigin(req);
    res.writeHead(corsCheck.allowed ? 204 : 403, buildSecurityHeaders(req));
    res.end();
    return;
  }

  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const rewrittenApiPath = urlObj.searchParams.get('__api_path');
  let pathname = urlObj.pathname;
  if (rewrittenApiPath !== null) {
    pathname = `/api/${rewrittenApiPath.replace(/^\/+/, '')}`;
    urlObj.searchParams.delete('__api_path');
  }
  const method = req.method || 'GET';
  const ip = getClientIp(req);
  const PUBLIC_APP_URL = resolvePublicAppUrl(req);
  req.__ksgIp = ip;
  req.__ksgPathname = pathname;

  try {
    // 1. Strict Origin / CSRF protection on state-changing requests
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const originCheck = isAllowedOrigin(req);
      if (!originCheck.allowed) {
        recordSecurityIncident(db, {
          severity: 'high',
          category: 'CSRF_ORIGIN_MISMATCH',
          clientIp: ip,
          requestMethod: method,
          requestPath: pathname,
          summary: `Blocked cross-origin mutation from untrusted origin ${originCheck.origin}`,
          autoActionTaken: 'Rejected with 403 Forbidden',
        });
        return sendJson(res, 403, { error: 'Forbidden: Cross-site request origin not permitted.' });
      }
    }

    // 2. Self-Protection: Reject quarantined / auto-banned attacker IPs immediately
    //    (Admins on localhost/trusted recovery can still manage via authenticated /api/security/* only if unblocked)
    const quarantined = isIpQuarantined(db, ip);
    if (quarantined) {
      return sendJson(res, 403, {
        error: 'Access temporarily quarantined by KSG Automated Intrusion Defense due to malicious activity.',
        code: 'IP_QUARANTINED',
      });
    }

    // 3. Sliding-Window Rate Limiting (per-IP & per-endpoint tier)
    const rate = checkRateLimit(ip, pathname, method);
    res.__ksgRateHeaders = rate.headers;
    if (!rate.allowed) {
      recordSecurityIncident(db, {
        severity: 'medium',
        category: 'RATE_LIMIT_EXCEEDED',
        clientIp: ip,
        requestMethod: method,
        requestPath: pathname,
        summary: `Rate limit exceeded on tier '${rate.tier}' (${rate.limit} req/window)`,
        autoActionTaken: `Throttled with 429 Too Many Requests (Retry-After ${rate.retryAfterSec}s)`,
      });
      return sendJson(
        res,
        429,
        { error: `Too many requests. Please wait ${rate.retryAfterSec} seconds before retrying.` },
        { 'Retry-After': String(rate.retryAfterSec) }
      );
    }

    // 4. Active URL & Query Application-Layer WAF (SQLi, XSS, Path Traversal, Secret Probes)
    const urlThreat = inspectPayloadForAttack(db, {
      ip,
      method,
      pathname,
      rawUrl: `${pathname}${urlObj.search}`,
    });
    if (urlThreat?.detected) {
      return sendJson(res, 403, {
        error: `Request blocked by KSG Intrusion Defense (${urlThreat.category}).`,
        incident_id: urlThreat.incidentId,
      });
    }

    // 5. Emergency Lockdown Circuit Breaker (freezes signing/admin writes during active breach containment)
    const defenseState = getSecurityDefenseState(db);
    if (defenseState.lockdown_enabled && isBlockedByLockdown(pathname, method)) {
      return sendJson(res, 503, {
        error: 'System is currently in Emergency Self-Defense Lockdown Mode. High-privilege writes and signing are paused while public verification remains online.',
        code: 'EMERGENCY_LOCKDOWN',
        reason: defenseState.lockdown_reason,
      });
    }

    // ========================================================================
    // HEALTH & PUBLIC ENDPOINTS (EDGE CDN CACHEABLE FOR 1,000,000+ USERS!)
    // ========================================================================
    if (pathname === '/api/health' && method === 'GET') {
      const identity = getSigningIdentitySummaryFast();
      return sendJson(
        res,
        200,
        {
          status: 'ok',
          provider: 'local_sqlite_pilot',
          signing_mode: identity.isDemoCertificate ? 'pilot_demo_x509' : 'institutional_ca_x509',
          signing_fingerprint: identity.fingerprint,
          lockdown_enabled: Boolean(defenseState.lockdown_enabled),
          security_shield: 'active',
        },
        {
          'Cache-Control': 'public, max-age=15, s-maxage=60, stale-while-revalidate=300',
          'CDN-Cache-Control': 'public, s-maxage=60, stale-while-revalidate=300',
        }
      );
    }

    if (pathname === '/api/public/campuses' && method === 'GET') {
      const campuses = db.prepare('SELECT id, code, name, location, is_active, is_pilot FROM campuses ORDER BY is_pilot DESC, name ASC').all();
      return sendJson(
        res,
        200,
        { campuses },
        {
          'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600',
          'CDN-Cache-Control': 'public, s-maxage=300, stale-while-revalidate=3600',
        }
      );
    }

    // Public Certificate Verification by Serial or QR (ZERO PII leaked!)
    const verifyMatch = pathname.match(/^\/api\/public\/verify\/(.+)$/);
    if (verifyMatch && method === 'GET') {
      const rawSerial = decodeURIComponent(verifyMatch[1]).trim().toUpperCase();
      const via = urlObj.searchParams.get('via') || 'serial';
      const cert = db
        .prepare(
          `SELECT c.*, camp.name as campus_name, camp.location as campus_location
             FROM certificates c
             JOIN campuses camp ON camp.id = c.campus_id
            WHERE upper(c.serial_number) = ? OR upper(c.verification_code) = ?
            LIMIT 1`
        )
        .get(rawSerial, rawSerial);

      if (!cert) {
        db.prepare(
          `INSERT INTO certificate_verifications (id, certificate_id, serial_number_queried, verification_result, verified_via, requester_ip, user_agent)
           VALUES (?, NULL, ?, 'not_found', ?, ?, ?)`
        ).run(uuid(), rawSerial, via, ip, req.headers['user-agent'] || '');

        return sendJson(res, 200, {
          is_valid: false,
          verification_status: 'Certificate Not Found',
          serial_number: rawSerial,
          issuing_institution: 'Kenya School of Government',
          director_approval_status: 'Not Found',
        });
      }

      const isOfficiallyApproved =
        ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && Boolean(cert.signed_at);

      if (!isOfficiallyApproved) {
        db.prepare(
          `INSERT INTO certificate_verifications (id, certificate_id, serial_number_queried, verification_result, verified_via, requester_ip, user_agent)
           VALUES (?, ?, ?, 'not_approved', ?, ?, ?)`
        ).run(uuid(), cert.id, rawSerial, via, ip, req.headers['user-agent'] || '');

        return sendJson(res, 200, {
          is_valid: false,
          verification_status: 'Certificate Not Officially Approved or Signed',
          serial_number: cert.serial_number,
          issuing_institution: 'Kenya School of Government',
          director_approval_status: 'Pending Official Authorization',
        });
      }

      db.prepare(
        `INSERT INTO certificate_verifications (id, certificate_id, serial_number_queried, verification_result, verified_via, requester_ip, user_agent)
         VALUES (?, ?, ?, 'valid', ?, ?, ?)`
      ).run(uuid(), cert.id, cert.serial_number, via, ip, req.headers['user-agent'] || '');

      const validVerifyPayload = {
        is_valid: true,
        verification_status: 'Authentic & Digitally Signed',
        serial_number: cert.serial_number,
        participant_name: cert.recipient_name,
        programme_name: cert.programme_title,
        certificate_type: cert.certificate_type,
        campus_name: cert.campus_name,
        completion_date: cert.completion_date,
        training_duration: cert.training_duration,
        issuing_institution: 'Kenya School of Government',
        director_approval_status: 'Approved and Digitally Signed',
        director_name: cert.dg_name || cert.director_name,
        director_designation: cert.dg_designation || cert.director_designation,
        approved_at: cert.dg_approved_at || cert.approved_at,
        sdaa_name: cert.sdaa_name || null,
        sdaa_designation: cert.sdaa_designation || null,
        sdaa_approved_at: cert.sdaa_approved_at || null,
        dg_name: cert.dg_name || cert.director_name || null,
        dg_designation: cert.dg_designation || cert.director_designation || null,
        dg_approved_at: cert.dg_approved_at || cert.approved_at || null,
        signing_algorithm: cert.signing_algorithm,
        signing_cert_fingerprint: cert.signing_cert_fingerprint,
        signing_cert_subject: cert.signing_cert_subject,
        pdf_sha256_hash: cert.pdf_sha256_hash,
      };

      const etag = `"ksg-cert-${crypto
        .createHash('sha256')
        .update(`${cert.serial_number}:${cert.pdf_sha256_hash || cert.signed_at}`)
        .digest('hex')
        .slice(0, 20)}"`;

      if (req.headers['if-none-match'] === etag) {
        res.writeHead(
          304,
          buildSecurityHeaders(req, {
            ETag: etag,
            'Cache-Control': 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400',
            'CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
            'Vercel-CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
          })
        );
        res.end();
        return;
      }

      // Finalized dual-signed certificates are immutable -> serve from Vercel Global Edge CDN for 1M+ concurrent scans!
      return sendJson(res, 200, validVerifyPayload, {
        ETag: etag,
        'Cache-Control': 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400',
        'CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        'Vercel-CDN-Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
      });
    }

    // Public PDF Cryptographic Hash Verification
    if (pathname === '/api/public/verify-pdf' && method === 'POST') {
      const body = await readBody(req, 15 * 1024 * 1024);
      const { serial_number, pdf_base64 } = body;
      if (!serial_number || !pdf_base64) {
        return sendJson(res, 400, { error: 'serial_number and pdf_base64 are required.' });
      }
      const clean = serial_number.trim().toUpperCase();
      let cert = db
        .prepare(
          `SELECT c.*, camp.name as campus_name
             FROM certificates c
             JOIN campuses camp ON camp.id = c.campus_id
            WHERE upper(c.serial_number) = ? AND c.status IN ('Approved and Digitally Signed', 'Certificate Available for Download') AND c.signed_at IS NOT NULL`
        )
        .get(clean);
      if (!cert) {
        return sendJson(res, 200, { is_valid: false, pdf_hash_verified: false, verification_status: 'No officially signed certificate matches that serial number.' });
      }
      if (!cert.pdf_sha256_hash) {
        const refreshed = await materializeSignedCertificatePdf(cert.id, PUBLIC_APP_URL);
        if (refreshed) cert = { ...cert, ...refreshed };
      }
      const rawB64 = String(pdf_base64).includes(',') ? String(pdf_base64).split(',')[1] : String(pdf_base64);
      const pdfBuf = Buffer.from(rawB64, 'base64');
      const check = verifyPdfSha256(pdfBuf, cert.pdf_sha256_hash);

      db.prepare(
        `INSERT INTO certificate_verifications (id, certificate_id, serial_number_queried, verification_result, verified_via, requester_ip)
         VALUES (?, ?, ?, ?, 'pdf_hash', ?)`
      ).run(uuid(), cert.id, cert.serial_number, check.matches ? 'valid' : 'invalid', ip);

      return sendJson(res, 200, {
        is_valid: check.matches,
        pdf_hash_verified: check.matches,
        actual_sha256: check.actualSha256,
        expected_sha256: cert.pdf_sha256_hash,
        verification_status: check.matches ? 'Cryptographic PDF Digest Verified (Unaltered Original)' : 'WARNING: Uploaded PDF Hash Does Not Match Signed Original!',
        serial_number: cert.serial_number,
        participant_name: cert.recipient_name,
        programme_name: cert.programme_title,
        campus_name: cert.campus_name,
        completion_date: cert.completion_date,
        issuing_institution: 'Kenya School of Government',
        director_approval_status: 'Approved and Digitally Signed',
        director_name: cert.dg_name || cert.director_name,
        director_designation: cert.dg_designation || cert.director_designation,
        approved_at: cert.dg_approved_at || cert.approved_at,
        sdaa_name: cert.sdaa_name || null,
        sdaa_designation: cert.sdaa_designation || null,
        sdaa_approved_at: cert.sdaa_approved_at || null,
        dg_name: cert.dg_name || cert.director_name || null,
        dg_designation: cert.dg_designation || cert.director_designation || null,
        dg_approved_at: cert.dg_approved_at || cert.approved_at || null,
        signing_algorithm: cert.signing_algorithm,
        signing_cert_fingerprint: cert.signing_cert_fingerprint,
      });
    }

    // ========================================================================
    // AUTHENTICATION ENDPOINTS
    // ========================================================================
    if (pathname === '/api/auth/login' && method === 'POST') {
      const { identifier, password } = await readBody(req);
      if (!identifier || !password) {
        return sendJson(res, 400, { error: 'Email or Registration Number and password are required.' });
      }
      const cleanId = identifier.trim();
      let user = db
        .prepare('SELECT * FROM users WHERE lower(email) = lower(?) OR upper(staff_number) = upper(?)')
        .get(cleanId, cleanId);

      // Also allow participants to sign in via their participant registration_number
      if (!user) {
        const part = db
          .prepare('SELECT user_id, email FROM participants WHERE upper(registration_number) = upper(?)')
          .get(cleanId);
        if (part?.user_id) {
          user = db.prepare('SELECT * FROM users WHERE id = ?').get(part.user_id);
        } else if (part?.email) {
          user = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(part.email);
        }
      }

      // Check progressive brute-force lockout before password verification
      if (user?.locked_until) {
        const unlockTime = new Date(user.locked_until.replace(' ', 'T') + (user.locked_until.includes('Z') ? '' : 'Z')).getTime();
        if (Number.isFinite(unlockTime) && unlockTime > Date.now()) {
          const minsLeft = Math.max(1, Math.ceil((unlockTime - Date.now()) / 60_000));
          db.prepare(
            'INSERT INTO security_login_attempts (id, identifier, client_ip, succeeded, reason) VALUES (?, ?, ?, 0, ?)'
          ).run(uuid(), cleanId.toLowerCase(), ip, 'account_locked');
          return sendJson(res, 423, {
            error: `Account temporarily locked due to repeated failed login attempts. Try again in ${minsLeft} minute(s) or contact System Admin.`,
            code: 'ACCOUNT_LOCKED',
          });
        }
      }

      // Constant-time password check (prevents timing-based user enumeration)
      const passwordValid = user ? verifyPassword(password, user.password_hash) : verifyPassword(password, DUMMY_PASSWORD_HASH) && false;

      if (!user || !passwordValid) {
        db.prepare(
          'INSERT INTO security_login_attempts (id, identifier, client_ip, succeeded, reason) VALUES (?, ?, ?, 0, ?)'
        ).run(uuid(), cleanId.toLowerCase(), ip, 'invalid_credentials');

        if (user) {
          const maxFails = Number(defenseState.max_failed_logins || 5);
          const lockMins = Number(defenseState.lockout_minutes || 15);
          const nextFails = Number(user.failed_login_attempts || 0) + 1;
          if (nextFails >= maxFails) {
            const lockedUntil = new Date(Date.now() + lockMins * 60_000).toISOString().replace('T', ' ').slice(0, 19);
            db.prepare("UPDATE users SET failed_login_attempts = ?, locked_until = ?, updated_at = datetime('now') WHERE id = ?").run(
              nextFails,
              lockedUntil,
              user.id
            );
            recordSecurityIncident(db, {
              severity: 'high',
              category: 'BRUTE_FORCE_LOCKOUT',
              clientIp: ip,
              actorUserId: user.id,
              requestMethod: 'POST',
              requestPath: pathname,
              summary: `Account ${user.email} automatically locked for ${lockMins}m after ${nextFails} consecutive failed login attempts`,
              evidence: { failed_attempts: nextFails },
              autoActionTaken: `Locked account for ${lockMins} minutes`,
            });
            return sendJson(res, 423, {
              error: `Too many failed login attempts. Account locked for ${lockMins} minutes to protect against brute-force attack.`,
              code: 'ACCOUNT_LOCKED',
            });
          } else {
            db.prepare("UPDATE users SET failed_login_attempts = ?, updated_at = datetime('now') WHERE id = ?").run(nextFails, user.id);
          }
        }
        return sendJson(res, 401, { error: 'Invalid credentials. Please verify your email/registration number and password.' });
      }
      if (!user.is_active) {
        return sendJson(res, 403, { error: 'Account is deactivated or quarantined. Contact KSG System Administration.' });
      }

      // Reset brute-force counters on valid authentication
      db.prepare(
        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now'), last_login_ip = ? WHERE id = ?"
      ).run(ip, user.id);
      db.prepare('INSERT INTO security_login_attempts (id, identifier, client_ip, succeeded, reason) VALUES (?, ?, ?, 1, ?)').run(
        uuid(),
        cleanId.toLowerCase(),
        ip,
        'authenticated'
      );

      const token = issueSessionToken(user);
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString().replace('T', ' ').slice(0, 19);
      db.prepare('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, user.id, expiresAt);

      const authUser = getAuthenticatedUser({ headers: { authorization: `Bearer ${token}` } }, urlObj);
      writeAudit({
        actorUserId: authUser.id,
        actorName: authUser.full_name,
        actorRole: authUser.role,
        campusId: authUser.campus_id,
        action: 'USER_LOGIN',
        entityType: 'users',
        entityId: authUser.id,
        ip,
      });

      return sendJson(res, 200, { token, user: authUser });
    }

    // Participant Self-Registration / Account Activation
    if (pathname === '/api/auth/register-participant' && method === 'POST') {
      const { registration_number, email, password, full_name, phone } = await readBody(req);
      if (!email || !password || password.length < 8) {
        return sendJson(res, 400, { error: 'Valid email and password (minimum 8 characters) are required.' });
      }

      const existingUser = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(email.trim());
      if (existingUser) {
        return sendJson(res, 409, { error: 'An account with this email already exists. Please sign in instead.' });
      }

      const participant = registration_number
        ? db.prepare('SELECT * FROM participants WHERE upper(registration_number) = upper(?)').get(registration_number.trim())
        : db.prepare('SELECT * FROM participants WHERE lower(email) = lower(?)').get(email.trim());

      const embu = db.prepare('SELECT id FROM campuses WHERE is_pilot = 1 LIMIT 1').get() || db.prepare('SELECT id FROM campuses LIMIT 1').get();
      const campusId = participant?.campus_id || embu.id;
      const userId = uuid();
      const roleRow = db.prepare("SELECT id FROM roles WHERE code = 'participant'").get();

      db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'Training Participant', ?, 1)`
      ).run(
        userId,
        email.trim().toLowerCase(),
        hashPassword(password),
        participant?.full_name || full_name?.trim() || email.split('@')[0],
        participant?.phone || phone || null,
        participant?.registration_number || registration_number?.trim() || null,
        campusId,
        participant?.organization || 'Public Service Participant'
      );

      db.prepare('INSERT INTO user_roles (id, user_id, role_id, campus_id, is_active) VALUES (?, ?, ?, ?, 1)').run(
        uuid(), userId, roleRow.id, campusId
      );

      if (participant) {
        db.prepare('UPDATE participants SET user_id = ? WHERE id = ?').run(userId, participant.id);
      }

      const token = issueSessionToken({ id: userId, email: email.trim().toLowerCase() });
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString().replace('T', ' ').slice(0, 19);
      db.prepare('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expiresAt);
      const authUser = getAuthenticatedUser({ headers: { authorization: `Bearer ${token}` } }, urlObj);

      writeAudit({
        actorUserId: userId,
        actorName: authUser.full_name,
        actorRole: 'participant',
        campusId,
        action: 'PARTICIPANT_ACCOUNT_CREATED',
        entityType: 'users',
        entityId: userId,
        newValues: { email: authUser.email, linked_participant_id: participant?.id || null },
        ip,
      });

      return sendJson(res, 201, { token, user: authUser, linked_existing_record: Boolean(participant) });
    }

    if (pathname === '/api/auth/forgot-password' && method === 'POST') {
      const { email } = await readBody(req);
      if (!email) return sendJson(res, 400, { error: 'Email address is required.' });
      const user = db.prepare('SELECT id, email, full_name, campus_id FROM users WHERE lower(email) = lower(?)').get(email.trim());
      if (user) {
        const resetToken = crypto.randomBytes(20).toString('hex');
        const expiresAt = new Date(Date.now() + 1000 * 60 * 30).toISOString().replace('T', ' ').slice(0, 19);
        db.prepare('INSERT INTO password_resets (token, user_id, email, expires_at) VALUES (?, ?, ?, ?)').run(
          resetToken, user.id, user.email, expiresAt
        );
        writeAudit({
          actorUserId: user.id,
          actorName: user.full_name,
          actorRole: 'user',
          campusId: user.campus_id,
          action: 'PASSWORD_RESET_REQUESTED',
          entityType: 'users',
          entityId: user.id,
          ip,
        });
        return sendJson(res, 200, {
          ok: true,
          message: 'Password reset instructions have been issued.',
          // Provided exclusively in local pilot mode so user can test full reset flow offline
          pilot_reset_token: resetToken,
        });
      }
      return sendJson(res, 200, { ok: true, message: 'If an account matches that email, reset instructions have been sent.' });
    }

    if (pathname === '/api/auth/reset-password' && method === 'POST') {
      const { token, new_password } = await readBody(req);
      if (!token || !new_password || new_password.length < 8) {
        return sendJson(res, 400, { error: 'Valid reset token and new password (min 8 chars) required.' });
      }
      const row = db
        .prepare("SELECT * FROM password_resets WHERE token = ? AND used = 0 AND expires_at > datetime('now')")
        .get(token);
      if (!row) return sendJson(res, 400, { error: 'Invalid or expired reset token.' });

      db.prepare("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?").run(hashPassword(new_password), row.user_id);
      db.prepare('UPDATE password_resets SET used = 1 WHERE token = ?').run(token);
      db.prepare('DELETE FROM auth_sessions WHERE user_id = ?').run(row.user_id);

      return sendJson(res, 200, { ok: true, message: 'Password updated successfully. You may now sign in.' });
    }

    // ========================================================================
    // AUTHENTICATED ROUTES BELOW
    // ========================================================================
    const user = getAuthenticatedUser(req, urlObj);
    if (!user) {
      return sendJson(res, 401, { error: 'Authentication required.' });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      return sendJson(res, 200, { user });
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      revokedTokens.add(user.token);
      db.prepare('DELETE FROM auth_sessions WHERE token = ?').run(user.token);
      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: user.campus_id,
        action: 'USER_LOGOUT',
        entityType: 'users',
        entityId: user.id,
        ip,
      });
      return sendJson(res, 200, { ok: true });
    }

    // ========================================================================
    // DASHBOARD SUMMARY & ANALYTICS
    // ========================================================================
    if (pathname === '/api/dashboard/summary' && method === 'GET') {
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const cWhere = campusFilter ? 'WHERE campus_id = ?' : '';
      const cArgs = campusFilter ? [campusFilter] : [];

      const totalParticipants = db.prepare(`SELECT COUNT(*) as c FROM participants ${cWhere}`).get(...cArgs).c;
      const totalProgrammes = db.prepare(`SELECT COUNT(*) as c FROM programmes ${cWhere}`).get(...cArgs).c;
      const pendingAcademic = db.prepare(`SELECT COUNT(*) as c FROM academic_clearances ${cWhere ? cWhere + " AND status = 'Pending'" : "WHERE status = 'Pending'"}`).get(...cArgs).c;
      const pendingFinancial = db.prepare(`SELECT COUNT(*) as c FROM financial_clearances ${cWhere ? cWhere + " AND status IN ('Pending','Partially Paid','Fully Paid')" : "WHERE status IN ('Pending','Partially Paid','Fully Paid')"}`).get(...cArgs).c;
      const eligibleForCerts = db.prepare(`SELECT COUNT(*) as c FROM participant_enrolments ${cWhere ? cWhere + " AND workflow_status = 'Eligible for Certificate Generation'" : "WHERE workflow_status = 'Eligible for Certificate Generation'"}`).get(...cArgs).c;
      const certsGenerated = db.prepare(`SELECT COUNT(*) as c FROM certificates ${cWhere}`).get(...cArgs).c;
      const certsAwaitingDirector = db.prepare(`SELECT COUNT(*) as c FROM certificates ${cWhere ? cWhere + " AND status = 'Awaiting Director Approval'" : "WHERE status = 'Awaiting Director Approval'"}`).get(...cArgs).c;
      const certsApproved = db.prepare(`SELECT COUNT(*) as c FROM certificates ${cWhere ? cWhere + " AND status IN ('Approved and Digitally Signed','Certificate Available for Download')" : "WHERE status IN ('Approved and Digitally Signed','Certificate Available for Download')"}`).get(...cArgs).c;
      const certsDraft = db.prepare(`SELECT COUNT(*) as c FROM certificates ${cWhere ? cWhere + " AND status = 'Certificate Draft'" : "WHERE status = 'Certificate Draft'"}`).get(...cArgs).c;
      const certsRejected = db.prepare(`SELECT COUNT(*) as c FROM certificates ${cWhere ? cWhere + " AND status = 'Director Rejected'" : "WHERE status = 'Director Rejected'"}`).get(...cArgs).c;
      const certsDownloaded = db.prepare(`SELECT COALESCE(SUM(download_count), 0) as c FROM certificates ${cWhere}`).get(...cArgs).c;

      const statusBreakdown = db
        .prepare(`SELECT workflow_status as status, COUNT(*) as count FROM participant_enrolments ${cWhere} GROUP BY workflow_status ORDER BY count DESC`)
        .all(...cArgs);

      const programmeStats = db
        .prepare(
          `SELECT pr.id, pr.code, pr.title, pr.department,
                  COUNT(DISTINCT pe.id) as enrolled,
                  SUM(CASE WHEN pe.academic_status = 'Approved' THEN 1 ELSE 0 END) as academic_approved,
                  SUM(CASE WHEN pe.financial_status = 'Approved' THEN 1 ELSE 0 END) as financial_approved,
                  COUNT(DISTINCT CASE WHEN cert.status IN ('Approved and Digitally Signed','Certificate Available for Download') THEN cert.id END) as certificates_signed
             FROM programmes pr
             LEFT JOIN participant_enrolments pe ON pe.programme_id = pr.id
             LEFT JOIN certificates cert ON cert.enrolment_id = pe.id
            ${campusFilter ? 'WHERE pr.campus_id = ?' : ''}
            GROUP BY pr.id
            ORDER BY enrolled DESC`
        )
        .all(...cArgs);

      const campusStats = db
        .prepare(
          `SELECT c.id, c.code, c.name, c.location, c.is_active, c.is_pilot,
                  COUNT(DISTINCT p.id) as participants,
                  COUNT(DISTINCT pr.id) as programmes,
                  COUNT(DISTINCT cert.id) as certificates_total,
                  COUNT(DISTINCT CASE WHEN cert.status IN ('Approved and Digitally Signed','Certificate Available for Download') THEN cert.id END) as certificates_signed
             FROM campuses c
             LEFT JOIN participants p ON p.campus_id = c.id
             LEFT JOIN programmes pr ON pr.campus_id = c.id
             LEFT JOIN certificates cert ON cert.campus_id = c.id
            GROUP BY c.id
            ORDER BY c.is_pilot DESC, c.is_active DESC, c.name ASC`
        )
        .all();

      const recentActivity = db
        .prepare(`SELECT * FROM audit_logs ${cWhere} ORDER BY created_at DESC LIMIT 12`)
        .all(...cArgs);

      const recentApprovals = db
        .prepare(
          `SELECT da.*, cert.serial_number, cert.recipient_name, cert.programme_title, u.full_name as director_full_name
             FROM director_approvals da
             JOIN certificates cert ON cert.id = da.certificate_id
             JOIN users u ON u.id = da.director_user_id
            ${campusFilter ? 'WHERE da.campus_id = ?' : ''}
            ORDER BY da.acted_at DESC LIMIT 10`
        )
        .all(...cArgs);

      const financialSummary = hasRole(user, 'admin', 'finance', 'director')
        ? db
            .prepare(
              `SELECT COALESCE(SUM(total_programme_fees), 0) as total_fees,
                      COALESCE(SUM(total_amount_paid), 0) as total_paid,
                      COALESCE(SUM(outstanding_balance), 0) as total_outstanding
                 FROM financial_records ${cWhere}`
            )
            .get(...cArgs)
        : null;

      return sendJson(res, 200, {
        kpis: {
          total_participants: totalParticipants,
          total_programmes: totalProgrammes,
          pending_academic_approvals: pendingAcademic,
          pending_financial_approvals: pendingFinancial,
          eligible_for_certificates: eligibleForCerts,
          certificates_generated: certsGenerated,
          certificates_draft: certsDraft,
          certificates_awaiting_director: certsAwaitingDirector,
          certificates_approved: certsApproved,
          certificates_rejected: certsRejected,
          certificates_downloaded: certsDownloaded,
        },
        financial_summary: financialSummary,
        status_breakdown: statusBreakdown,
        programme_stats: programmeStats,
        campus_stats: campusStats,
        recent_activity: recentActivity,
        recent_approvals: recentApprovals,
      });
    }

    if (pathname === '/api/reports/analytics' && method === 'GET') {
      if (!hasRole(user, 'admin', 'director', 'ict', 'finance')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const fromDate = urlObj.searchParams.get('from') || '2020-01-01';
      const toDate = urlObj.searchParams.get('to') || '2099-12-31';
      const args = campusFilter ? [campusFilter, fromDate, toDate] : [fromDate, toDate];
      const campusSql = campusFilter ? 'pe.campus_id = ? AND' : '';

      const journeys = db
        .prepare(
          `SELECT pe.id as enrolment_id, p.full_name, p.registration_number, pr.title as programme_title,
                  pr.department, c.name as campus_name, pe.training_start_date, pe.training_completion_date,
                  pe.workflow_status, pe.academic_status, pe.financial_status,
                  cert.serial_number, cert.status as certificate_status, cert.approved_at, cert.download_count,
                  fr.total_programme_fees, fr.total_amount_paid, fr.outstanding_balance
             FROM participant_enrolments pe
             JOIN participants p ON p.id = pe.participant_id
             JOIN programmes pr ON pr.id = pe.programme_id
             JOIN campuses c ON c.id = pe.campus_id
             LEFT JOIN financial_records fr ON fr.enrolment_id = pe.id
             LEFT JOIN certificates cert ON cert.id = (
               SELECT id FROM certificates WHERE enrolment_id = pe.id ORDER BY created_at DESC LIMIT 1
             )
            WHERE ${campusSql} pe.training_completion_date BETWEEN ? AND ?
            ORDER BY pe.created_at DESC`
        )
        .all(...args);

      const verificationsCount = db.prepare('SELECT verification_result, COUNT(*) as count FROM certificate_verifications GROUP BY verification_result').all();
      return sendJson(res, 200, { journeys, verification_stats: verificationsCount });
    }

    if (pathname === '/api/reports/financial-csv' && method === 'GET') {
      if (!hasRole(user, 'admin', 'finance', 'director')) {
        return sendJson(res, 403, { error: 'Only Finance, Director, or Admin may export financial reports.' });
      }
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const rows = db
        .prepare(
          `SELECT p.registration_number, p.full_name, pr.code as programme_code, pr.title as programme_title,
                  fr.total_programme_fees, fr.total_amount_paid, fr.outstanding_balance,
                  fr.payment_status, fc.status as clearance_status, fc.reviewed_at, fc.comments
             FROM financial_records fr
             JOIN participant_enrolments pe ON pe.id = fr.enrolment_id
             JOIN participants p ON p.id = pe.participant_id
             JOIN programmes pr ON pr.id = pe.programme_id
             JOIN financial_clearances fc ON fc.financial_record_id = fr.id
            ${campusFilter ? 'WHERE fr.campus_id = ?' : ''}
            ORDER BY p.registration_number ASC`
        )
        .all(...(campusFilter ? [campusFilter] : []));

      const header = 'Registration No,Participant Name,Programme Code,Programme Title,Total Fees (KES),Amount Paid (KES),Outstanding Balance (KES),Payment Status,Clearance Status,Reviewed At,Comments';
      const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const csv = [header, ...rows.map((r) => [
        r.registration_number, r.full_name, r.programme_code, r.programme_title,
        r.total_programme_fees, r.total_amount_paid, r.outstanding_balance,
        r.payment_status, r.clearance_status, r.reviewed_at || '', r.comments || '',
      ].map(esc).join(','))].join('\n');

      return sendBinary(res, 200, Buffer.from(csv, 'utf8'), 'text/csv; charset=utf-8', {
        'Content-Disposition': 'attachment; filename="KSG-Embu-Financial-Clearance-Report.csv"',
      });
    }

    // ========================================================================
    // PARTICIPANTS & ENROLMENTS
    // ========================================================================
    if (pathname === '/api/participants' && method === 'GET') {
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
      const status = urlObj.searchParams.get('status') || '';
      const programmeId = urlObj.searchParams.get('programme_id') || '';
      const classIdFilter = urlObj.searchParams.get('class_id') || '';
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));

      let sql = `
        SELECT p.*, pe.id as enrolment_id, pe.programme_id, pe.class_id, pe.training_start_date, pe.training_completion_date,
               pe.cohort, pe.workflow_status, pe.academic_status, pe.financial_status,
               pr.code as programme_code, pr.title as programme_title, pr.department, pr.certificate_type, pr.duration_label,
               tc.code as class_code, tc.name as class_name, tc.room_or_venue as class_venue,
               c.name as campus_name,
               cert.id as certificate_id, cert.serial_number, cert.status as certificate_status,
               fr.total_programme_fees, fr.total_amount_paid, fr.outstanding_balance
          FROM participants p
          JOIN participant_enrolments pe ON pe.participant_id = p.id
          JOIN programmes pr ON pr.id = pe.programme_id
          JOIN campuses c ON c.id = pe.campus_id
          LEFT JOIN training_classes tc ON tc.id = pe.class_id
          LEFT JOIN financial_records fr ON fr.enrolment_id = pe.id
          LEFT JOIN certificates cert ON cert.id = (
            SELECT id FROM certificates WHERE enrolment_id = pe.id ORDER BY created_at DESC LIMIT 1
          )
         WHERE 1=1
      `;
      const params = [];

      if (hasRole(user, 'participant') && !hasRole(user, 'admin', 'director', 'ict', 'program_assistant', 'finance', 'lecturer')) {
        const ownIds = getParticipantIdsForUser(user);
        if (ownIds.length === 0) return sendJson(res, 200, { participants: [] });
        sql += ` AND p.id IN (${ownIds.map(() => '?').join(',')})`;
        params.push(...ownIds);
      } else if (campusFilter) {
        sql += ' AND p.campus_id = ?';
        params.push(campusFilter);
      }

      if (hasRole(user, 'lecturer') && !hasRole(user, 'admin', 'director', 'ict', 'program_assistant', 'finance')) {
        const scope = appendLecturerEnrolmentScope(user, 'pe');
        sql += scope.sql;
        params.push(...scope.params);
      }

      if (hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'director', 'ict', 'finance', 'lecturer')) {
        const paClassIds = user.pa_class_ids || [];
        if (paClassIds.length > 0) {
          sql += ` AND (pe.class_id IN (${paClassIds.map(() => '?').join(',')}) OR pe.registered_by = ?)`;
          params.push(...paClassIds, user.id);
        } else {
          sql += ' AND pe.registered_by = ?';
          params.push(user.id);
        }
      }

      if (status) {
        sql += ' AND pe.workflow_status = ?';
        params.push(status);
      }
      if (programmeId) {
        sql += ' AND pe.programme_id = ?';
        params.push(programmeId);
      }
      if (classIdFilter) {
        sql += ' AND pe.class_id = ?';
        params.push(classIdFilter);
      }
      if (search) {
        sql += ' AND (lower(p.full_name) LIKE ? OR lower(p.registration_number) LIKE ? OR lower(p.email) LIKE ? OR lower(pr.title) LIKE ? OR lower(COALESCE(tc.name, \'\')) LIKE ? OR lower(COALESCE(tc.code, \'\')) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like, like, like, like);
      }
      sql += ' ORDER BY pe.created_at DESC';

      const rows = db.prepare(sql).all(...params);
      // Mask sensitive financial amounts for roles without financial permission
      const canSeeMoney = hasRole(user, 'admin', 'finance', 'director', 'participant');
      const sanitized = rows.map((r) => (canSeeMoney ? r : { ...r, total_programme_fees: undefined, total_amount_paid: undefined, outstanding_balance: undefined }));
      return sendJson(res, 200, { participants: sanitized });
    }

    // Preview next automatic class-based Registration / Admission Number
    if (pathname === '/api/participants/next-registration-number' && method === 'GET') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const campusId = hasRole(user, 'admin') && urlObj.searchParams.get('campus_id')
        ? urlObj.searchParams.get('campus_id')
        : user.campus_id;
      const classId = urlObj.searchParams.get('class_id') || null;
      const programmeId = urlObj.searchParams.get('programme_id') || null;
      const nextReg = generateNextRegistrationNumber(campusId, classId, programmeId);
      return sendJson(res, 200, nextReg);
    }

    if (pathname === '/api/participants' && method === 'POST') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Only Program Assistants, ICT, or Administrators can register participants.' });
      }
      const b = await readBody(req);
      const campusId = hasRole(user, 'admin') && b.campus_id ? b.campus_id : user.campus_id;
      const required = ['full_name', 'email', 'phone', 'programme_id', 'training_start_date', 'training_completion_date'];
      for (const field of required) {
        if (!String(b[field] || '').trim()) {
          return sendJson(res, 400, { error: `Field '${field}' is required.` });
        }
      }
      if (b.training_completion_date < b.training_start_date) {
        return sendJson(res, 400, { error: 'Training completion date cannot be earlier than start date.' });
      }

      const prog = db.prepare('SELECT * FROM programmes WHERE id = ? AND campus_id = ?').get(b.programme_id, campusId);
      if (!prog) return sendJson(res, 404, { error: 'Selected programme not found in this campus.' });

      let selectedClass = null;
      if (b.class_id) {
        selectedClass = db.prepare('SELECT * FROM training_classes WHERE id = ? AND campus_id = ?').get(b.class_id, campusId);
        if (!selectedClass) {
          return sendJson(res, 404, { error: 'Selected training class not found in this campus.' });
        }
        if (selectedClass.programme_id !== prog.id) {
          return sendJson(res, 400, { error: 'Selected training class does not belong to the chosen programme.' });
        }
      }

      // Enforce strict Program Assistant class assignment rule
      if (hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'ict')) {
        if (!selectedClass) {
          return sendJson(res, 400, {
            error: 'Please select one of your assigned training classes before registering a participant.',
          });
        }
        if (!(user.pa_class_ids || []).includes(selectedClass.id)) {
          return sendJson(res, 403, {
            error: `Forbidden: You are not assigned by System Admin as a Program Assistant for class '${selectedClass.name}' (${selectedClass.code}). You may only register participants into your assigned classes.`,
          });
        }
      }

      // Automatic class-based Registration / Admission Number when blank or auto mode requested
      const manualReg = b.auto_generate_registration_number === true ? '' : String(b.registration_number || '').trim().toUpperCase();
      const cleanReg = manualReg || generateNextRegistrationNumber(campusId, selectedClass?.id || null, prog.id).registration_number;

      // Duplicate check by registration number
      const existingPart = db
        .prepare('SELECT id, full_name FROM participants WHERE upper(registration_number) = upper(?)')
        .get(cleanReg);

      if (existingPart) {
        const dupEnrol = db
          .prepare('SELECT id FROM participant_enrolments WHERE participant_id = ? AND programme_id = ? AND training_start_date = ?')
          .get(existingPart.id, b.programme_id, b.training_start_date);
        if (dupEnrol) {
          return sendJson(res, 409, { error: `Duplicate registration blocked: ${cleanReg} is already registered for this programme and start date.` });
        }
        return sendJson(res, 409, { error: `Duplicate registration number blocked: ${cleanReg} already belongs to ${existingPart.full_name}.` });
      }

      const partId = uuid();
      const enrolId = uuid();
      const finRecId = uuid();
      const createPortalAccount = b.create_portal_account !== false;
      const cleanEmail = b.email.trim().toLowerCase();
      const cleanName = b.full_name.trim();

      if (createPortalAccount && b.portal_password && String(b.portal_password).trim().length < 8) {
        return sendJson(res, 400, { error: 'Student portal password must be at least 8 characters long.' });
      }

      db.prepare(
        `INSERT INTO participants (id, campus_id, registration_number, full_name, national_id, email, phone, organization, gender, created_by, is_verified)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
      ).run(
        partId, campusId, cleanReg, cleanName,
        b.national_id?.trim() || null, cleanEmail, b.phone.trim(),
        b.organization?.trim() || null, b.gender || null, user.id
      );

      db.prepare(
        `INSERT INTO participant_enrolments (id, participant_id, programme_id, class_id, campus_id, training_start_date, training_completion_date, cohort, workflow_status, academic_status, financial_status, registered_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Awaiting Academic Clearance', 'Pending', 'Pending', ?)`
      ).run(
        enrolId,
        partId,
        prog.id,
        selectedClass?.id || null,
        campusId,
        b.training_start_date,
        b.training_completion_date,
        b.cohort?.trim() || selectedClass?.name || `${prog.code}`,
        user.id
      );

      db.prepare('INSERT INTO academic_clearances (id, enrolment_id, campus_id, status) VALUES (?, ?, ?, ?)').run(
        uuid(), enrolId, campusId, 'Pending'
      );

      const defaultFee = Number(prog.default_fee || 0);
      db.prepare(
        `INSERT INTO financial_records (id, enrolment_id, campus_id, total_programme_fees, total_amount_paid, payment_status, updated_by)
         VALUES (?, ?, ?, ?, 0, ?, ?)`
      ).run(finRecId, enrolId, campusId, defaultFee, defaultFee === 0 ? 'Fully Paid' : 'Pending', user.id);

      db.prepare(
        `INSERT INTO financial_clearances (id, enrolment_id, financial_record_id, campus_id, status, meets_requirement)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).run(uuid(), enrolId, finRecId, campusId, defaultFee === 0 ? 'Fully Paid' : 'Pending', defaultFee === 0 ? 1 : 0);

      let portalAccount = null;
      if (createPortalAccount) {
        portalAccount = provisionParticipantPortalAccount({
          participantId: partId,
          email: cleanEmail,
          fullName: cleanName,
          phone: b.phone.trim(),
          registrationNumber: cleanReg,
          organization: b.organization?.trim() || null,
          campusId,
          actorUser: user,
          customPassword: b.portal_password,
          ip,
        });
      }

      createNotification({
        userId: portalAccount?.user_id || null,
        campusId,
        participantId: partId,
        title: portalAccount
          ? 'Student Portal Account Ready — KSG Online Certificate System'
          : 'Registration Confirmed — KSG Online Certificate System',
        message: portalAccount
          ? `Dear ${cleanName}, you have been registered (${cleanReg}) for ${prog.title}. Your Student Portal login is now active — sign in at /login using your email (${cleanEmail}) or registration number (${cleanReg}) to track clearances and download your certificate once approved.`
          : `Dear ${cleanName}, you have been registered (${cleanReg}) for ${prog.title}. Your record is now awaiting Academic and Financial clearance.`,
        eventType: 'participant_registered',
        channel: 'email',
        portalLink: '/participant',
        recipientEmail: cleanEmail,
        recipientPhone: b.phone.trim(),
      });

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId,
        action: 'PARTICIPANT_REGISTERED',
        entityType: 'participants',
        entityId: partId,
        newValues: {
          registration_number: cleanReg,
          full_name: cleanName,
          programme: prog.title,
          portal_account_provisioned: Boolean(portalAccount),
        },
        ip,
      });

      return sendJson(res, 201, {
        ok: true,
        participant_id: partId,
        enrolment_id: enrolId,
        registration_number: cleanReg,
        portal_account: portalAccount,
      });
    }

    // Bulk Participant Upload (CSV / Excel parsed JSON array) + Automatic Student Portal Provisioning
    if (pathname === '/api/participants/bulk' && method === 'POST') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const { rows, create_portal_accounts = true, default_portal_password = '' } = await readBody(req);
      if (!Array.isArray(rows) || rows.length === 0) {
        return sendJson(res, 400, { error: 'At least one participant row is required.' });
      }
      if (default_portal_password && String(default_portal_password).trim().length < 8) {
        return sendJson(res, 400, { error: 'Default batch portal password must be at least 8 characters long.' });
      }
      const campusId = user.campus_id;
      const programmes = db.prepare('SELECT * FROM programmes WHERE campus_id = ?').all(campusId);
      const campusClasses = db.prepare('SELECT * FROM training_classes WHERE campus_id = ? AND is_active = 1').all(campusId);
      const isPaOnly = hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'ict');
      const allowedPaClassIds = new Set(user.pa_class_ids || []);
      const created = [];
      const errors = [];

      rows.forEach((row, index) => {
        const lineNo = index + 2;
        const fullName = String(row.full_name || '').trim();
        const manualRowReg = String(row.registration_number || '').trim().toUpperCase();
        const email = String(row.email || '').trim().toLowerCase();
        const phone = String(row.phone || '').trim();
        const startDate = String(row.training_start_date || '').trim();
        const endDate = String(row.training_completion_date || '').trim();
        const progKey = String(row.programme_code || row.programme_name || '').trim().toLowerCase();

        if (!fullName || !email || !phone || !startDate || !endDate || !progKey) {
          errors.push({ row: lineNo, registration_number: manualRowReg || 'AUTO', error: 'Missing required fields (full_name, email, phone, programme, start/end dates).' });
          return;
        }
        const prog = programmes.find(
          (p) => p.code.toLowerCase() === progKey || p.title.toLowerCase() === progKey || p.title.toLowerCase().includes(progKey)
        );
        if (!prog) {
          errors.push({ row: lineNo, registration_number: manualRowReg || 'AUTO', error: `Programme '${row.programme_code || row.programme_name}' not found in Embu Campus.` });
          return;
        }

        const classKey = String(row.class_code || row.class_name || '').trim().toLowerCase();
        let matchedClass = classKey
          ? campusClasses.find(
              (cls) =>
                cls.programme_id === prog.id &&
                (cls.code.toLowerCase() === classKey || cls.name.toLowerCase() === classKey || cls.name.toLowerCase().includes(classKey))
            )
          : null;

        if (isPaOnly) {
          if (!matchedClass && !classKey) {
            const paProgClasses = campusClasses.filter((cls) => cls.programme_id === prog.id && allowedPaClassIds.has(cls.id));
            if (paProgClasses.length === 1) {
              matchedClass = paProgClasses[0];
            }
          }
          if (!matchedClass) {
            errors.push({
              row: lineNo,
              registration_number: manualRowReg || 'AUTO',
              error: classKey
                ? `Class '${row.class_code || row.class_name}' not found under ${prog.code}.`
                : `Specify a valid class_code from your assigned classes for ${prog.code}.`,
            });
            return;
          }
          if (!allowedPaClassIds.has(matchedClass.id)) {
            errors.push({
              row: lineNo,
              registration_number: manualRowReg || 'AUTO',
              error: `Forbidden: You are not assigned by System Admin as Program Assistant for class '${matchedClass.code}'.`,
            });
            return;
          }
        }

        // Auto-generate sequential class-based Registration / Admission Number when omitted
        const regNo = manualRowReg || generateNextRegistrationNumber(campusId, matchedClass?.id || null, prog.id).registration_number;
        const dup = db.prepare('SELECT id FROM participants WHERE upper(registration_number) = ?').get(regNo);
        if (dup) {
          errors.push({ row: lineNo, registration_number: regNo, error: `Duplicate registration number (${regNo}).` });
          return;
        }

        const partId = uuid();
        const enrolId = uuid();
        const finRecId = uuid();

        db.prepare(
          `INSERT INTO participants (id, campus_id, registration_number, full_name, national_id, email, phone, organization, gender, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(partId, campusId, regNo, fullName, row.national_id || null, email, phone, row.organization || null, row.gender || null, user.id);

        db.prepare(
          `INSERT INTO participant_enrolments (id, participant_id, programme_id, class_id, campus_id, training_start_date, training_completion_date, cohort, workflow_status, academic_status, financial_status, registered_by)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Awaiting Academic Clearance', 'Pending', 'Pending', ?)`
        ).run(enrolId, partId, prog.id, matchedClass?.id || null, campusId, startDate, endDate, row.cohort || matchedClass?.name || prog.code, user.id);

        db.prepare('INSERT INTO academic_clearances (id, enrolment_id, campus_id, status) VALUES (?, ?, ?, ?)').run(uuid(), enrolId, campusId, 'Pending');
        db.prepare(
          'INSERT INTO financial_records (id, enrolment_id, campus_id, total_programme_fees, total_amount_paid, payment_status, updated_by) VALUES (?, ?, ?, ?, 0, ?, ?)'
        ).run(finRecId, enrolId, campusId, prog.default_fee || 0, (prog.default_fee || 0) === 0 ? 'Fully Paid' : 'Pending', user.id);
        db.prepare(
          'INSERT INTO financial_clearances (id, enrolment_id, financial_record_id, campus_id, status, meets_requirement) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(uuid(), enrolId, finRecId, campusId, (prog.default_fee || 0) === 0 ? 'Fully Paid' : 'Pending', (prog.default_fee || 0) === 0 ? 1 : 0);

        let portalAccount = null;
        let portalError = null;
        if (create_portal_accounts) {
          try {
            const rowPass = String(row.portal_password || default_portal_password || '').trim();
            portalAccount = provisionParticipantPortalAccount({
              participantId: partId,
              email,
              fullName,
              phone,
              registrationNumber: regNo,
              organization: row.organization || null,
              campusId,
              actorUser: user,
              customPassword: rowPass || undefined,
              ip,
            });
          } catch (err) {
            portalError = err instanceof Error ? err.message : 'Portal provisioning failed';
          }
        }

        createNotification({
          userId: portalAccount?.user_id || null,
          campusId,
          participantId: partId,
          title: portalAccount ? 'Student Portal Account Created — KSG Certificates' : 'Registration Confirmed — KSG Certificates',
          message: portalAccount
            ? `Dear ${fullName}, your Student Portal account (${regNo} / ${email}) is active for ${prog.title}. Log in at /login to track your clearances.`
            : `Dear ${fullName}, you have been registered (${regNo}) for ${prog.title}.`,
          eventType: 'participant_registered',
          channel: 'email',
          portalLink: '/participant',
          recipientEmail: email,
          recipientPhone: phone,
        });

        created.push({
          participant_id: partId,
          registration_number: regNo,
          full_name: fullName,
          email,
          portal_status: portalAccount
            ? portalAccount.created
              ? 'Account Created'
              : 'Linked Existing Account'
            : portalError
            ? `Error: ${portalError}`
            : 'Not Requested',
          temporary_password: portalAccount?.temporary_password || null,
        });
      });

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId,
        action: 'BULK_PARTICIPANT_UPLOAD',
        entityType: 'participants',
        newValues: { imported_count: created.length, error_count: errors.length, create_portal_accounts },
        ip,
      });

      return sendJson(res, 200, { ok: true, imported_count: created.length, error_count: errors.length, created, errors });
    }

    // Program Assistant / ICT / Admin: Provision or Reset Student Portal Login for an Existing Participant
    const partPortalMatch = pathname.match(/^\/api\/participants\/([^/]+)\/provision-portal$/);
    if (partPortalMatch && method === 'POST') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Only Program Assistants, ICT, or Administrators may provision participant portal accounts.' });
      }
      const partId = partPortalMatch[1];
      const existing = db.prepare('SELECT * FROM participants WHERE id = ?').get(partId);
      if (!existing) return sendJson(res, 404, { error: 'Participant not found.' });
      if (!hasRole(user, 'admin') && existing.campus_id !== user.campus_id) {
        return sendJson(res, 403, { error: 'Campus isolation violation.' });
      }
      const b = await readBody(req);
      const portalAccount = provisionParticipantPortalAccount({
        participantId: existing.id,
        email: existing.email,
        fullName: existing.full_name,
        phone: existing.phone,
        registrationNumber: existing.registration_number,
        organization: existing.organization,
        campusId: existing.campus_id,
        actorUser: user,
        customPassword: b.portal_password,
        resetExistingPassword: Boolean(b.reset_password),
        ip,
      });

      createNotification({
        userId: portalAccount.user_id,
        campusId: existing.campus_id,
        participantId: existing.id,
        title: portalAccount.password_reset ? 'Student Portal Password Reset' : 'Student Portal Access Activated',
        message: `Dear ${existing.full_name}, your KSG Student Portal login (${existing.registration_number} / ${existing.email}) is active. Sign in at /login to track your clearances and download approved certificates.`,
        eventType: 'portal_account_provisioned',
        channel: 'email',
        portalLink: '/participant',
        recipientEmail: existing.email,
        recipientPhone: existing.phone,
      });

      return sendJson(res, 200, { ok: true, portal_account: portalAccount });
    }

    // Update participant details (PA only before ICT generates active certificate, or when correction requested)
    const partPatchMatch = pathname.match(/^\/api\/participants\/([^/]+)$/);
    if (partPatchMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const partId = partPatchMatch[1];
      const existing = db.prepare('SELECT * FROM participants WHERE id = ?').get(partId);
      if (!existing) return sendJson(res, 404, { error: 'Participant not found.' });
      if (!hasRole(user, 'admin') && existing.campus_id !== user.campus_id) {
        return sendJson(res, 403, { error: 'Campus isolation violation.' });
      }

      const activeCert = db
        .prepare("SELECT id, status FROM certificates WHERE participant_id = ? AND status NOT IN ('Director Rejected') LIMIT 1")
        .get(partId);

      if (activeCert && hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'ict') && !existing.correction_requested) {
        return sendJson(res, 409, {
          error: `Participant details are locked because ICT has already generated certificate (${activeCert.status}).`,
        });
      }
      if (activeCert && ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(activeCert.status) && !hasRole(user, 'admin')) {
        return sendJson(res, 409, { error: 'Participant identity cannot be modified after a certificate has been approved and digitally signed.' });
      }

      const b = await readBody(req);
      db.prepare(
        `UPDATE participants
            SET full_name = ?, national_id = ?, email = ?, phone = ?, organization = ?, gender = ?,
                correction_requested = CASE WHEN ? = 1 THEN 0 ELSE correction_requested END,
                correction_notes = CASE WHEN ? = 1 THEN NULL ELSE correction_notes END,
                updated_at = datetime('now')
          WHERE id = ?`
      ).run(
        b.full_name?.trim() || existing.full_name,
        b.national_id !== undefined ? b.national_id : existing.national_id,
        b.email?.trim().toLowerCase() || existing.email,
        b.phone?.trim() || existing.phone,
        b.organization !== undefined ? b.organization : existing.organization,
        b.gender !== undefined ? b.gender : existing.gender,
        b.resolve_correction ? 1 : 0,
        b.resolve_correction ? 1 : 0,
        partId
      );

      // Optional class reassignment when enrolment_id and class_id are supplied
      if (b.enrolment_id && b.class_id !== undefined) {
        const enrolRow = db.prepare('SELECT * FROM participant_enrolments WHERE id = ? AND participant_id = ?').get(b.enrolment_id, partId);
        if (enrolRow) {
          if (b.class_id) {
            if (hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'ict') && !(user.pa_class_ids || []).includes(b.class_id)) {
              return sendJson(res, 403, { error: 'Forbidden: Program Assistants can only assign participants to their own assigned classes.' });
            }
            const cls = db.prepare('SELECT * FROM training_classes WHERE id = ? AND campus_id = ?').get(b.class_id, existing.campus_id);
            if (cls) {
              db.prepare("UPDATE participant_enrolments SET class_id = ?, programme_id = ?, cohort = ?, updated_at = datetime('now') WHERE id = ?").run(
                cls.id,
                cls.programme_id,
                cls.name,
                enrolRow.id
              );
            }
          } else if (hasRole(user, 'admin', 'ict')) {
            db.prepare("UPDATE participant_enrolments SET class_id = NULL, updated_at = datetime('now') WHERE id = ?").run(enrolRow.id);
          }
        }
      }

      if (b.resolve_correction) {
        notifyRoleUsersInCampus(existing.campus_id, 'ict', {
          title: 'Participant Correction Submitted',
          message: `Program Assistant ${user.full_name} updated details for ${b.full_name || existing.full_name} (${existing.registration_number}). Ready for ICT verification.`,
          eventType: 'correction_submitted',
          portalLink: '/participants',
          participantId: partId,
        });
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: existing.campus_id,
        action: b.resolve_correction ? 'PARTICIPANT_CORRECTION_SUBMITTED' : 'PARTICIPANT_UPDATED',
        entityType: 'participants',
        entityId: partId,
        oldValues: { full_name: existing.full_name, email: existing.email, phone: existing.phone },
        newValues: { full_name: b.full_name || existing.full_name, email: b.email || existing.email, phone: b.phone || existing.phone },
        ip,
      });

      return sendJson(res, 200, { ok: true });
    }

    const partActionMatch = pathname.match(/^\/api\/participants\/([^/]+)\/(verify|request-correction)$/);
    if (partActionMatch && method === 'POST') {
      if (!hasRole(user, 'admin', 'ict')) {
        return sendJson(res, 403, { error: 'Only ICT or Administrators can verify or return participant records.' });
      }
      const [, partId, action] = partActionMatch;
      const existing = db.prepare('SELECT * FROM participants WHERE id = ?').get(partId);
      if (!existing) return sendJson(res, 404, { error: 'Participant not found.' });
      if (!hasRole(user, 'admin') && existing.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Forbidden' });

      const b = await readBody(req);
      if (action === 'verify') {
        db.prepare("UPDATE participants SET is_verified = 1, correction_requested = 0, correction_notes = NULL, updated_at = datetime('now') WHERE id = ?").run(partId);
        writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId: existing.campus_id, action: 'ICT_VERIFIED_PARTICIPANT', entityType: 'participants', entityId: partId, ip });
        return sendJson(res, 200, { ok: true });
      } else {
        if (!String(b.notes || '').trim()) return sendJson(res, 400, { error: 'Correction reason/notes are required.' });
        db.prepare("UPDATE participants SET is_verified = 0, correction_requested = 1, correction_notes = ?, updated_at = datetime('now') WHERE id = ?").run(b.notes.trim(), partId);
        notifyRoleUsersInCampus(existing.campus_id, 'program_assistant', {
          title: 'Participant Record Returned for Correction',
          message: `ICT returned ${existing.full_name} (${existing.registration_number}) for correction: ${b.notes.trim()}`,
          eventType: 'correction_requested',
          portalLink: '/participants',
          participantId: partId,
        });
        writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId: existing.campus_id, action: 'ICT_REQUESTED_CORRECTION', entityType: 'participants', entityId: partId, newValues: { notes: b.notes.trim() }, ip });
        return sendJson(res, 200, { ok: true });
      }
    }

    // ========================================================================
    // ACADEMIC CLEARANCE (LECTURER PORTAL)
    // ========================================================================
    if (pathname === '/api/academic-clearances' && method === 'GET') {
      if (!hasRole(user, 'admin', 'lecturer', 'director', 'ict', 'program_assistant')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const status = urlObj.searchParams.get('status') || '';
      const classIdFilter = urlObj.searchParams.get('class_id') || '';
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT ac.*, pe.programme_id, pe.class_id, pe.training_start_date, pe.training_completion_date, pe.cohort, pe.workflow_status, pe.financial_status,
               p.id as participant_id, p.full_name, p.registration_number, p.email, p.organization,
               pr.code as programme_code, pr.title as programme_title, pr.department,
               tc.code as class_code, tc.name as class_name, tc.room_or_venue as class_venue,
               u.full_name as lecturer_name
          FROM academic_clearances ac
          JOIN participant_enrolments pe ON pe.id = ac.enrolment_id
          JOIN participants p ON p.id = pe.participant_id
          JOIN programmes pr ON pr.id = pe.programme_id
          LEFT JOIN training_classes tc ON tc.id = pe.class_id
          LEFT JOIN users u ON u.id = ac.lecturer_user_id
         WHERE 1=1
      `;
      const params = [];
      if (campusFilter) {
        sql += ' AND ac.campus_id = ?';
        params.push(campusFilter);
      }
      if (hasRole(user, 'lecturer') && !hasRole(user, 'admin')) {
        const scope = appendLecturerEnrolmentScope(user, 'pe');
        sql += scope.sql;
        params.push(...scope.params);
      }
      if (status) {
        sql += ' AND ac.status = ?';
        params.push(status);
      }
      if (classIdFilter) {
        sql += ' AND pe.class_id = ?';
        params.push(classIdFilter);
      }
      if (search) {
        sql += ' AND (lower(p.full_name) LIKE ? OR lower(p.registration_number) LIKE ? OR lower(pr.title) LIKE ? OR lower(COALESCE(tc.name, \'\')) LIKE ? OR lower(COALESCE(tc.code, \'\')) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like, like, like);
      }
      sql += ' ORDER BY ac.updated_at DESC';
      return sendJson(res, 200, { clearances: db.prepare(sql).all(...params) });
    }

    const acadMatch = pathname.match(/^\/api\/academic-clearances\/([^/]+)$/);
    if (acadMatch && method === 'PATCH') {
      if (!hasRole(user, 'lecturer', 'admin')) {
        return sendJson(res, 403, { error: 'Only authorized Lecturers may approve or reject academic clearance.' });
      }
      const enrolmentId = acadMatch[1];
      const enrol = db
        .prepare(
          `SELECT pe.*, p.full_name, p.email, p.phone, p.user_id as participant_user_id, p.registration_number,
                  pr.title as programme_title, tc.name as class_name, tc.code as class_code
             FROM participant_enrolments pe
             JOIN participants p ON p.id = pe.participant_id
             JOIN programmes pr ON pr.id = pe.programme_id
             LEFT JOIN training_classes tc ON tc.id = pe.class_id
            WHERE pe.id = ?`
        )
        .get(enrolmentId);
      if (!enrol) return sendJson(res, 404, { error: 'Enrolment not found.' });
      if (!hasRole(user, 'admin') && enrol.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Campus isolation violation.' });
      if (hasRole(user, 'lecturer') && !hasRole(user, 'admin') && !canLecturerAccessEnrolment(user, enrol)) {
        return sendJson(res, 403, {
          error: enrol.class_id
            ? `Forbidden: You are not assigned by System Admin as a Lecturer for class '${enrol.class_name || enrol.class_code}'.`
            : 'Forbidden: You are not assigned as Lecturer for this programme.',
        });
      }

      const b = await readBody(req);
      const nextStatus = b.status;
      if (!['Pending', 'Approved', 'Rejected'].includes(nextStatus)) {
        return sendJson(res, 400, { error: 'Status must be Pending, Approved, or Rejected.' });
      }
      const attended = b.attended_training ? 1 : 0;
      const completed = b.completed_course ? 1 : 0;
      const fulfilled = b.fulfilled_requirements ? 1 : 0;
      const comments = String(b.comments || '').trim();

      if (nextStatus === 'Approved' && (!attended || !completed || !fulfilled)) {
        return sendJson(res, 400, { error: 'Attendance, course completion, and academic requirements must all be confirmed before approving academic clearance.' });
      }
      if (nextStatus === 'Rejected' && !comments) {
        return sendJson(res, 400, { error: 'Comments explaining the reason are mandatory when rejecting academic clearance.' });
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE academic_clearances
            SET lecturer_user_id = ?, attended_training = ?, completed_course = ?, fulfilled_requirements = ?,
                status = ?, comments = ?, reviewed_at = ?, updated_at = datetime('now')
          WHERE enrolment_id = ?`
      ).run(user.id, attended, completed, fulfilled, nextStatus, comments || null, now, enrolmentId);

      const workflow = recomputeEnrolmentWorkflow(enrolmentId);

      // Notifications
      createNotification({
        userId: enrol.participant_user_id,
        campusId: enrol.campus_id,
        participantId: enrol.participant_id,
        title: `Academic Clearance ${nextStatus}`,
        message:
          nextStatus === 'Approved'
            ? `Your academic clearance for ${enrol.programme_title} has been approved by ${user.full_name}.`
            : `Your academic clearance for ${enrol.programme_title} was rejected. Reason: ${comments}`,
        eventType: nextStatus === 'Approved' ? 'academic_approved' : 'academic_rejected',
        channel: 'email',
        portalLink: '/participant',
        recipientEmail: enrol.email,
        recipientPhone: enrol.phone,
      });

      if (workflow.workflow_status === 'Eligible for Certificate Generation') {
        notifyRoleUsersInCampus(enrol.campus_id, 'ict', {
          title: 'Participant Eligible for Certificate Generation',
          message: `${enrol.full_name} (${enrol.registration_number}) has both Academic and Financial clearance approved for ${enrol.programme_title}.`,
          eventType: 'eligible_for_generation',
          portalLink: '/certificates/generate',
          participantId: enrol.participant_id,
        });
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: enrol.campus_id,
        action: `ACADEMIC_CLEARANCE_${nextStatus.toUpperCase()}`,
        entityType: 'academic_clearances',
        entityId: enrolmentId,
        newValues: { status: nextStatus, attended: Boolean(attended), completed: Boolean(completed), fulfilled: Boolean(fulfilled), comments, workflow_status: workflow.workflow_status },
        ip,
      });

      return sendJson(res, 200, { ok: true, workflow });
    }

    // ========================================================================
    // FINANCIAL CLEARANCE & PAYMENTS (FINANCE PORTAL)
    // ========================================================================
    if (pathname === '/api/financial-clearances' && method === 'GET') {
      if (!hasRole(user, 'admin', 'finance', 'director')) {
        return sendJson(res, 403, { error: 'Financial records are strictly restricted to authorized Finance officers and Directors.' });
      }
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const status = urlObj.searchParams.get('status') || '';
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT fr.id as financial_record_id, fr.enrolment_id, fr.campus_id,
               fr.total_programme_fees, fr.total_amount_paid, fr.outstanding_balance, fr.payment_status,
               fc.id as financial_clearance_id, fc.status as clearance_status, fc.meets_requirement, fc.comments, fc.reviewed_at,
               pe.academic_status, pe.workflow_status, pe.training_start_date, pe.training_completion_date,
               p.id as participant_id, p.full_name, p.registration_number, p.email, p.phone, p.organization,
               pr.code as programme_code, pr.title as programme_title,
               c.min_payment_percentage,
               u.full_name as finance_officer_name
          FROM financial_records fr
          JOIN financial_clearances fc ON fc.financial_record_id = fr.id
          JOIN participant_enrolments pe ON pe.id = fr.enrolment_id
          JOIN participants p ON p.id = pe.participant_id
          JOIN programmes pr ON pr.id = pe.programme_id
          JOIN campuses c ON c.id = fr.campus_id
          LEFT JOIN users u ON u.id = fc.finance_user_id
         WHERE 1=1
      `;
      const params = [];
      if (campusFilter) {
        sql += ' AND fr.campus_id = ?';
        params.push(campusFilter);
      }
      if (status) {
        sql += ' AND fc.status = ?';
        params.push(status);
      }
      if (search) {
        sql += ' AND (lower(p.full_name) LIKE ? OR lower(p.registration_number) LIKE ? OR lower(pr.title) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      sql += ' ORDER BY fr.updated_at DESC';

      const rows = db.prepare(sql).all(...params);
      const txStmt = db.prepare(
        `SELECT pt.*, u.full_name as recorded_by_name
           FROM payment_transactions pt
           LEFT JOIN users u ON u.id = pt.recorded_by
          WHERE pt.financial_record_id = ?
          ORDER BY pt.payment_date DESC, pt.created_at DESC`
      );
      const enriched = rows.map((r) => ({ ...r, transactions: txStmt.all(r.financial_record_id) }));
      return sendJson(res, 200, { records: enriched });
    }

    const finFeesMatch = pathname.match(/^\/api\/financial-clearances\/([^/]+)\/fees$/);
    if (finFeesMatch && method === 'PATCH') {
      if (!hasRole(user, 'finance', 'admin')) {
        return sendJson(res, 403, { error: 'Only Finance officers may modify programme fee totals.' });
      }
      const enrolmentId = finFeesMatch[1];
      const rec = db.prepare('SELECT fr.*, c.min_payment_percentage FROM financial_records fr JOIN campuses c ON c.id = fr.campus_id WHERE fr.enrolment_id = ?').get(enrolmentId);
      if (!rec) return sendJson(res, 404, { error: 'Financial record not found.' });
      if (!hasRole(user, 'admin') && rec.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Forbidden' });

      const b = await readBody(req);
      const totalFees = Number(b.total_programme_fees);
      if (Number.isNaN(totalFees) || totalFees < 0) return sendJson(res, 400, { error: 'Valid non-negative programme fees required.' });

      const paid = Number(rec.total_amount_paid || 0);
      const payStatus = totalFees === 0 || paid >= totalFees ? 'Fully Paid' : paid > 0 ? 'Partially Paid' : 'Pending';
      const meets = totalFees === 0 || (paid / totalFees) * 100 >= Number(rec.min_payment_percentage || 100) ? 1 : 0;

      db.prepare("UPDATE financial_records SET total_programme_fees = ?, payment_status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
        totalFees, payStatus, user.id, rec.id
      );
      db.prepare(
        `UPDATE financial_clearances
            SET meets_requirement = ?,
                status = CASE WHEN status IN ('Approved','Rejected') THEN status ELSE ? END,
                updated_at = datetime('now')
          WHERE financial_record_id = ?`
      ).run(meets, payStatus, rec.id);

      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId: rec.campus_id, action: 'FINANCIAL_FEES_UPDATED', entityType: 'financial_records', entityId: rec.id, oldValues: { total_programme_fees: rec.total_programme_fees }, newValues: { total_programme_fees: totalFees }, ip });
      return sendJson(res, 200, { ok: true });
    }

    const finPayMatch = pathname.match(/^\/api\/financial-clearances\/([^/]+)\/payments$/);
    if (finPayMatch && method === 'POST') {
      if (!hasRole(user, 'finance', 'admin')) {
        return sendJson(res, 403, { error: 'Only Finance officers may record payments.' });
      }
      const enrolmentId = finPayMatch[1];
      const rec = db.prepare('SELECT fr.*, c.min_payment_percentage FROM financial_records fr JOIN campuses c ON c.id = fr.campus_id WHERE fr.enrolment_id = ?').get(enrolmentId);
      if (!rec) return sendJson(res, 404, { error: 'Financial record not found.' });
      if (!hasRole(user, 'admin') && rec.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Forbidden' });

      const b = await readBody(req);
      const amount = Number(b.amount_paid);
      const payRef = String(b.payment_reference || '').trim().toUpperCase();
      const payDate = String(b.payment_date || new Date().toISOString().slice(0, 10));
      const methodUsed = String(b.payment_method || 'eCitizen');

      if (!payRef || Number.isNaN(amount) || amount <= 0) {
        return sendJson(res, 400, { error: 'Payment reference number and positive amount paid are required.' });
      }
      const dupRef = db.prepare('SELECT id FROM payment_transactions WHERE upper(payment_reference) = ?').get(payRef);
      if (dupRef) return sendJson(res, 409, { error: `Duplicate payment reference '${payRef}' already recorded.` });

      const txId = uuid();
      db.prepare(
        `INSERT INTO payment_transactions (id, financial_record_id, enrolment_id, campus_id, payment_reference, payment_date, amount_paid, payment_method, remarks, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(txId, rec.id, enrolmentId, rec.campus_id, payRef, payDate, amount, methodUsed, b.remarks?.trim() || null, user.id);

      const sumRow = db.prepare('SELECT COALESCE(SUM(amount_paid), 0) as total FROM payment_transactions WHERE financial_record_id = ?').get(rec.id);
      const newPaid = Number(sumRow.total || 0);
      const totalFees = Number(rec.total_programme_fees || 0);
      const payStatus = totalFees === 0 || newPaid >= totalFees ? 'Fully Paid' : newPaid > 0 ? 'Partially Paid' : 'Pending';
      const meets = totalFees === 0 || (newPaid / totalFees) * 100 >= Number(rec.min_payment_percentage || 100) ? 1 : 0;

      db.prepare("UPDATE financial_records SET total_amount_paid = ?, payment_status = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
        newPaid, payStatus, user.id, rec.id
      );
      db.prepare(
        `UPDATE financial_clearances
            SET meets_requirement = ?,
                status = CASE WHEN status = 'Approved' THEN 'Approved' ELSE ? END,
                updated_at = datetime('now')
          WHERE financial_record_id = ?`
      ).run(meets, payStatus, rec.id);

      recomputeEnrolmentWorkflow(enrolmentId);

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: rec.campus_id,
        action: 'PAYMENT_RECORDED',
        entityType: 'payment_transactions',
        entityId: txId,
        newValues: { payment_reference: payRef, amount_paid: amount, payment_method: methodUsed, new_total_paid: newPaid, outstanding_balance: totalFees - newPaid },
        ip,
      });

      return sendJson(res, 201, { ok: true, transaction_id: txId, total_amount_paid: newPaid, outstanding_balance: totalFees - newPaid, payment_status: payStatus, meets_requirement: Boolean(meets) });
    }

    const finDecisionMatch = pathname.match(/^\/api\/financial-clearances\/([^/]+)\/decision$/);
    if (finDecisionMatch && method === 'PATCH') {
      if (!hasRole(user, 'finance', 'admin')) {
        return sendJson(res, 403, { error: 'Only Finance officers may approve or reject financial clearance.' });
      }
      const enrolmentId = finDecisionMatch[1];
      const rec = db
        .prepare(
          `SELECT fr.*, c.min_payment_percentage, p.id as participant_id, p.user_id as participant_user_id,
                  p.full_name, p.email, p.phone, p.registration_number, pr.title as programme_title
             FROM financial_records fr
             JOIN campuses c ON c.id = fr.campus_id
             JOIN participant_enrolments pe ON pe.id = fr.enrolment_id
             JOIN participants p ON p.id = pe.participant_id
             JOIN programmes pr ON pr.id = pe.programme_id
            WHERE fr.enrolment_id = ?`
        )
        .get(enrolmentId);
      if (!rec) return sendJson(res, 404, { error: 'Financial record not found.' });
      if (!hasRole(user, 'admin') && rec.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Forbidden' });

      const b = await readBody(req);
      const nextStatus = b.status;
      const comments = String(b.comments || '').trim();
      if (!['Approved', 'Rejected'].includes(nextStatus)) {
        return sendJson(res, 400, { error: 'Decision must be Approved or Rejected.' });
      }

      const minPct = Number(rec.min_payment_percentage || 100);
      const paidPct = rec.total_programme_fees === 0 ? 100 : (rec.total_amount_paid / rec.total_programme_fees) * 100;
      const meets = paidPct >= minPct;

      if (nextStatus === 'Approved' && !meets) {
        return sendJson(res, 400, {
          error: `Financial clearance blocked: institutional policy requires at least ${minPct}% fee settlement (currently ${paidPct.toFixed(1)}%, outstanding balance KES ${rec.outstanding_balance.toLocaleString()}).`,
        });
      }
      if (nextStatus === 'Rejected' && !comments) {
        return sendJson(res, 400, { error: 'Comments are required when rejecting financial clearance.' });
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE financial_clearances
            SET finance_user_id = ?, status = ?, meets_requirement = ?, comments = ?, reviewed_at = ?, updated_at = datetime('now')
          WHERE enrolment_id = ?`
      ).run(user.id, nextStatus, meets ? 1 : 0, comments || null, now, enrolmentId);

      const workflow = recomputeEnrolmentWorkflow(enrolmentId);

      createNotification({
        userId: rec.participant_user_id,
        campusId: rec.campus_id,
        participantId: rec.participant_id,
        title: `Financial Clearance ${nextStatus}`,
        message:
          nextStatus === 'Approved'
            ? `Your financial clearance for ${rec.programme_title} has been approved by KSG Finance.`
            : `Your financial clearance for ${rec.programme_title} was rejected. Reason: ${comments}`,
        eventType: nextStatus === 'Approved' ? 'financial_approved' : 'financial_rejected',
        channel: 'email',
        portalLink: '/participant',
        recipientEmail: rec.email,
        recipientPhone: rec.phone,
      });

      if (workflow.workflow_status === 'Eligible for Certificate Generation') {
        notifyRoleUsersInCampus(rec.campus_id, 'ict', {
          title: 'Participant Eligible for Certificate Generation',
          message: `${rec.full_name} (${rec.registration_number}) has passed both Academic and Financial clearances for ${rec.programme_title}.`,
          eventType: 'eligible_for_generation',
          portalLink: '/certificates/generate',
          participantId: rec.participant_id,
        });
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: rec.campus_id,
        action: `FINANCIAL_CLEARANCE_${nextStatus.toUpperCase()}`,
        entityType: 'financial_clearances',
        entityId: enrolmentId,
        newValues: { status: nextStatus, comments, outstanding_balance: rec.outstanding_balance, workflow_status: workflow.workflow_status },
        ip,
      });

      return sendJson(res, 200, { ok: true, workflow });
    }

    // ========================================================================
    // ICT ELIGIBILITY, TEMPLATES & CERTIFICATE GENERATION
    // ========================================================================
    if (pathname === '/api/eligibility' && method === 'GET') {
      if (!hasRole(user, 'admin', 'ict', 'director')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const enrolIds = db
        .prepare(`SELECT id FROM participant_enrolments ${campusFilter ? 'WHERE campus_id = ?' : ''} ORDER BY created_at DESC`)
        .all(...(campusFilter ? [campusFilter] : []))
        .map((r) => r.id);

      const items = enrolIds.map(computeEligibilityForEnrolment).filter(Boolean);
      return sendJson(res, 200, { items });
    }

    if (pathname === '/api/templates' && method === 'GET') {
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const templates = db
        .prepare(`SELECT * FROM certificate_templates ${campusFilter ? 'WHERE campus_id = ?' : ''} ORDER BY is_default DESC, created_at DESC`)
        .all(...(campusFilter ? [campusFilter] : []));
      return sendJson(res, 200, { templates });
    }

    if (pathname === '/api/templates' && method === 'POST') {
      if (!hasRole(user, 'admin', 'ict')) return sendJson(res, 403, { error: 'Only ICT or Admin may manage templates.' });
      const b = await readBody(req);
      const campusId = hasRole(user, 'admin') && b.campus_id ? b.campus_id : user.campus_id;
      if (!b.name || !b.code) return sendJson(res, 400, { error: 'Template name and code are required.' });

      if (b.is_default) {
        db.prepare('UPDATE certificate_templates SET is_default = 0 WHERE campus_id = ?').run(campusId);
      }
      const id = uuid();
      db.prepare(
        `INSERT INTO certificate_templates (id, campus_id, code, name, certificate_type, header_title, subtitle, body_template, border_style, primary_color, accent_color, orientation, show_qr_code, is_default, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        id, campusId, b.code.trim().toUpperCase(), b.name.trim(),
        b.certificate_type || 'Certificate of Completion',
        b.header_title || 'KENYA SCHOOL OF GOVERNMENT',
        b.subtitle || 'Empowering the Public Service',
        b.body_template || 'This is to certify that {{participant_name}} has successfully completed {{programme_title}}.',
        b.border_style || 'classic-gold',
        b.primary_color || '#0B2545',
        b.accent_color || '#B8891E',
        b.orientation || 'landscape',
        b.show_qr_code === false ? 0 : 1,
        b.is_default ? 1 : 0,
        user.id
      );
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId, action: 'TEMPLATE_CREATED', entityType: 'certificate_templates', entityId: id, newValues: { name: b.name, code: b.code }, ip });
      return sendJson(res, 201, { ok: true, id });
    }

    const tplMatch = pathname.match(/^\/api\/templates\/([^/]+)$/);
    if (tplMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin', 'ict')) return sendJson(res, 403, { error: 'Forbidden' });
      const tplId = tplMatch[1];
      const existing = db.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(tplId);
      if (!existing) return sendJson(res, 404, { error: 'Template not found.' });
      const b = await readBody(req);
      if (b.is_default) {
        db.prepare('UPDATE certificate_templates SET is_default = 0 WHERE campus_id = ?').run(existing.campus_id);
      }
      db.prepare(
        `UPDATE certificate_templates
            SET name = ?, certificate_type = ?, header_title = ?, subtitle = ?, body_template = ?,
                border_style = ?, primary_color = ?, accent_color = ?, show_qr_code = ?, is_default = ?, is_active = ?,
                updated_at = datetime('now')
          WHERE id = ?`
      ).run(
        b.name ?? existing.name,
        b.certificate_type ?? existing.certificate_type,
        b.header_title ?? existing.header_title,
        b.subtitle ?? existing.subtitle,
        b.body_template ?? existing.body_template,
        b.border_style ?? existing.border_style,
        b.primary_color ?? existing.primary_color,
        b.accent_color ?? existing.accent_color,
        b.show_qr_code !== undefined ? (b.show_qr_code ? 1 : 0) : existing.show_qr_code,
        b.is_default !== undefined ? (b.is_default ? 1 : 0) : existing.is_default,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        tplId
      );
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId: existing.campus_id, action: 'TEMPLATE_UPDATED', entityType: 'certificate_templates', entityId: tplId, ip });
      return sendJson(res, 200, { ok: true });
    }

    // List Certificates
    if (pathname === '/api/certificates' && method === 'GET') {
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const status = urlObj.searchParams.get('status') || '';
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT cert.*, p.registration_number, p.email as participant_email, p.phone as participant_phone, p.organization,
               pr.code as programme_code, pr.department,
               c.name as campus_name, c.location as campus_location,
               tpl.name as template_name, tpl.primary_color, tpl.accent_color, tpl.border_style,
               u_gen.full_name as generated_by_name
          FROM certificates cert
          JOIN participants p ON p.id = cert.participant_id
          JOIN programmes pr ON pr.id = cert.programme_id
          JOIN campuses c ON c.id = cert.campus_id
          JOIN certificate_templates tpl ON tpl.id = cert.template_id
          LEFT JOIN users u_gen ON u_gen.id = cert.generated_by
         WHERE 1=1
      `;
      const params = [];

      if (hasRole(user, 'participant') && !hasRole(user, 'admin', 'director', 'ict', 'program_assistant', 'lk_certificate_head', 'senior_director_academic', 'director_general')) {
        const ownIds = getParticipantIdsForUser(user);
        if (ownIds.length === 0) return sendJson(res, 200, { certificates: [] });
        sql += ` AND cert.participant_id IN (${ownIds.map(() => '?').join(',')})`;
        params.push(...ownIds);
      } else if (campusFilter) {
        sql += ' AND cert.campus_id = ?';
        params.push(campusFilter);
      }

      if (status) {
        sql += ' AND cert.status = ?';
        params.push(status);
      }
      if (search) {
        sql += ' AND (lower(cert.recipient_name) LIKE ? OR lower(cert.serial_number) LIKE ? OR lower(p.registration_number) LIKE ? OR lower(cert.programme_title) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      sql += ' ORDER BY cert.created_at DESC';
      return sendJson(res, 200, { certificates: db.prepare(sql).all(...params) });
    }

    // Generate Certificates (Automatic single/bulk OR Manual individual)
    if (pathname === '/api/certificates/generate' && method === 'POST') {
      if (!hasRole(user, 'ict', 'admin')) {
        return sendJson(res, 403, { error: 'Only ICT officers may generate certificates.' });
      }
      const b = await readBody(req);
      const enrolmentIds = Array.isArray(b.enrolment_ids) ? b.enrolment_ids : b.enrolment_id ? [b.enrolment_id] : [];
      const mode = b.generation_mode === 'manual' ? 'manual' : 'automatic';
      const submitImmediately = Boolean(b.submit_to_director);
      const isReplacement = Boolean(b.is_replacement);
      const replacementReason = String(b.replacement_reason || '').trim();

      if (enrolmentIds.length === 0) {
        return sendJson(res, 400, { error: 'Select at least one eligible participant enrolment.' });
      }

      const results = [];
      for (const enrolId of enrolmentIds) {
        const elig = computeEligibilityForEnrolment(enrolId);
        if (!elig) {
          results.push({ enrolment_id: enrolId, ok: false, error: 'Enrolment not found' });
          continue;
        }
        if (!hasRole(user, 'admin') && elig.campus_id !== user.campus_id) {
          results.push({ enrolment_id: enrolId, ok: false, error: 'Campus isolation violation' });
          continue;
        }
        const allowedEvenWithExisting = isReplacement && replacementReason.length >= 5;
        const canProceed =
          elig.checks.registration_exists &&
          elig.checks.academic_approved &&
          elig.checks.financial_approved &&
          elig.checks.info_complete &&
          (elig.checks.no_duplicate_certificate || allowedEvenWithExisting);

        if (!canProceed) {
          results.push({ enrolment_id: enrolId, ok: false, error: elig.blocking_reasons.join('; ') });
          continue;
        }

        const tpl = b.template_id
          ? db.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(b.template_id)
          : db.prepare('SELECT * FROM certificate_templates WHERE campus_id = ? AND is_default = 1 LIMIT 1').get(elig.campus_id) ||
            db.prepare('SELECT * FROM certificate_templates WHERE campus_id = ? LIMIT 1').get(elig.campus_id);

        if (!tpl) {
          results.push({ enrolment_id: enrolId, ok: false, error: 'No active certificate template found for this campus.' });
          continue;
        }

        const certId = uuid();
        const serial = nextCertificateSerial(elig.campus_code, elig.programme_code);
        const verificationCode = 'VER-' + crypto.randomBytes(4).toString('hex').toUpperCase();
        const nextStatus = submitImmediately ? 'Awaiting Director Approval' : 'Certificate Draft';
        const now = new Date().toISOString();

        const recipientName = mode === 'manual' && b.recipient_name?.trim() ? b.recipient_name.trim() : elig.full_name;
        const programmeTitle = mode === 'manual' && b.programme_title?.trim() ? b.programme_title.trim() : elig.programme_title;
        const durationLabel =
          mode === 'manual' && b.training_duration?.trim()
            ? b.training_duration.trim()
            : `${elig.training_start_date} to ${elig.training_completion_date} (${elig.duration_label})`;
        const completionDate = mode === 'manual' && b.completion_date ? b.completion_date : elig.training_completion_date;
        const certificateType = mode === 'manual' && b.certificate_type?.trim() ? b.certificate_type.trim() : elig.certificate_type;

        db.prepare(
          `INSERT INTO certificates (
             id, enrolment_id, participant_id, programme_id, campus_id, template_id,
             serial_number, verification_code, generation_mode, is_replacement, replacement_reason,
             status, recipient_name, programme_title, training_duration, completion_date, certificate_type,
             generated_by, submitted_to_director_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          certId, enrolId, elig.participant_id, elig.programme_id, elig.campus_id, tpl.id,
          serial, verificationCode, mode, isReplacement ? 1 : 0, isReplacement ? replacementReason : null,
          nextStatus, recipientName, programmeTitle, durationLabel, completionDate, certificateType,
          user.id, submitImmediately ? now : null
        );

        recomputeEnrolmentWorkflow(enrolId);

        if (submitImmediately) {
          notifyRoleUsersInCampus(elig.campus_id, 'director', {
            title: 'Certificate Awaiting Director Approval',
            message: `ICT officer ${user.full_name} submitted certificate ${serial} for ${recipientName} (${programmeTitle}) for your review and digital signature.`,
            eventType: 'submitted_to_director',
            portalLink: '/director/approvals',
            participantId: elig.participant_id,
          });
        }

        writeAudit({
          actorUserId: user.id,
          actorName: user.full_name,
          actorRole: user.role,
          campusId: elig.campus_id,
          action: submitImmediately ? 'CERTIFICATE_GENERATED_AND_SUBMITTED' : 'CERTIFICATE_DRAFT_GENERATED',
          entityType: 'certificates',
          entityId: certId,
          newValues: { serial_number: serial, generation_mode: mode, status: nextStatus, is_replacement: isReplacement },
          ip,
        });

        results.push({ enrolment_id: enrolId, ok: true, certificate_id: certId, serial_number: serial, status: nextStatus });
      }

      return sendJson(res, 200, { ok: true, results });
    }

    // Submit Draft Certificate to Director
    const certSubmitMatch = pathname.match(/^\/api\/certificates\/([^/]+)\/submit$/);
    if (certSubmitMatch && method === 'POST') {
      if (!hasRole(user, 'ict', 'admin')) {
        return sendJson(res, 403, { error: 'Only ICT may submit certificates to the Director.' });
      }
      const certId = certSubmitMatch[1];
      const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
      if (!cert) return sendJson(res, 404, { error: 'Certificate not found.' });
      if (!hasRole(user, 'admin') && cert.campus_id !== user.campus_id) return sendJson(res, 403, { error: 'Forbidden' });
      if (!['Certificate Draft', 'Director Rejected', 'Lower Kabete Rejected', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(cert.status)) {
        return sendJson(res, 400, { error: `Certificate cannot be submitted from status '${cert.status}'.` });
      }

      const now = new Date().toISOString();
      db.prepare("UPDATE certificates SET status = 'Awaiting Director Approval', submitted_to_director_at = ?, rejection_comments = NULL, updated_at = datetime('now') WHERE id = ?").run(
        now, certId
      );
      recomputeEnrolmentWorkflow(cert.enrolment_id);

      notifyRoleUsersInCampus(cert.campus_id, 'director', {
        title: 'Certificate Submitted for Director Approval',
        message: `Certificate ${cert.serial_number} for ${cert.recipient_name} (${cert.programme_title}) has been submitted by ICT for approval.`,
        eventType: 'submitted_to_director',
        portalLink: '/director/approvals',
        participantId: cert.participant_id,
      });

      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId: cert.campus_id, action: 'CERTIFICATE_SUBMITTED_TO_DIRECTOR', entityType: 'certificates', entityId: certId, newValues: { serial_number: cert.serial_number }, ip });
      return sendJson(res, 200, { ok: true });
    }

    // Preview Certificate PDF (Draft / Director Preview with signature placement / Signed)
    const certPreviewMatch = pathname.match(/^\/api\/certificates\/([^/]+)\/preview-pdf$/);
    if (certPreviewMatch && method === 'GET') {
      const certId = certPreviewMatch[1];
      const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
      if (!cert) return sendJson(res, 404, { error: 'Certificate not found.' });

      const isSigned = ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && Boolean(cert.signed_at);
      const isHqUser = hasRole(user, 'admin', 'lk_certificate_head', 'senior_director_academic', 'director_general');
      if (hasRole(user, 'participant') && !isHqUser && !hasRole(user, 'director', 'ict')) {
        const ownIds = getParticipantIdsForUser(user);
        if (!ownIds.includes(cert.participant_id) || !isSigned) {
          return sendJson(res, 403, { error: 'Only Director General approved and dual-signed certificates may be viewed or downloaded by participants.' });
        }
      } else if (!isHqUser && cert.campus_id !== user.campus_id) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }

      // If already signed, ensure finalized PDF is materialized and stream immutable original!
      if (isSigned) {
        let signedCert = cert;
        let filePath = signedCert.pdf_storage_path ? getCertificateFilePath(signedCert.pdf_storage_path) : null;
        if (!filePath || !fs.existsSync(filePath)) {
          const materialized = await materializeSignedCertificatePdf(cert.id, PUBLIC_APP_URL);
          if (materialized?.pdf_storage_path) {
            signedCert = materialized;
            filePath = getCertificateFilePath(materialized.pdf_storage_path);
          }
        }
        if (filePath && fs.existsSync(filePath)) {
          const pdfBytes = fs.readFileSync(filePath);
          return sendBinary(res, 200, pdfBytes, 'application/pdf', {
            'Content-Disposition': `inline; filename="${signedCert.serial_number}.pdf"`,
          });
        }
      }

      const campus = db.prepare('SELECT * FROM campuses WHERE id = ?').get(cert.campus_id);
      const template = db.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(cert.template_id);

      // Fetch SDAA signature if already applied, or if SDAA is previewing placement
      let sdaaSigRecord = cert.sdaa_signature_id
        ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.sdaa_signature_id)
        : null;
      let dgSigRecord = cert.dg_signature_id
        ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.dg_signature_id)
        : null;
      let mode = 'draft';

      if (urlObj.searchParams.get('placement') === '1') {
        if (hasRole(user, 'director_general')) {
          dgSigRecord = db.prepare('SELECT * FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1').get(user.id);
          mode = 'dg_preview';
        } else if (hasRole(user, 'senior_director_academic')) {
          sdaaSigRecord = db.prepare('SELECT * FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1').get(user.id);
          mode = 'sdaa_preview';
        } else if (hasRole(user, 'director')) {
          mode = 'director_preview';
        }
      }

      const { pdfBytes } = await buildCertificatePdf({
        certificate: cert,
        campus,
        template,
        sdaaSignatureRecord: sdaaSigRecord,
        dgSignatureRecord: dgSigRecord,
        mode,
        publicAppUrl: PUBLIC_APP_URL,
      });

      return sendBinary(res, 200, pdfBytes, 'application/pdf', {
        'Content-Disposition': `inline; filename="${cert.serial_number}-preview.pdf"`,
      });
    }

    // Download Approved & Digitally Signed Certificate PDF (STRICT DOWNLOAD LOCK)
    const certDownloadMatch = pathname.match(/^\/api\/certificates\/([^/]+)\/download-pdf$/);
    if (certDownloadMatch && method === 'GET') {
      const certId = certDownloadMatch[1];
      let cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
      if (!cert) return sendJson(res, 404, { error: 'Certificate not found.' });

      const isSigned = ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && Boolean(cert.signed_at);
      if (!isSigned) {
        return sendJson(res, 403, {
          error: `Download blocked: Certificate status is '${cert.status}'. Only Director-approved and digitally signed certificates may be downloaded.`,
        });
      }

      const isHqDownloader = hasRole(user, 'admin', 'lk_certificate_head', 'senior_director_academic', 'director_general');
      if (hasRole(user, 'participant') && !isHqDownloader && !hasRole(user, 'director', 'ict')) {
        const ownIds = getParticipantIdsForUser(user);
        if (!ownIds.includes(cert.participant_id)) {
          return sendJson(res, 403, { error: 'Forbidden: Participants can only download their own certificates.' });
        }
      } else if (!isHqDownloader && cert.campus_id !== user.campus_id) {
        return sendJson(res, 403, { error: 'Campus isolation violation.' });
      }

      let filePath = cert.pdf_storage_path ? getCertificateFilePath(cert.pdf_storage_path) : null;
      if (!filePath || !fs.existsSync(filePath)) {
        const materialized = await materializeSignedCertificatePdf(cert.id, PUBLIC_APP_URL);
        if (materialized?.pdf_storage_path) {
          cert = materialized;
          filePath = getCertificateFilePath(cert.pdf_storage_path);
        }
      }
      if (!filePath || !fs.existsSync(filePath)) {
        return sendJson(res, 404, { error: 'Signed PDF artifact missing from secure storage.' });
      }
      const pdfBytes = fs.readFileSync(filePath);

      db.prepare("UPDATE certificates SET download_count = download_count + 1, last_downloaded_at = datetime('now') WHERE id = ?").run(certId);
      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: cert.campus_id,
        action: 'CERTIFICATE_DOWNLOADED',
        entityType: 'certificates',
        entityId: certId,
        newValues: { serial_number: cert.serial_number, download_count: cert.download_count + 1 },
        ip,
      });

      return sendBinary(res, 200, pdfBytes, 'application/pdf', {
        'Content-Disposition': `attachment; filename="${cert.serial_number}.pdf"`,
      });
    }

    // ========================================================================
    // DIRECTOR PORTAL: DIGITAL SIGNATURE MANAGEMENT & APPROVAL WORKFLOW
    // ========================================================================
    if (pathname === '/api/director/signature' && method === 'GET') {
      if (!hasRole(user, 'director', 'admin')) {
        return sendJson(res, 403, { error: 'Digital signature configuration is strictly restricted to the Campus Director.' });
      }
      const sig = db
        .prepare('SELECT id, director_user_id, campus_id, signatory_name, signatory_designation, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active, uploaded_at FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1')
        .get(user.id);
      const identity = await getInstitutionalSigningIdentity();
      return sendJson(res, 200, {
        signature: sig || null,
        x509_identity: {
          subject: identity.subject,
          fingerprint: identity.fingerprint,
          algorithm: identity.algorithm,
          valid_from: identity.validFrom,
          valid_to: identity.validTo,
          is_demo_certificate: identity.isDemoCertificate,
        },
      });
    }

    if (pathname === '/api/director/signature' && method === 'POST') {
      if (!hasRole(user, 'director')) {
        return sendJson(res, 403, { error: 'Only the authorized Campus Director may upload or authorize their digital signature.' });
      }
      const b = await readBody(req);
      if (!b.image_data_url || !b.signatory_name?.trim() || !b.signatory_designation?.trim()) {
        return sendJson(res, 400, { error: 'Signatory name, official designation, and signature image file are required.' });
      }

      const saved = saveDirectorSignatureFile(user.id, b.image_data_url);
      const identity = await getInstitutionalSigningIdentity();
      const id = uuid();

      db.prepare('UPDATE digital_signatures SET is_active = 0 WHERE director_user_id = ?').run(user.id);
      db.prepare(
        `INSERT INTO digital_signatures (id, director_user_id, campus_id, signatory_name, signatory_designation, storage_path, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        id, user.id, user.campus_id, b.signatory_name.trim(), b.signatory_designation.trim(),
        saved.storagePath, saved.mimeType, saved.sha256, identity.subject, identity.fingerprint
      );

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'director',
        campusId: user.campus_id,
        action: 'DIRECTOR_SIGNATURE_UPLOADED',
        entityType: 'digital_signatures',
        entityId: id,
        newValues: { signatory_name: b.signatory_name.trim(), signatory_designation: b.signatory_designation.trim(), sha256_checksum: saved.sha256 },
        ip,
      });

      return sendJson(res, 201, { ok: true, id, sha256_checksum: saved.sha256 });
    }

    // Authenticated-Director-ONLY private preview of their own stored signature
    if (pathname === '/api/director/signature/preview' && method === 'GET') {
      if (!hasRole(user, 'director')) {
        return sendJson(res, 403, { error: 'Forbidden: Director signature assets are never publicly accessible.' });
      }
      const sig = db.prepare('SELECT storage_path, file_mime_type FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1').get(user.id);
      if (!sig) return sendJson(res, 404, { error: 'No signature uploaded.' });
      const filePath = getSignatureFilePath(sig.storage_path);
      if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Signature file missing.' });
      return sendBinary(res, 200, fs.readFileSync(filePath), sig.file_mime_type || 'image/png');
    }

    if (pathname === '/api/director/approvals' && method === 'GET') {
      if (!hasRole(user, 'director', 'admin', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general')) return sendJson(res, 403, { error: 'Forbidden' });
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const stageFilter = urlObj.searchParams.get('stage') || '';
      const args = [];
      let where = 'WHERE 1=1';
      if (campusFilter) {
        where += ' AND da.campus_id = ?';
        args.push(campusFilter);
      }
      if (stageFilter) {
        where += ' AND da.approval_stage = ?';
        args.push(stageFilter);
      }
      const approvals = db
        .prepare(
          `SELECT da.*, cert.serial_number, cert.recipient_name, cert.programme_title, cert.status as certificate_status,
                  camp.name as campus_name, u.full_name as director_name
             FROM director_approvals da
             JOIN certificates cert ON cert.id = da.certificate_id
             JOIN campuses camp ON camp.id = da.campus_id
             JOIN users u ON u.id = da.director_user_id
            ${where}
            ORDER BY da.acted_at DESC`
        )
        .all(...args);
      return sendJson(res, 200, { approvals });
    }

    // Campus Director Single or Bulk Approve -> Forward to Lower Kabete HQ Head of Certificate Production
    if (pathname === '/api/director/decide' && method === 'POST') {
      if (!hasRole(user, 'director')) {
        recordPrivilegeViolation(db, { user, ip, method, pathname, detail: 'Unauthorized attempt to invoke Campus Director approval' });
        return sendJson(res, 403, { error: 'Forbidden: Only the Campus Director may approve or reject campus certificate submissions.' });
      }
      const b = await readBody(req);
      const certIds = Array.isArray(b.certificate_ids) ? b.certificate_ids : b.certificate_id ? [b.certificate_id] : [];
      const action = b.action === 'reject' ? 'reject' : 'approve';
      const comments = String(b.comments || '').trim();

      if (certIds.length === 0) return sendJson(res, 400, { error: 'Select at least one certificate.' });
      if (action === 'reject' && !comments) {
        return sendJson(res, 400, { error: 'Rejection comments are mandatory when rejecting a certificate.' });
      }

      const results = [];
      for (const certId of certIds) {
        const cert = db
          .prepare(
            `SELECT cert.*, camp.name as campus_name, p.email as participant_email, p.phone as participant_phone, p.user_id as participant_user_id
               FROM certificates cert
               JOIN campuses camp ON camp.id = cert.campus_id
               JOIN participants p ON p.id = cert.participant_id
              WHERE cert.id = ?`
          )
          .get(certId);

        if (!cert) {
          results.push({ id: certId, ok: false, error: 'Certificate not found' });
          continue;
        }
        if (cert.campus_id !== user.campus_id) {
          results.push({ id: certId, ok: false, error: 'Campus isolation violation' });
          continue;
        }
        if (cert.status !== 'Awaiting Director Approval') {
          results.push({ id: certId, ok: false, error: `Certificate is not awaiting Campus Director approval (current status: ${cert.status})` });
          continue;
        }

        const now = new Date().toISOString();
        if (action === 'reject') {
          db.prepare(
            `UPDATE certificates
                SET status = 'Director Rejected', director_user_id = ?, rejection_comments = ?, updated_at = datetime('now')
              WHERE id = ?`
          ).run(user.id, comments, certId);

          db.prepare(
            `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
             VALUES (?, ?, ?, ?, 'campus_director', 'rejected', ?, 0, ?)`
          ).run(uuid(), certId, cert.campus_id, user.id, comments, now);

          recomputeEnrolmentWorkflow(cert.enrolment_id);

          notifyRoleUsersInCampus(cert.campus_id, 'ict', {
            title: 'Certificate Rejected by Campus Director',
            message: `Campus Director rejected certificate ${cert.serial_number} for ${cert.recipient_name}. Reason: ${comments}`,
            eventType: 'director_rejected',
            portalLink: '/certificates/history',
            participantId: cert.participant_id,
          });

          writeAudit({
            actorUserId: user.id,
            actorName: user.full_name,
            actorRole: 'director',
            campusId: cert.campus_id,
            action: 'CAMPUS_DIRECTOR_REJECTED_CERTIFICATE',
            entityType: 'certificates',
            entityId: certId,
            newValues: { serial_number: cert.serial_number, comments },
            ip,
          });

          results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Director Rejected' });
          continue;
        }

        // CAMPUS DIRECTOR APPROVES -> AUTOMATICALLY FORWARD TO LOWER KABETE HQ (HEAD OF CERTIFICATE PRODUCTION)
        db.prepare(
          `UPDATE certificates
              SET status = 'Awaiting Lower Kabete Verification',
                  director_user_id = ?,
                  campus_director_name = ?,
                  campus_director_approved_at = ?,
                  rejection_comments = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`
        ).run(user.id, user.full_name, now, certId);

        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
           VALUES (?, ?, ?, ?, 'campus_director', 'approved', ?, 0, ?)`
        ).run(uuid(), certId, cert.campus_id, user.id, comments || 'Approved at campus level and forwarded to Lower Kabete HQ.', now);

        recomputeEnrolmentWorkflow(cert.enrolment_id);

        notifyGlobalRole('lk_certificate_head', {
          campusId: cert.campus_id,
          participantId: cert.participant_id,
          title: `Campus-Approved Certificate Received from ${cert.campus_name}`,
          message: `${cert.campus_name} Director (${user.full_name}) approved certificate ${cert.serial_number} for ${cert.recipient_name}. Ready for Lower Kabete Head verification.`,
          eventType: 'awaiting_lower_kabete',
          portalLink: '/lower-kabete/certificate-head',
        });

        writeAudit({
          actorUserId: user.id,
          actorName: user.full_name,
          actorRole: 'director',
          campusId: cert.campus_id,
          action: 'CAMPUS_DIRECTOR_APPROVED_FORWARDED_TO_LOWER_KABETE',
          entityType: 'certificates',
          entityId: certId,
          newValues: { serial_number: cert.serial_number, next_status: 'Awaiting Lower Kabete Verification' },
          ip,
        });

        results.push({
          id: certId,
          serial_number: cert.serial_number,
          ok: true,
          status: 'Awaiting Lower Kabete Verification',
        });
      }

      return sendJson(res, 200, { ok: true, results });
    }

    // ========================================================================
    // LOWER KABETE NATIONAL HEADQUARTERS — 3-STAGE FINAL APPROVAL & DUAL SIGNING
    //   Stage 1: Head of Certificate Production (lk_certificate_head)
    //   Stage 2: Senior Director, Academic Affairs (senior_director_academic) -> SDAA Signature
    //   Stage 3: Director General (director_general) -> Final Approval + DG Signature + Release
    // ========================================================================
    if (pathname === '/api/lower-kabete/overview' && method === 'GET') {
      if (!hasRole(user, 'admin', 'lk_certificate_head', 'senior_director_academic', 'director_general')) {
        return sendJson(res, 403, { error: 'Lower Kabete HQ Portal access is restricted to Lower Kabete HQ officers and Administrators.' });
      }
      const campusId = urlObj.searchParams.get('campus_id');
      const statusFilter = urlObj.searchParams.get('status') || '';
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT cert.*, p.registration_number, p.email as participant_email, p.phone as participant_phone, p.organization,
               pr.code as programme_code, pr.department,
               c.name as campus_name, c.code as campus_code, c.location as campus_location,
               tpl.name as template_name, tpl.primary_color, tpl.accent_color, tpl.border_style
          FROM certificates cert
          JOIN participants p ON p.id = cert.participant_id
          JOIN programmes pr ON pr.id = cert.programme_id
          JOIN campuses c ON c.id = cert.campus_id
          JOIN certificate_templates tpl ON tpl.id = cert.template_id
         WHERE 1=1
      `;
      const args = [];
      if (campusId && campusId !== 'all') {
        sql += ' AND cert.campus_id = ?';
        args.push(campusId);
      }
      if (statusFilter) {
        sql += ' AND cert.status = ?';
        args.push(statusFilter);
      }
      if (search) {
        sql += ' AND (lower(cert.recipient_name) LIKE ? OR lower(cert.serial_number) LIKE ? OR lower(p.registration_number) LIKE ? OR lower(c.name) LIKE ? OR lower(cert.programme_title) LIKE ?)';
        const like = `%${search}%`;
        args.push(like, like, like, like, like);
      }
      sql += ' ORDER BY cert.updated_at DESC';
      const certificates = db.prepare(sql).all(...args);

      const counts = {
        awaiting_lk_head: db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status = 'Awaiting Lower Kabete Verification'").get().c,
        awaiting_sdaa: db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status = 'Awaiting Senior Director Academic Affairs'").get().c,
        awaiting_dg: db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status = 'Awaiting Director General Approval'").get().c,
        dual_signed_released: db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status IN ('Approved and Digitally Signed','Certificate Available for Download')").get().c,
        hq_rejected: db.prepare("SELECT COUNT(*) as c FROM certificates WHERE status IN ('Lower Kabete Rejected','Senior Director Academic Rejected','Director General Rejected')").get().c,
      };

      const campusBreakdown = db
        .prepare(
          `SELECT c.id, c.code, c.name,
                  SUM(CASE WHEN cert.status = 'Awaiting Lower Kabete Verification' THEN 1 ELSE 0 END) as awaiting_lk_head,
                  SUM(CASE WHEN cert.status = 'Awaiting Senior Director Academic Affairs' THEN 1 ELSE 0 END) as awaiting_sdaa,
                  SUM(CASE WHEN cert.status = 'Awaiting Director General Approval' THEN 1 ELSE 0 END) as awaiting_dg,
                  SUM(CASE WHEN cert.status IN ('Approved and Digitally Signed','Certificate Available for Download') THEN 1 ELSE 0 END) as signed_total
             FROM campuses c
             LEFT JOIN certificates cert ON cert.campus_id = c.id
            GROUP BY c.id
            ORDER BY c.is_active DESC, c.name ASC`
        )
        .all();

      return sendJson(res, 200, { counts, campus_breakdown: campusBreakdown, certificates });
    }

    // Lower Kabete HQ Private Signature Vault (SDAA & Director General ONLY)
    if (pathname === '/api/lower-kabete/signature' && method === 'GET') {
      if (!hasRole(user, 'senior_director_academic', 'director_general', 'admin')) {
        return sendJson(res, 403, { error: 'Restricted to Senior Director Academic Affairs and Director General.' });
      }
      const sig = db
        .prepare('SELECT id, director_user_id, campus_id, signatory_name, signatory_designation, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active, uploaded_at FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1')
        .get(user.id);
      const identity = await getInstitutionalSigningIdentity();
      return sendJson(res, 200, {
        signature: sig || null,
        x509_identity: {
          subject: identity.subject,
          fingerprint: identity.fingerprint,
          algorithm: identity.algorithm,
          valid_from: identity.validFrom,
          valid_to: identity.validTo,
          is_demo_certificate: identity.isDemoCertificate,
        },
      });
    }

    if (pathname === '/api/lower-kabete/signature' && method === 'POST') {
      if (!hasRole(user, 'senior_director_academic', 'director_general')) {
        return sendJson(res, 403, { error: 'Only the Senior Director Academic Affairs or Director General may upload their HQ signature.' });
      }
      const b = await readBody(req);
      if (!b.image_data_url || !b.signatory_name?.trim() || !b.signatory_designation?.trim()) {
        return sendJson(res, 400, { error: 'Signatory name, official designation, and signature image file are required.' });
      }
      const saved = saveDirectorSignatureFile(user.id, b.image_data_url);
      const identity = await getInstitutionalSigningIdentity();
      const id = uuid();
      db.prepare('UPDATE digital_signatures SET is_active = 0 WHERE director_user_id = ?').run(user.id);
      db.prepare(
        `INSERT INTO digital_signatures (id, director_user_id, campus_id, signatory_name, signatory_designation, storage_path, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        id, user.id, user.campus_id, b.signatory_name.trim(), b.signatory_designation.trim(),
        saved.storagePath, saved.mimeType, saved.sha256, identity.subject, identity.fingerprint
      );
      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: user.campus_id,
        action: user.role === 'director_general' ? 'DIRECTOR_GENERAL_SIGNATURE_UPLOADED' : 'SDAA_SIGNATURE_UPLOADED',
        entityType: 'digital_signatures',
        entityId: id,
        newValues: { signatory_name: b.signatory_name.trim(), signatory_designation: b.signatory_designation.trim(), sha256_checksum: saved.sha256 },
        ip,
      });
      return sendJson(res, 201, { ok: true, id, sha256_checksum: saved.sha256 });
    }

    if (pathname === '/api/lower-kabete/signature/preview' && method === 'GET') {
      if (!hasRole(user, 'senior_director_academic', 'director_general')) {
        return sendJson(res, 403, { error: 'Forbidden: HQ signature images are strictly private.' });
      }
      const target = urlObj.searchParams.get('of') || 'self';
      let sig = null;
      if (target === 'sdaa' && hasRole(user, 'director_general')) {
        // Director General may inspect SDAA's signature strictly inside the final dual-signature preview
        sig = db
          .prepare(
            `SELECT ds.storage_path, ds.file_mime_type
               FROM digital_signatures ds
               JOIN user_roles ur ON ur.user_id = ds.director_user_id AND ur.is_active = 1
               JOIN roles r ON r.id = ur.role_id
              WHERE r.code = 'senior_director_academic' AND ds.is_active = 1
              ORDER BY ds.uploaded_at DESC LIMIT 1`
          )
          .get();
      } else {
        sig = db
          .prepare('SELECT storage_path, file_mime_type FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1')
          .get(user.id);
      }
      if (!sig) return sendJson(res, 404, { error: 'No signature uploaded.' });
      const filePath = getSignatureFilePath(sig.storage_path);
      if (!fs.existsSync(filePath)) return sendJson(res, 404, { error: 'Signature file missing.' });
      return sendBinary(res, 200, fs.readFileSync(filePath), sig.file_mime_type || 'image/png');
    }

    // STAGE 1 (Lower Kabete): Head of Certificate Production verifies Campus Director submissions -> forwards to SDAA
    if (pathname === '/api/lower-kabete/head/decide' && method === 'POST') {
      if (!hasRole(user, 'lk_certificate_head')) {
        return sendJson(res, 403, { error: 'Forbidden: Only the Lower Kabete Head of Certificate Production may verify and forward campus submissions.' });
      }
      const b = await readBody(req);
      const certIds = Array.isArray(b.certificate_ids) ? b.certificate_ids : b.certificate_id ? [b.certificate_id] : [];
      const action = b.action === 'reject' ? 'reject' : 'approve';
      const comments = String(b.comments || '').trim();

      if (certIds.length === 0) return sendJson(res, 400, { error: 'Select at least one certificate.' });
      if (action === 'reject' && !comments) return sendJson(res, 400, { error: 'Return comments are required when rejecting.' });

      const results = [];
      for (const certId of certIds) {
        const cert = db.prepare('SELECT cert.*, c.name as campus_name FROM certificates cert JOIN campuses c ON c.id = cert.campus_id WHERE cert.id = ?').get(certId);
        if (!cert) {
          results.push({ id: certId, ok: false, error: 'Certificate not found' });
          continue;
        }
        if (!['Awaiting Lower Kabete Verification', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(cert.status)) {
          results.push({ id: certId, ok: false, error: `Certificate is not in Lower Kabete Head queue (status: ${cert.status})` });
          continue;
        }
        const now = new Date().toISOString();
        if (action === 'reject') {
          db.prepare(
            `UPDATE certificates
                SET status = 'Lower Kabete Rejected', lk_head_user_id = ?, lk_head_name = ?, lk_head_comments = ?, rejection_comments = ?, updated_at = datetime('now')
              WHERE id = ?`
          ).run(user.id, user.full_name, comments, comments, certId);
          db.prepare(
            `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
             VALUES (?, ?, ?, ?, 'lk_certificate_head', 'rejected', ?, 0, ?)`
          ).run(uuid(), certId, cert.campus_id, user.id, comments, now);
          recomputeEnrolmentWorkflow(cert.enrolment_id);
          notifyRoleUsersInCampus(cert.campus_id, 'ict', {
            title: 'Certificate Returned by Lower Kabete HQ',
            message: `Lower Kabete Certificate Head returned ${cert.serial_number} (${cert.recipient_name}). Reason: ${comments}`,
            eventType: 'lk_head_rejected',
            portalLink: '/certificates/history',
            participantId: cert.participant_id,
          });
          writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'lk_certificate_head', campusId: cert.campus_id, action: 'LK_HEAD_REJECTED_CERTIFICATE', entityType: 'certificates', entityId: certId, newValues: { serial_number: cert.serial_number, comments }, ip });
          results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Lower Kabete Rejected' });
          continue;
        }

        db.prepare(
          `UPDATE certificates
              SET status = 'Awaiting Senior Director Academic Affairs',
                  lk_head_user_id = ?,
                  lk_head_name = ?,
                  lk_head_verified_at = ?,
                  lk_head_comments = ?,
                  rejection_comments = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`
        ).run(user.id, user.full_name, now, comments || 'Checked and verified for Senior Director Academic Affairs approval.', certId);

        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
           VALUES (?, ?, ?, ?, 'lk_certificate_head', 'approved', ?, 0, ?)`
        ).run(uuid(), certId, cert.campus_id, user.id, comments || 'Verified campus submission and forwarded to SDAA.', now);

        recomputeEnrolmentWorkflow(cert.enrolment_id);

        notifyGlobalRole('senior_director_academic', {
          campusId: cert.campus_id,
          participantId: cert.participant_id,
          title: `Certificate Forwarded for Academic Affairs Approval (${cert.campus_name})`,
          message: `Lower Kabete Certificate Head verified ${cert.serial_number} for ${cert.recipient_name} (${cert.campus_name}). Ready for SDAA approval & signature.`,
          eventType: 'awaiting_sdaa',
          portalLink: '/lower-kabete/senior-director-academic',
        });

        writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'lk_certificate_head', campusId: cert.campus_id, action: 'LK_HEAD_VERIFIED_FORWARDED_TO_SDAA', entityType: 'certificates', entityId: certId, newValues: { serial_number: cert.serial_number, origin_campus: cert.campus_name }, ip });
        results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Awaiting Senior Director Academic Affairs' });
      }
      return sendJson(res, 200, { ok: true, results });
    }

    // STAGE 2 (Lower Kabete): Senior Director, Academic Affairs approves & applies SDAA signature -> forwards to Director General
    if (pathname === '/api/lower-kabete/sdaa/decide' && method === 'POST') {
      if (!hasRole(user, 'senior_director_academic')) {
        recordPrivilegeViolation(db, { user, ip, method, pathname, detail: 'Unauthorized attempt to invoke SDAA signature' });
        return sendJson(res, 403, { error: 'Forbidden: Only the Senior Director, Academic Affairs may apply the Academic Affairs approval and signature.' });
      }
      const b = await readBody(req);
      const certIds = Array.isArray(b.certificate_ids) ? b.certificate_ids : b.certificate_id ? [b.certificate_id] : [];
      const action = b.action === 'reject' ? 'reject' : 'approve';
      const comments = String(b.comments || '').trim();

      if (certIds.length === 0) return sendJson(res, 400, { error: 'Select at least one certificate.' });
      if (action === 'reject' && !comments) return sendJson(res, 400, { error: 'Rejection comments are mandatory.' });

      const sdaaSig = db
        .prepare('SELECT * FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1')
        .get(user.id);
      if (action === 'approve' && !sdaaSig) {
        return sendJson(res, 400, { error: 'Please upload your authorized Senior Director Academic Affairs signature before approving.' });
      }

      const results = [];
      for (const certId of certIds) {
        const cert = db.prepare('SELECT cert.*, c.name as campus_name FROM certificates cert JOIN campuses c ON c.id = cert.campus_id WHERE cert.id = ?').get(certId);
        if (!cert) {
          results.push({ id: certId, ok: false, error: 'Certificate not found' });
          continue;
        }
        if (cert.status !== 'Awaiting Senior Director Academic Affairs') {
          results.push({ id: certId, ok: false, error: `Certificate is not awaiting SDAA approval (status: ${cert.status})` });
          continue;
        }
        const now = new Date().toISOString();
        if (action === 'reject') {
          db.prepare(
            `UPDATE certificates
                SET status = 'Senior Director Academic Rejected', sdaa_user_id = ?, sdaa_comments = ?, rejection_comments = ?, updated_at = datetime('now')
              WHERE id = ?`
          ).run(user.id, comments, comments, certId);
          db.prepare(
            `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
             VALUES (?, ?, ?, ?, 'senior_director_academic', 'rejected', ?, 0, ?)`
          ).run(uuid(), certId, cert.campus_id, user.id, comments, now);
          recomputeEnrolmentWorkflow(cert.enrolment_id);
          notifyGlobalRole('lk_certificate_head', {
            campusId: cert.campus_id,
            participantId: cert.participant_id,
            title: 'Certificate Rejected by Senior Director, Academic Affairs',
            message: `SDAA rejected ${cert.serial_number} (${cert.recipient_name}). Reason: ${comments}`,
            eventType: 'sdaa_rejected',
            portalLink: '/lower-kabete/certificate-head',
          });
          writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'senior_director_academic', campusId: cert.campus_id, action: 'SDAA_REJECTED_CERTIFICATE', entityType: 'certificates', entityId: certId, newValues: { serial_number: cert.serial_number, comments }, ip });
          results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Senior Director Academic Rejected' });
          continue;
        }

        // SDAA APPROVES + ATTACHES SDAA SIGNATURE -> FORWARD TO DIRECTOR GENERAL
        db.prepare(
          `UPDATE certificates
              SET status = 'Awaiting Director General Approval',
                  sdaa_user_id = ?,
                  sdaa_name = ?,
                  sdaa_designation = ?,
                  sdaa_signature_id = ?,
                  sdaa_approved_at = ?,
                  sdaa_comments = ?,
                  rejection_comments = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`
        ).run(
          user.id,
          sdaaSig.signatory_name,
          sdaaSig.signatory_designation,
          sdaaSig.id,
          now,
          comments || 'Approved and SDAA signature applied. Forwarded to Director General.',
          certId
        );

        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, digital_signature_id, signature_applied, acted_at)
           VALUES (?, ?, ?, ?, 'senior_director_academic', 'approved', ?, ?, 1, ?)`
        ).run(uuid(), certId, cert.campus_id, user.id, comments || 'Approved & SDAA signature applied.', sdaaSig.id, now);

        recomputeEnrolmentWorkflow(cert.enrolment_id);

        notifyGlobalRole('director_general', {
          campusId: cert.campus_id,
          participantId: cert.participant_id,
          title: `Certificate Ready for Director General Final Approval (${cert.campus_name})`,
          message: `Senior Director Academic Affairs (${sdaaSig.signatory_name}) approved and signed ${cert.serial_number} for ${cert.recipient_name}. Awaiting Director General final approval.`,
          eventType: 'awaiting_dg',
          portalLink: '/lower-kabete/director-general',
        });

        writeAudit({
          actorUserId: user.id,
          actorName: sdaaSig.signatory_name,
          actorRole: 'senior_director_academic',
          campusId: cert.campus_id,
          action: 'SDAA_APPROVED_AND_SIGNED_FORWARDED_TO_DG',
          entityType: 'certificates',
          entityId: certId,
          newValues: { serial_number: cert.serial_number, sdaa_signature_id: sdaaSig.id, next_status: 'Awaiting Director General Approval' },
          ip,
        });

        results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Awaiting Director General Approval' });
      }
      return sendJson(res, 200, { ok: true, results });
    }

    // STAGE 3 (Lower Kabete): Director General Final Approval -> Dual-Signed PDF (SDAA + DG) -> Release to Participant Portal!
    if (pathname === '/api/lower-kabete/dg/decide' && method === 'POST') {
      if (!hasRole(user, 'director_general')) {
        recordPrivilegeViolation(db, { user, ip, method, pathname, detail: 'Unauthorized attempt to invoke Director General final signing' });
        return sendJson(res, 403, { error: 'Forbidden: Exclusive Director General authority is required for final certificate approval and release.' });
      }
      const b = await readBody(req);
      const certIds = Array.isArray(b.certificate_ids) ? b.certificate_ids : b.certificate_id ? [b.certificate_id] : [];
      const action = b.action === 'reject' ? 'reject' : 'approve';
      const comments = String(b.comments || '').trim();

      if (certIds.length === 0) return sendJson(res, 400, { error: 'Select at least one certificate.' });
      if (action === 'reject' && !comments) return sendJson(res, 400, { error: 'Rejection comments are mandatory.' });

      const dgSig = db
        .prepare('SELECT * FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 ORDER BY uploaded_at DESC LIMIT 1')
        .get(user.id);
      if (action === 'approve' && !dgSig) {
        return sendJson(res, 400, { error: 'Please upload your authorized Director General signature before giving final approval.' });
      }

      const results = [];
      for (const certId of certIds) {
        const cert = db
          .prepare(
            `SELECT cert.*, c.name as campus_name, p.email as participant_email, p.phone as participant_phone, p.user_id as participant_user_id
               FROM certificates cert
               JOIN campuses c ON c.id = cert.campus_id
               JOIN participants p ON p.id = cert.participant_id
              WHERE cert.id = ?`
          )
          .get(certId);

        if (!cert) {
          results.push({ id: certId, ok: false, error: 'Certificate not found' });
          continue;
        }
        if (cert.status !== 'Awaiting Director General Approval') {
          results.push({ id: certId, ok: false, error: `Certificate is not awaiting Director General approval (status: ${cert.status})` });
          continue;
        }

        const now = new Date().toISOString();
        if (action === 'reject') {
          db.prepare(
            `UPDATE certificates
                SET status = 'Director General Rejected', dg_user_id = ?, dg_comments = ?, rejection_comments = ?, updated_at = datetime('now')
              WHERE id = ?`
          ).run(user.id, comments, comments, certId);
          db.prepare(
            `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, signature_applied, acted_at)
             VALUES (?, ?, ?, ?, 'director_general', 'rejected', ?, 0, ?)`
          ).run(uuid(), certId, cert.campus_id, user.id, comments, now);
          recomputeEnrolmentWorkflow(cert.enrolment_id);
          notifyGlobalRole('senior_director_academic', {
            campusId: cert.campus_id,
            participantId: cert.participant_id,
            title: 'Certificate Rejected by Director General',
            message: `Director General rejected ${cert.serial_number} (${cert.recipient_name}). Reason: ${comments}`,
            eventType: 'dg_rejected',
            portalLink: '/lower-kabete/senior-director-academic',
          });
          notifyGlobalRole('lk_certificate_head', {
            campusId: cert.campus_id,
            participantId: cert.participant_id,
            title: 'Certificate Rejected by Director General',
            message: `Director General rejected ${cert.serial_number} (${cert.recipient_name}). Reason: ${comments}`,
            eventType: 'dg_rejected',
            portalLink: '/lower-kabete/certificate-head',
          });
          writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'director_general', campusId: cert.campus_id, action: 'DIRECTOR_GENERAL_REJECTED_CERTIFICATE', entityType: 'certificates', entityId: certId, newValues: { serial_number: cert.serial_number, comments }, ip });
          results.push({ id: certId, serial_number: cert.serial_number, ok: true, status: 'Director General Rejected' });
          continue;
        }

        // Enforce mandatory Senior Director, Academic Affairs signature before final DG release!
        const sdaaSig = cert.sdaa_signature_id
          ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.sdaa_signature_id)
          : null;
        if (!sdaaSig || !cert.sdaa_approved_at) {
          results.push({ id: certId, ok: false, error: 'Cannot finalize: Senior Director, Academic Affairs approval & signature must be applied first.' });
          continue;
        }

        // GENERATE FINAL NON-EDITABLE DUAL-SIGNED PDF (SDAA + DIRECTOR GENERAL) + PKCS#7 CRYPTOGRAPHIC SIGNATURE
        const campus = db.prepare('SELECT * FROM campuses WHERE id = ?').get(cert.campus_id);
        const template = db.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(cert.template_id);
        const finalCertMeta = {
          ...cert,
          sdaa_name: cert.sdaa_name || sdaaSig.signatory_name,
          sdaa_designation: cert.sdaa_designation || sdaaSig.signatory_designation,
          dg_name: dgSig.signatory_name,
          dg_designation: dgSig.signatory_designation,
          dg_approved_at: now,
          director_name: dgSig.signatory_name,
          director_designation: dgSig.signatory_designation,
          approved_at: now,
        };

        const signedArtifact = await buildCertificatePdf({
          certificate: finalCertMeta,
          campus,
          template,
          sdaaSignatureRecord: sdaaSig,
          dgSignatureRecord: dgSig,
          mode: 'signed',
          publicAppUrl: PUBLIC_APP_URL,
        });

        db.prepare(
          `UPDATE certificates
              SET status = 'Certificate Available for Download',
                  dg_user_id = ?,
                  dg_name = ?,
                  dg_designation = ?,
                  dg_signature_id = ?,
                  dg_approved_at = ?,
                  dg_comments = ?,
                  director_name = ?,
                  director_designation = ?,
                  digital_signature_id = ?,
                  rejection_comments = NULL,
                  approved_at = ?,
                  signed_at = ?,
                  delivered_at = ?,
                  pdf_storage_path = ?,
                  pdf_sha256_hash = ?,
                  cryptographic_signature = ?,
                  signing_cert_fingerprint = ?,
                  signing_algorithm = ?,
                  signing_cert_subject = ?,
                  updated_at = datetime('now')
            WHERE id = ?`
        ).run(
          user.id,
          dgSig.signatory_name,
          dgSig.signatory_designation,
          dgSig.id,
          now,
          comments || 'Final approval granted by Director General. Dual-signed certificate released to Participant Portal.',
          dgSig.signatory_name,
          dgSig.signatory_designation,
          dgSig.id,
          now,
          now,
          now,
          signedArtifact.pdfStoragePath,
          signedArtifact.pdfSha256,
          signedArtifact.cryptographicSignature,
          signedArtifact.identity.fingerprint,
          signedArtifact.identity.algorithm,
          signedArtifact.identity.subject,
          certId
        );

        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, approval_stage, action, comments, digital_signature_id, signature_applied, pdf_sha256_hash, cryptographic_signature, acted_at)
           VALUES (?, ?, ?, ?, 'director_general', 'approved', ?, ?, 1, ?, ?, ?)`
        ).run(
          uuid(), certId, cert.campus_id, user.id,
          comments || 'Final approval & Director General signature applied (dual-signed with SDAA).',
          dgSig.id, signedArtifact.pdfSha256, signedArtifact.cryptographicSignature.slice(0, 1024), now
        );

        recomputeEnrolmentWorkflow(cert.enrolment_id);

        // Deliver & notify Participant
        createNotification({
          userId: cert.participant_user_id,
          campusId: cert.campus_id,
          participantId: cert.participant_id,
          title: 'Your Official Dual-Signed KSG Certificate Is Ready for Download',
          message: `Congratulations ${cert.recipient_name}! Your official certificate (${cert.serial_number}) for ${cert.programme_title} has received final approval and dual digital signatures from the Senior Director, Academic Affairs (${finalCertMeta.sdaa_name}) and the Director General (${dgSig.signatory_name}). Sign in to download your official PDF.`,
          eventType: 'certificate_available',
          channel: 'email_sms',
          portalLink: '/certificates/download',
          recipientEmail: cert.participant_email,
          recipientPhone: cert.participant_phone,
        });

        notifyRoleUsersInCampus(cert.campus_id, 'ict', {
          title: 'Certificate Finalized & Dual-Signed at Lower Kabete HQ',
          message: `Director General gave final approval for ${cert.serial_number} (${cert.recipient_name}). Dual-signed PDF is now available in the Participant Portal.`,
          eventType: 'dg_approved',
          portalLink: '/certificates/history',
          participantId: cert.participant_id,
        });

        writeAudit({
          actorUserId: user.id,
          actorName: dgSig.signatory_name,
          actorRole: 'director_general',
          campusId: cert.campus_id,
          action: 'DIRECTOR_GENERAL_FINAL_APPROVED_AND_DUAL_SIGNED',
          entityType: 'certificates',
          entityId: certId,
          newValues: {
            serial_number: cert.serial_number,
            sdaa_signatory: finalCertMeta.sdaa_name,
            dg_signatory: dgSig.signatory_name,
            pdf_sha256_hash: signedArtifact.pdfSha256,
            signing_cert_fingerprint: signedArtifact.identity.fingerprint,
          },
          ip,
        });

        results.push({
          id: certId,
          serial_number: cert.serial_number,
          ok: true,
          status: 'Certificate Available for Download',
          pdf_sha256_hash: signedArtifact.pdfSha256,
        });
      }

      return sendJson(res, 200, { ok: true, results });
    }

    // ========================================================================
    // NOTIFICATIONS
    // ========================================================================
    if (pathname === '/api/notifications' && method === 'GET') {
      const ownPartIds = getParticipantIdsForUser(user);
      let notifications;
      if (hasRole(user, 'admin')) {
        notifications = db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 60').all();
      } else if (ownPartIds.length > 0) {
        notifications = db
          .prepare(`SELECT * FROM notifications WHERE user_id = ? OR participant_id IN (${ownPartIds.map(() => '?').join(',')}) ORDER BY created_at DESC LIMIT 40`)
          .all(user.id, ...ownPartIds);
      } else {
        notifications = db.prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 40').all(user.id);
      }
      return sendJson(res, 200, { notifications });
    }

    const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
    if (notifReadMatch && method === 'PATCH') {
      db.prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE id = ?").run(notifReadMatch[1]);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/notifications/mark-all-read' && method === 'POST') {
      const ownPartIds = getParticipantIdsForUser(user);
      db.prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE user_id = ?").run(user.id);
      if (ownPartIds.length > 0) {
        db.prepare(`UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE participant_id IN (${ownPartIds.map(() => '?').join(',')})`).run(...ownPartIds);
      }
      return sendJson(res, 200, { ok: true });
    }

    // ========================================================================
    // CAMPUSES, PROGRAMMES, USERS, SETTINGS & AUDIT LOGS
    // ========================================================================
    if (pathname === '/api/campuses' && method === 'GET') {
      const campuses = db.prepare('SELECT * FROM campuses ORDER BY is_pilot DESC, is_active DESC, name ASC').all();
      return sendJson(res, 200, { campuses });
    }

    if (pathname === '/api/campuses' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only Administrators may add campuses.' });
      const b = await readBody(req);
      if (!b.code || !b.name || !b.location) return sendJson(res, 400, { error: 'Code, name, and location are required.' });
      const id = uuid();
      db.prepare(
        `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(
        id, b.code.trim().toUpperCase(), b.name.trim(), b.location.trim(), b.address || null, b.phone || null,
        b.email || null, b.director_name || null, b.director_designation || 'Director, Campus',
        b.is_active === false ? 0 : 1, Number(b.min_payment_percentage ?? 100)
      );
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: id, action: 'CAMPUS_CREATED', entityType: 'campuses', entityId: id, newValues: { code: b.code, name: b.name }, ip });
      return sendJson(res, 201, { ok: true, id });
    }

    const campPatchMatch = pathname.match(/^\/api\/campuses\/([^/]+)$/);
    if (campPatchMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const id = campPatchMatch[1];
      const existing = db.prepare('SELECT * FROM campuses WHERE id = ?').get(id);
      if (!existing) return sendJson(res, 404, { error: 'Campus not found.' });
      const b = await readBody(req);
      db.prepare(
        `UPDATE campuses
            SET name = ?, location = ?, address = ?, phone = ?, email = ?, director_name = ?, director_designation = ?,
                is_active = ?, min_payment_percentage = ?, updated_at = datetime('now')
          WHERE id = ?`
      ).run(
        b.name ?? existing.name, b.location ?? existing.location, b.address ?? existing.address,
        b.phone ?? existing.phone, b.email ?? existing.email, b.director_name ?? existing.director_name,
        b.director_designation ?? existing.director_designation,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        b.min_payment_percentage !== undefined ? Number(b.min_payment_percentage) : existing.min_payment_percentage,
        id
      );
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: id, action: 'CAMPUS_UPDATED', entityType: 'campuses', entityId: id, newValues: b, ip });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/programmes' && method === 'GET') {
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const programmes = db
        .prepare(`SELECT * FROM programmes ${campusFilter ? 'WHERE campus_id = ?' : ''} ORDER BY title ASC`)
        .all(...(campusFilter ? [campusFilter] : []));
      return sendJson(res, 200, { programmes });
    }

    if (pathname === '/api/programmes' && method === 'POST') {
      if (!hasRole(user, 'admin', 'ict', 'program_assistant')) return sendJson(res, 403, { error: 'Forbidden' });
      const b = await readBody(req);
      const campusId = hasRole(user, 'admin') && b.campus_id ? b.campus_id : user.campus_id;
      if (!b.code || !b.title || !b.department) return sendJson(res, 400, { error: 'Code, title, and department are required.' });
      const id = uuid();
      db.prepare(
        `INSERT INTO programmes (id, campus_id, code, title, department, certificate_type, duration_label, default_fee, description, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        id, campusId, b.code.trim().toUpperCase(), b.title.trim(), b.department.trim(),
        b.certificate_type || 'Certificate of Completion', b.duration_label || '2 Weeks', Number(b.default_fee || 0), b.description || null
      );
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: user.role, campusId, action: 'PROGRAMME_CREATED', entityType: 'programmes', entityId: id, newValues: { code: b.code, title: b.title }, ip });
      return sendJson(res, 201, { ok: true, id });
    }

    if (pathname === '/api/users' && method === 'GET') {
      if (!hasRole(user, 'admin', 'director', 'ict')) return sendJson(res, 403, { error: 'Forbidden' });
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const users = db
        .prepare(
          `SELECT u.id, u.email, u.full_name, u.phone, u.staff_number, u.campus_id, u.designation, u.department, u.is_active, u.created_at,
                  c.name as campus_name, r.code as role_code, r.name as role_name
             FROM users u
             LEFT JOIN campuses c ON c.id = u.campus_id
             LEFT JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
             LEFT JOIN roles r ON r.id = ur.role_id
            ${campusFilter ? 'WHERE u.campus_id = ?' : ''}
            ORDER BY u.created_at DESC`
        )
        .all(...(campusFilter ? [campusFilter] : []));

      const lecturerLinks = db
        .prepare('SELECT l.user_id, l.programme_id, pr.code as programme_code, pr.title as programme_title FROM lecturers l JOIN programmes pr ON pr.id = l.programme_id WHERE l.is_active = 1')
        .all();

      const classLinks = db
        .prepare(
          `SELECT lca.lecturer_user_id as user_id, lca.class_id, tc.code as class_code, tc.name as class_name, pr.code as programme_code
             FROM lecturer_class_assignments lca
             JOIN training_classes tc ON tc.id = lca.class_id
             JOIN programmes pr ON pr.id = tc.programme_id
            WHERE lca.is_active = 1`
        )
        .all();

      const paClassLinks = db
        .prepare(
          `SELECT pca.pa_user_id as user_id, pca.class_id, tc.code as class_code, tc.name as class_name, pr.code as programme_code
             FROM pa_class_assignments pca
             JOIN training_classes tc ON tc.id = pca.class_id
             JOIN programmes pr ON pr.id = tc.programme_id
            WHERE pca.is_active = 1`
        )
        .all();

      const enriched = users.map((u) => ({
        ...u,
        assigned_programmes: lecturerLinks.filter((l) => l.user_id === u.id),
        assigned_classes: classLinks.filter((c) => c.user_id === u.id),
        assigned_pa_classes: paClassLinks.filter((c) => c.user_id === u.id),
      }));
      const roles = db.prepare('SELECT * FROM roles ORDER BY name ASC').all();
      return sendJson(res, 200, { users: enriched, roles });
    }

    // ========================================================================
    // TRAINING CLASSES, LECTURER & PROGRAM ASSISTANT CLASS ASSIGNMENTS (SYSTEM ADMIN)
    // ========================================================================
    if (pathname === '/api/classes' && method === 'GET') {
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const programmeId = urlObj.searchParams.get('programme_id') || '';
      const activeOnly = urlObj.searchParams.get('active_only') === '1';
      const assignedToMe = urlObj.searchParams.get('assigned_to_me') === '1';
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();

      let sql = `
        SELECT tc.*, pr.code as programme_code, pr.title as programme_title, pr.department, pr.duration_label,
               c.name as campus_name, c.code as campus_code,
               (SELECT COUNT(*) FROM participant_enrolments pe WHERE pe.class_id = tc.id) as enrolled_count,
               (SELECT COUNT(*) FROM participant_enrolments pe WHERE pe.class_id = tc.id AND pe.academic_status = 'Pending') as pending_academic_count,
               (SELECT COUNT(*) FROM participant_enrolments pe WHERE pe.class_id = tc.id AND pe.academic_status = 'Approved') as approved_academic_count
          FROM training_classes tc
          JOIN programmes pr ON pr.id = tc.programme_id
          JOIN campuses c ON c.id = tc.campus_id
         WHERE 1=1
      `;
      const args = [];
      if (campusFilter) {
        sql += ' AND tc.campus_id = ?';
        args.push(campusFilter);
      }
      if (programmeId) {
        sql += ' AND tc.programme_id = ?';
        args.push(programmeId);
      }
      if (activeOnly) {
        sql += ' AND tc.is_active = 1';
      }
      if (assignedToMe && !hasRole(user, 'admin')) {
        if (hasRole(user, 'lecturer')) {
          sql += ' AND EXISTS (SELECT 1 FROM lecturer_class_assignments lca WHERE lca.class_id = tc.id AND lca.lecturer_user_id = ? AND lca.is_active = 1)';
          args.push(user.id);
        } else if (hasRole(user, 'program_assistant')) {
          sql += ' AND EXISTS (SELECT 1 FROM pa_class_assignments pca WHERE pca.class_id = tc.id AND pca.pa_user_id = ? AND pca.is_active = 1)';
          args.push(user.id);
        }
      }
      if (search) {
        sql += ' AND (lower(tc.code) LIKE ? OR lower(tc.name) LIKE ? OR lower(pr.title) LIKE ? OR lower(COALESCE(tc.room_or_venue, \'\')) LIKE ?)';
        const like = `%${search}%`;
        args.push(like, like, like, like);
      }
      sql += ' ORDER BY tc.is_active DESC, tc.created_at DESC';

      const classes = db.prepare(sql).all(...args);
      const assignments = db
        .prepare(
          `SELECT lca.id, lca.class_id, lca.lecturer_user_id as user_id, lca.assigned_at,
                  u.full_name, u.email, u.staff_number, u.department, u.designation
             FROM lecturer_class_assignments lca
             JOIN users u ON u.id = lca.lecturer_user_id
            WHERE lca.is_active = 1 AND u.is_active = 1
            ORDER BY u.full_name ASC`
        )
        .all();

      const paAssignments = db
        .prepare(
          `SELECT pca.id, pca.class_id, pca.pa_user_id as user_id, pca.assigned_at,
                  u.full_name, u.email, u.staff_number, u.department, u.designation
             FROM pa_class_assignments pca
             JOIN users u ON u.id = pca.pa_user_id
            WHERE pca.is_active = 1 AND u.is_active = 1
            ORDER BY u.full_name ASC`
        )
        .all();

      const enriched = classes.map((cls) => ({
        ...cls,
        assigned_lecturers: assignments.filter((a) => a.class_id === cls.id),
        assigned_program_assistants: paAssignments.filter((a) => a.class_id === cls.id),
      }));
      return sendJson(res, 200, { classes: enriched });
    }

    if (pathname === '/api/classes' && method === 'POST') {
      if (!hasRole(user, 'admin')) {
        return sendJson(res, 403, { error: 'Only System Administrators may create training classes.' });
      }
      const b = await readBody(req);
      const campusId = b.campus_id || user.campus_id;
      const code = String(b.code || '').trim().toUpperCase();
      const name = String(b.name || '').trim();
      const programmeId = String(b.programme_id || '').trim();
      if (!code || !name || !programmeId) {
        return sendJson(res, 400, { error: 'Class code, class name, and programme are required.' });
      }
      if (b.training_start_date && b.training_completion_date && b.training_completion_date < b.training_start_date) {
        return sendJson(res, 400, { error: 'Completion date cannot be earlier than start date.' });
      }
      const prog = db.prepare('SELECT id, campus_id FROM programmes WHERE id = ?').get(programmeId);
      if (!prog) return sendJson(res, 404, { error: 'Selected programme not found.' });
      const effectiveCampusId = prog.campus_id || campusId;

      const dup = db.prepare('SELECT id FROM training_classes WHERE campus_id = ? AND upper(code) = upper(?)').get(effectiveCampusId, code);
      if (dup) return sendJson(res, 409, { error: `A class with code '${code}' already exists in this campus.` });

      const classId = uuid();
      db.prepare(
        `INSERT INTO training_classes (id, campus_id, programme_id, code, name, room_or_venue, training_start_date, training_completion_date, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        classId,
        effectiveCampusId,
        programmeId,
        code,
        name,
        b.room_or_venue?.trim() || null,
        b.training_start_date || null,
        b.training_completion_date || null,
        b.is_active === false ? 0 : 1,
        user.id
      );

      const lecturerIds = Array.isArray(b.lecturer_user_ids) ? b.lecturer_user_ids.filter(Boolean) : [];
      for (const lecUserId of lecturerIds) {
        const isLec = db
          .prepare(
            `SELECT u.id, u.full_name, u.email
               FROM users u
               JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
               JOIN roles r ON r.id = ur.role_id
              WHERE u.id = ? AND r.code = 'lecturer'`
          )
          .get(lecUserId);
        if (!isLec) continue;

        db.prepare(
          `INSERT OR IGNORE INTO lecturer_class_assignments (id, class_id, lecturer_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), classId, lecUserId, effectiveCampusId, user.id);

        createNotification({
          userId: lecUserId,
          campusId: effectiveCampusId,
          title: `Assigned to Class: ${name}`,
          message: `System Admin (${user.full_name}) assigned you as Lecturer for class ${code} — ${name}. You may now approve Academic Clearance for participants registered in this class.`,
          eventType: 'lecturer_class_assigned',
          channel: 'in_app',
          portalLink: '/academic-clearance',
          recipientEmail: isLec.email,
        });
      }

      const paIds = Array.isArray(b.pa_user_ids) ? b.pa_user_ids.filter(Boolean) : [];
      for (const paUserId of paIds) {
        const isPa = db
          .prepare(
            `SELECT u.id, u.full_name, u.email
               FROM users u
               JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
               JOIN roles r ON r.id = ur.role_id
              WHERE u.id = ? AND r.code = 'program_assistant'`
          )
          .get(paUserId);
        if (!isPa) continue;

        db.prepare(
          `INSERT OR IGNORE INTO pa_class_assignments (id, class_id, pa_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), classId, paUserId, effectiveCampusId, user.id);

        createNotification({
          userId: paUserId,
          campusId: effectiveCampusId,
          title: `Assigned to Class: ${name}`,
          message: `System Admin (${user.full_name}) assigned you as Program Assistant for class ${code} — ${name}. You may now register participants into this class.`,
          eventType: 'pa_class_assigned',
          channel: 'in_app',
          portalLink: '/participants/register',
          recipientEmail: isPa.email,
        });
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: effectiveCampusId,
        action: 'ADMIN_CREATED_CLASS',
        entityType: 'training_classes',
        entityId: classId,
        newValues: { code, name, programme_id: programmeId, lecturer_user_ids: lecturerIds, pa_user_ids: paIds },
        ip,
      });

      return sendJson(res, 201, { ok: true, id: classId });
    }

    const classPatchMatch = pathname.match(/^\/api\/classes\/([^/]+)$/);
    if (classPatchMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only System Administrators may update classes.' });
      const classId = classPatchMatch[1];
      const existing = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(classId);
      if (!existing) return sendJson(res, 404, { error: 'Class not found.' });

      const b = await readBody(req);
      const nextCode = b.code ? String(b.code).trim().toUpperCase() : existing.code;
      const nextName = b.name ? String(b.name).trim() : existing.name;
      const nextStart = b.training_start_date !== undefined ? (b.training_start_date || null) : existing.training_start_date;
      const nextEnd = b.training_completion_date !== undefined ? (b.training_completion_date || null) : existing.training_completion_date;

      if (nextStart && nextEnd && nextEnd < nextStart) {
        return sendJson(res, 400, { error: 'Completion date cannot be earlier than start date.' });
      }

      db.prepare(
        `UPDATE training_classes
            SET code = ?, name = ?, room_or_venue = ?, training_start_date = ?, training_completion_date = ?,
                is_active = ?, updated_at = datetime('now')
          WHERE id = ?`
      ).run(
        nextCode,
        nextName,
        b.room_or_venue !== undefined ? (b.room_or_venue?.trim() || null) : existing.room_or_venue,
        nextStart,
        nextEnd,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        classId
      );

      if (Array.isArray(b.lecturer_user_ids)) {
        const previousIds = new Set(
          db.prepare('SELECT lecturer_user_id FROM lecturer_class_assignments WHERE class_id = ? AND is_active = 1').all(classId).map((r) => r.lecturer_user_id)
        );
        db.prepare('DELETE FROM lecturer_class_assignments WHERE class_id = ?').run(classId);
        for (const lecUserId of b.lecturer_user_ids.filter(Boolean)) {
          const isLec = db
            .prepare(
              `SELECT u.id, u.email
                 FROM users u
                 JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
                 JOIN roles r ON r.id = ur.role_id
                WHERE u.id = ? AND r.code = 'lecturer'`
            )
            .get(lecUserId);
          if (!isLec) continue;
          db.prepare(
            `INSERT OR IGNORE INTO lecturer_class_assignments (id, class_id, lecturer_user_id, campus_id, assigned_by, is_active)
             VALUES (?, ?, ?, ?, ?, 1)`
          ).run(uuid(), classId, lecUserId, existing.campus_id, user.id);

          if (!previousIds.has(lecUserId)) {
            createNotification({
              userId: lecUserId,
              campusId: existing.campus_id,
              title: `Assigned to Class: ${nextName}`,
              message: `System Admin (${user.full_name}) assigned you as Lecturer for class ${nextCode} — ${nextName}.`,
              eventType: 'lecturer_class_assigned',
              channel: 'in_app',
              portalLink: '/academic-clearance',
              recipientEmail: isLec.email,
            });
          }
        }
      }

      if (Array.isArray(b.pa_user_ids)) {
        const prevPaIds = new Set(
          db.prepare('SELECT pa_user_id FROM pa_class_assignments WHERE class_id = ? AND is_active = 1').all(classId).map((r) => r.pa_user_id)
        );
        db.prepare('DELETE FROM pa_class_assignments WHERE class_id = ?').run(classId);
        for (const paUserId of b.pa_user_ids.filter(Boolean)) {
          const isPa = db
            .prepare(
              `SELECT u.id, u.email
                 FROM users u
                 JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
                 JOIN roles r ON r.id = ur.role_id
                WHERE u.id = ? AND r.code = 'program_assistant'`
            )
            .get(paUserId);
          if (!isPa) continue;
          db.prepare(
            `INSERT OR IGNORE INTO pa_class_assignments (id, class_id, pa_user_id, campus_id, assigned_by, is_active)
             VALUES (?, ?, ?, ?, ?, 1)`
          ).run(uuid(), classId, paUserId, existing.campus_id, user.id);

          if (!prevPaIds.has(paUserId)) {
            createNotification({
              userId: paUserId,
              campusId: existing.campus_id,
              title: `Assigned to Class: ${nextName}`,
              message: `System Admin (${user.full_name}) assigned you as Program Assistant for class ${nextCode} — ${nextName}. You may now register participants into this class.`,
              eventType: 'pa_class_assigned',
              channel: 'in_app',
              portalLink: '/participants/register',
              recipientEmail: isPa.email,
            });
          }
        }
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: existing.campus_id,
        action: 'ADMIN_UPDATED_CLASS',
        entityType: 'training_classes',
        entityId: classId,
        newValues: b,
        ip,
      });

      return sendJson(res, 200, { ok: true });
    }

    // Dedicated endpoint to assign/replace Lecturers on a Class
    const classLecturersMatch = pathname.match(/^\/api\/classes\/([^/]+)\/lecturers$/);
    if (classLecturersMatch && method === 'PUT') {
      if (!hasRole(user, 'admin')) {
        return sendJson(res, 403, { error: 'Only System Administrators may assign lecturers to classes.' });
      }
      const classId = classLecturersMatch[1];
      const cls = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(classId);
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });

      const b = await readBody(req);
      const lecturerIds = Array.isArray(b.lecturer_user_ids) ? Array.from(new Set(b.lecturer_user_ids.filter(Boolean))) : [];

      const validLecturers = [];
      for (const lecUserId of lecturerIds) {
        const isLec = db
          .prepare(
            `SELECT u.id, u.full_name, u.email
               FROM users u
               JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
               JOIN roles r ON r.id = ur.role_id
              WHERE u.id = ? AND r.code = 'lecturer'`
          )
          .get(lecUserId);
        if (!isLec) {
          return sendJson(res, 400, { error: `User ${lecUserId} does not have the Lecturer role.` });
        }
        validLecturers.push(isLec);
      }

      const previousIds = new Set(
        db.prepare('SELECT lecturer_user_id FROM lecturer_class_assignments WHERE class_id = ? AND is_active = 1').all(classId).map((r) => r.lecturer_user_id)
      );

      db.prepare('DELETE FROM lecturer_class_assignments WHERE class_id = ?').run(classId);
      for (const lec of validLecturers) {
        db.prepare(
          `INSERT INTO lecturer_class_assignments (id, class_id, lecturer_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), classId, lec.id, cls.campus_id, user.id);

        if (!previousIds.has(lec.id)) {
          createNotification({
            userId: lec.id,
            campusId: cls.campus_id,
            title: `Assigned to Class: ${cls.name}`,
            message: `System Admin (${user.full_name}) assigned you to class ${cls.code} (${cls.name}). You are now authorized to approve Academic Clearance for participants registered in this class.`,
            eventType: 'lecturer_class_assigned',
            channel: 'in_app',
            portalLink: '/academic-clearance',
            recipientEmail: lec.email,
          });
        }
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: cls.campus_id,
        action: 'ADMIN_ASSIGNED_LECTURERS_TO_CLASS',
        entityType: 'training_classes',
        entityId: classId,
        newValues: {
          class_code: cls.code,
          class_name: cls.name,
          assigned_lecturers: validLecturers.map((l) => ({ id: l.id, full_name: l.full_name })),
        },
        ip,
      });

      return sendJson(res, 200, { ok: true, assigned_count: validLecturers.length });
    }

    // Dedicated endpoint to assign/replace Program Assistants on a Class
    const classPasMatch = pathname.match(/^\/api\/classes\/([^/]+)\/program-assistants$/);
    if (classPasMatch && method === 'PUT') {
      if (!hasRole(user, 'admin')) {
        return sendJson(res, 403, { error: 'Only System Administrators may assign Program Assistants to classes.' });
      }
      const classId = classPasMatch[1];
      const cls = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(classId);
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });

      const b = await readBody(req);
      const paIds = Array.isArray(b.pa_user_ids) ? Array.from(new Set(b.pa_user_ids.filter(Boolean))) : [];

      const validPas = [];
      for (const paUserId of paIds) {
        const isPa = db
          .prepare(
            `SELECT u.id, u.full_name, u.email
               FROM users u
               JOIN user_roles ur ON ur.user_id = u.id AND ur.is_active = 1
               JOIN roles r ON r.id = ur.role_id
              WHERE u.id = ? AND r.code = 'program_assistant'`
          )
          .get(paUserId);
        if (!isPa) {
          return sendJson(res, 400, { error: `User ${paUserId} does not have the Program Assistant role.` });
        }
        validPas.push(isPa);
      }

      const previousIds = new Set(
        db.prepare('SELECT pa_user_id FROM pa_class_assignments WHERE class_id = ? AND is_active = 1').all(classId).map((r) => r.pa_user_id)
      );

      db.prepare('DELETE FROM pa_class_assignments WHERE class_id = ?').run(classId);
      for (const paUser of validPas) {
        db.prepare(
          `INSERT INTO pa_class_assignments (id, class_id, pa_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), classId, paUser.id, cls.campus_id, user.id);

        if (!previousIds.has(paUser.id)) {
          createNotification({
            userId: paUser.id,
            campusId: cls.campus_id,
            title: `Assigned to Class: ${cls.name}`,
            message: `System Admin (${user.full_name}) assigned you as Program Assistant for class ${cls.code} (${cls.name}). You may now register participants into this class.`,
            eventType: 'pa_class_assigned',
            channel: 'in_app',
            portalLink: `/participants/register?class_id=${cls.id}`,
            recipientEmail: paUser.email,
          });
        }
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: cls.campus_id,
        action: 'ADMIN_ASSIGNED_PAS_TO_CLASS',
        entityType: 'training_classes',
        entityId: classId,
        newValues: {
          class_code: cls.code,
          class_name: cls.name,
          assigned_program_assistants: validPas.map((p) => ({ id: p.id, full_name: p.full_name })),
        },
        ip,
      });

      return sendJson(res, 200, { ok: true, assigned_count: validPas.length });
    }

    // List participants registered in a specific Class
    const classPartsMatch = pathname.match(/^\/api\/classes\/([^/]+)\/participants$/);
    if (classPartsMatch && method === 'GET') {
      if (!hasRole(user, 'admin', 'director', 'ict', 'program_assistant', 'lecturer')) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      const classId = classPartsMatch[1];
      const cls = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(classId);
      if (!cls) return sendJson(res, 404, { error: 'Class not found.' });
      if (hasRole(user, 'lecturer') && !hasRole(user, 'admin') && !(user.lecturer_class_ids || []).includes(classId)) {
        return sendJson(res, 403, { error: 'Forbidden: You are not assigned to this class.' });
      }
      const participants = db
        .prepare(
          `SELECT p.id, p.full_name, p.registration_number, p.email, p.organization,
                  pe.id as enrolment_id, pe.class_id, pe.academic_status, pe.financial_status, pe.workflow_status,
                  pe.training_start_date, pe.training_completion_date
             FROM participant_enrolments pe
             JOIN participants p ON p.id = pe.participant_id
            WHERE pe.class_id = ?
            ORDER BY p.full_name ASC`
        )
        .all(classId);
      return sendJson(res, 200, { participants });
    }

    // Assign or move an existing Participant Enrolment into a specific Class
    const enrolClassMatch = pathname.match(/^\/api\/enrolments\/([^/]+)\/class$/);
    if (enrolClassMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin', 'program_assistant', 'ict')) {
        return sendJson(res, 403, { error: 'Only System Admin, Program Assistants, or ICT may assign participants to classes.' });
      }
      const enrolmentId = enrolClassMatch[1];
      const enrol = db
        .prepare(
          `SELECT pe.*, p.full_name, p.registration_number
             FROM participant_enrolments pe
             JOIN participants p ON p.id = pe.participant_id
            WHERE pe.id = ?`
        )
        .get(enrolmentId);
      if (!enrol) return sendJson(res, 404, { error: 'Participant enrolment not found.' });
      if (!hasRole(user, 'admin') && enrol.campus_id !== user.campus_id) {
        return sendJson(res, 403, { error: 'Campus isolation violation.' });
      }

      const b = await readBody(req);
      const nextClassId = b.class_id || null;
      let cls = null;
      if (nextClassId) {
        if (hasRole(user, 'program_assistant') && !hasRole(user, 'admin', 'ict') && !(user.pa_class_ids || []).includes(nextClassId)) {
          return sendJson(res, 403, { error: 'Forbidden: Program Assistants may only assign participants to their own assigned classes.' });
        }
        cls = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(nextClassId);
        if (!cls) return sendJson(res, 404, { error: 'Target class not found.' });
        if (cls.campus_id !== enrol.campus_id) {
          return sendJson(res, 400, { error: 'Target class belongs to a different campus.' });
        }
      }

      db.prepare(
        `UPDATE participant_enrolments
            SET class_id = ?,
                programme_id = COALESCE(?, programme_id),
                cohort = COALESCE(?, cohort),
                updated_at = datetime('now')
          WHERE id = ?`
      ).run(cls ? cls.id : null, cls ? cls.programme_id : null, cls ? cls.name : null, enrolmentId);

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: user.role,
        campusId: enrol.campus_id,
        action: 'ENROLMENT_CLASS_ASSIGNED',
        entityType: 'participant_enrolments',
        entityId: enrolmentId,
        oldValues: { class_id: enrol.class_id },
        newValues: {
          participant: enrol.full_name,
          registration_number: enrol.registration_number,
          class_id: cls?.id || null,
          class_code: cls?.code || null,
          class_name: cls?.name || null,
        },
        ip,
      });

      return sendJson(res, 200, { ok: true, class_id: cls?.id || null, class_name: cls?.name || null });
    }

    if (pathname === '/api/users' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only Administrators may create user accounts.' });
      const b = await readBody(req);
      if (!b.email || !b.full_name || !b.role_code || !b.password) {
        return sendJson(res, 400, { error: 'full_name, email, role_code, and password are required.' });
      }
      const dup = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(b.email.trim());
      if (dup) return sendJson(res, 409, { error: 'Email already exists.' });
      const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(b.role_code);
      if (!roleRow) return sendJson(res, 400, { error: 'Invalid role_code.' });

      const userId = uuid();
      const campusId = b.campus_id || user.campus_id;
      db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(userId, b.email.trim().toLowerCase(), hashPassword(b.password), b.full_name.trim(), b.phone || null, b.staff_number || null, campusId, b.designation || null, b.department || null);

      db.prepare('INSERT INTO user_roles (id, user_id, role_id, campus_id, assigned_by, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
        uuid(), userId, roleRow.id, campusId, user.id
      );

      if (b.role_code === 'lecturer' && Array.isArray(b.programme_ids)) {
        for (const pid of b.programme_ids) {
          db.prepare('INSERT OR IGNORE INTO lecturers (id, user_id, campus_id, programme_id, department) VALUES (?, ?, ?, ?, ?)').run(
            uuid(), userId, campusId, pid, b.department || null
          );
        }
      }

      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId, action: 'ADMIN_CREATED_USER', entityType: 'users', entityId: userId, newValues: { email: b.email, role_code: b.role_code, campus_id: campusId }, ip });
      return sendJson(res, 201, { ok: true, id: userId });
    }

    const userPatchMatch = pathname.match(/^\/api\/users\/([^/]+)$/);
    if (userPatchMatch && method === 'PATCH') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const targetId = userPatchMatch[1];
      const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(targetId);
      if (!existing) return sendJson(res, 404, { error: 'User not found.' });
      const b = await readBody(req);

      db.prepare("UPDATE users SET full_name = ?, phone = ?, designation = ?, department = ?, campus_id = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?").run(
        b.full_name ?? existing.full_name,
        b.phone ?? existing.phone,
        b.designation ?? existing.designation,
        b.department ?? existing.department,
        b.campus_id ?? existing.campus_id,
        b.is_active !== undefined ? (b.is_active ? 1 : 0) : existing.is_active,
        targetId
      );

      if (b.role_code) {
        const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(b.role_code);
        if (roleRow) {
          db.prepare('UPDATE user_roles SET is_active = 0 WHERE user_id = ?').run(targetId);
          db.prepare('INSERT OR REPLACE INTO user_roles (id, user_id, role_id, campus_id, assigned_by, is_active) VALUES (?, ?, ?, ?, ?, 1)').run(
            uuid(), targetId, roleRow.id, b.campus_id || existing.campus_id, user.id
          );
        }
      }

      if (Array.isArray(b.programme_ids)) {
        db.prepare('DELETE FROM lecturers WHERE user_id = ?').run(targetId);
        for (const pid of b.programme_ids) {
          db.prepare('INSERT OR IGNORE INTO lecturers (id, user_id, campus_id, programme_id, department) VALUES (?, ?, ?, ?, ?)').run(
            uuid(), targetId, b.campus_id || existing.campus_id, pid, b.department || existing.department
          );
        }
      }

      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: existing.campus_id, action: 'ADMIN_UPDATED_USER', entityType: 'users', entityId: targetId, newValues: b, ip });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/settings' && method === 'GET') {
      const campusId = user.campus_id;
      const rows = db.prepare('SELECT * FROM system_settings WHERE campus_id = ? OR campus_id IS NULL').all(campusId);
      const settings = {};
      for (const r of rows) {
        try {
          settings[r.setting_key] = { ...r, setting_value: JSON.parse(r.setting_value) };
        } catch {
          settings[r.setting_key] = r;
        }
      }
      return sendJson(res, 200, { settings, signing_identity: await getInstitutionalSigningIdentity() });
    }

    if (pathname === '/api/settings' && method === 'PATCH') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only Administrators may modify system settings.' });
      const b = await readBody(req);
      const { setting_key, setting_value } = b;
      if (!setting_key || !setting_value) return sendJson(res, 400, { error: 'setting_key and setting_value required.' });

      const campusId = b.campus_id || user.campus_id;
      const existing = db.prepare('SELECT id FROM system_settings WHERE campus_id = ? AND setting_key = ?').get(campusId, setting_key);
      if (existing) {
        db.prepare("UPDATE system_settings SET setting_value = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?").run(
          JSON.stringify(setting_value), user.id, existing.id
        );
      } else {
        db.prepare('INSERT INTO system_settings (id, campus_id, setting_key, setting_value, updated_by) VALUES (?, ?, ?, ?, ?)').run(
          uuid(), campusId, setting_key, JSON.stringify(setting_value), user.id
        );
      }

      if (setting_key === 'payment_policy' && setting_value.min_payment_percentage !== undefined) {
        db.prepare('UPDATE campuses SET min_payment_percentage = ? WHERE id = ?').run(Number(setting_value.min_payment_percentage), campusId);
      }

      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId, action: 'SYSTEM_SETTING_UPDATED', entityType: 'system_settings', entityId: setting_key, newValues: setting_value, ip });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/audit-logs' && method === 'GET') {
      if (!hasRole(user, 'admin', 'director', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general')) return sendJson(res, 403, { error: 'Forbidden' });
      const campusFilter = getEffectiveCampusId(user, urlObj.searchParams.get('campus_id'));
      const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
      const entityType = urlObj.searchParams.get('entity_type') || '';

      let sql = 'SELECT * FROM audit_logs WHERE 1=1';
      const params = [];
      if (campusFilter) {
        sql += ' AND (campus_id = ? OR campus_id IS NULL)';
        params.push(campusFilter);
      }
      if (entityType) {
        sql += ' AND entity_type = ?';
        params.push(entityType);
      }
      if (search) {
        sql += ' AND (lower(action) LIKE ? OR lower(actor_name) LIKE ? OR lower(entity_type) LIKE ? OR lower(COALESCE(new_values, \'\')) LIKE ?)';
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      sql += ' ORDER BY created_at DESC LIMIT 200';
      return sendJson(res, 200, { logs: db.prepare(sql).all(...params) });
    }

    // ========================================================================
    // SYSTEM ADMIN SECURITY OPERATIONS CENTER (SOC) & SELF-DEFENSE CONTROLS
    // ========================================================================
    if (pathname === '/api/security/status' && method === 'GET') {
      if (!hasRole(user, 'admin')) {
        recordPrivilegeViolation(db, { user, ip, method, pathname, detail: 'Non-admin probed Security Operations Center' });
        return sendJson(res, 403, { error: 'Restricted to System Administrators.' });
      }
      const state = getSecurityDefenseState(db);
      const blockedIps = db
        .prepare("SELECT * FROM security_blocked_ips WHERE is_permanent = 1 OR expires_at IS NULL OR expires_at > datetime('now') ORDER BY blocked_at DESC LIMIT 100")
        .all();
      const lockedAccounts = db
        .prepare("SELECT id, email, full_name, failed_login_attempts, locked_until, is_active FROM users WHERE (locked_until IS NOT NULL AND locked_until > datetime('now')) OR is_active = 0 ORDER BY updated_at DESC LIMIT 50")
        .all();
      const recentIncidents = db
        .prepare('SELECT * FROM security_incidents ORDER BY created_at DESC LIMIT 40')
        .all();
      const incidentSummary = db
        .prepare("SELECT severity, COUNT(*) as count FROM security_incidents WHERE created_at >= datetime('now', '-1 day') GROUP BY severity")
        .all();
      const auditIntegrity = verifyAuditHashChain(db);

      return sendJson(res, 200, {
        defense_state: state,
        blocked_ips: blockedIps,
        locked_accounts: lockedAccounts,
        recent_incidents: recentIncidents,
        incident_summary_24h: incidentSummary,
        audit_integrity: auditIntegrity,
      });
    }

    if (pathname === '/api/security/integrity' && method === 'GET') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const auditIntegrity = verifyAuditHashChain(db);
      let signedCerts = db
        .prepare("SELECT id, serial_number, pdf_storage_path, pdf_sha256_hash, cryptographic_signature FROM certificates WHERE status IN ('Approved and Digitally Signed','Certificate Available for Download') AND signed_at IS NOT NULL")
        .all();

      // Materialize any seeded signed PDFs that have not yet been generated on ephemeral storage
      const needsMat = signedCerts.filter(
        (c) => !c.pdf_sha256_hash || !c.cryptographic_signature || !c.pdf_storage_path || !fs.existsSync(getCertificateFilePath(c.pdf_storage_path))
      );
      if (needsMat.length > 0) {
        await Promise.all(needsMat.map((c) => materializeSignedCertificatePdf(c.id, PUBLIC_APP_URL)));
        signedCerts = db
          .prepare("SELECT id, serial_number, pdf_storage_path, pdf_sha256_hash, cryptographic_signature FROM certificates WHERE status IN ('Approved and Digitally Signed','Certificate Available for Download') AND signed_at IS NOT NULL")
          .all();
      }

      let certsVerified = 0;
      let certsMissingOrTampered = 0;
      const compromisedCerts = [];

      for (const c of signedCerts) {
        const hasSig = Boolean(c.pdf_sha256_hash && c.cryptographic_signature);
        let fileMatches = true;
        if (c.pdf_storage_path) {
          const full = getCertificateFilePath(c.pdf_storage_path);
          if (fs.existsSync(full)) {
            const check = verifyPdfSha256(fs.readFileSync(full), c.pdf_sha256_hash);
            fileMatches = check.matches;
          }
        }
        if (hasSig && fileMatches) {
          certsVerified += 1;
        } else {
          certsMissingOrTampered += 1;
          compromisedCerts.push(c.serial_number);
        }
      }

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: user.campus_id,
        action: 'SECURITY_INTEGRITY_AUDIT_RUN',
        entityType: 'security',
        newValues: { audit_chain_valid: auditIntegrity.chain_valid, certs_verified: certsVerified, certs_tampered: certsMissingOrTampered },
        ip,
      });

      return sendJson(res, 200, {
        audit_integrity: auditIntegrity,
        certificates_integrity: {
          total_signed: signedCerts.length,
          verified: certsVerified,
          tampered_or_invalid: certsMissingOrTampered,
          compromised_serials: compromisedCerts,
        },
        checked_at: new Date().toISOString(),
      });
    }

    if (pathname === '/api/security/lockdown' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only System Administrators may toggle Emergency Lockdown.' });
      const b = await readBody(req);
      const enabled = Boolean(b.enabled);
      const reason = String(b.reason || (enabled ? 'Manual Emergency Lockdown activated by System Administrator' : 'Lockdown lifted after security review')).trim();
      const next = updateSecurityDefenseState(
        db,
        {
          lockdown_enabled: enabled,
          lockdown_reason: enabled ? reason : null,
          lockdown_triggered_at: enabled ? new Date().toISOString() : null,
          lockdown_triggered_by: enabled ? user.full_name : null,
        },
        user.id
      );
      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: user.campus_id,
        action: enabled ? 'SECURITY_EMERGENCY_LOCKDOWN_ENABLED' : 'SECURITY_EMERGENCY_LOCKDOWN_LIFTED',
        entityType: 'security',
        newValues: { enabled, reason },
        ip,
      });
      return sendJson(res, 200, { ok: true, defense_state: next });
    }

    if (pathname === '/api/security/revoke-all-sessions' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Only System Administrators may globally revoke sessions.' });
      const current = getSecurityDefenseState(db);
      const nextEpoch = Number(current.session_epoch || 1) + 1;
      updateSecurityDefenseState(db, { session_epoch: nextEpoch }, user.id);
      db.prepare('DELETE FROM auth_sessions').run();

      // Issue a brand-new session token in the new epoch for the Admin performing the emergency rotation
      const freshAdminToken = issueSessionToken(user);
      const expiresAt = new Date(Date.now() + 1000 * 60 * 60 * 12).toISOString().replace('T', ' ').slice(0, 19);
      db.prepare('INSERT INTO auth_sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(freshAdminToken, user.id, expiresAt);

      writeAudit({
        actorUserId: user.id,
        actorName: user.full_name,
        actorRole: 'admin',
        campusId: user.campus_id,
        action: 'SECURITY_GLOBAL_SESSION_REVOCATION',
        entityType: 'security',
        newValues: { new_session_epoch: nextEpoch },
        ip,
      });
      return sendJson(res, 200, { ok: true, session_epoch: nextEpoch, fresh_admin_token: freshAdminToken });
    }

    if (pathname === '/api/security/block-ip' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const b = await readBody(req);
      const targetIp = String(b.ip_address || '').trim();
      if (!targetIp) return sendJson(res, 400, { error: 'ip_address is required.' });
      quarantineIp(db, {
        ip: targetIp,
        reason: String(b.reason || 'Blocked manually by System Admin').trim(),
        threatScore: 100,
        durationMinutes: Number(b.duration_minutes || 1440),
        isPermanent: Boolean(b.is_permanent),
        blockedBy: user.full_name,
      });
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: user.campus_id, action: 'SECURITY_IP_BLOCKED', entityType: 'security_blocked_ips', entityId: targetIp, ip });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/security/unblock-ip' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const b = await readBody(req);
      const targetIp = String(b.ip_address || '').trim();
      if (!targetIp) return sendJson(res, 400, { error: 'ip_address is required.' });
      db.prepare('DELETE FROM security_blocked_ips WHERE ip_address = ?').run(targetIp);
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: user.campus_id, action: 'SECURITY_IP_UNBLOCKED', entityType: 'security_blocked_ips', entityId: targetIp, ip });
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/security/unlock-user' && method === 'POST') {
      if (!hasRole(user, 'admin')) return sendJson(res, 403, { error: 'Forbidden' });
      const b = await readBody(req);
      const targetUserId = String(b.user_id || '').trim();
      if (!targetUserId) return sendJson(res, 400, { error: 'user_id is required.' });
      db.prepare("UPDATE users SET is_active = 1, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?").run(targetUserId);
      writeAudit({ actorUserId: user.id, actorName: user.full_name, actorRole: 'admin', campusId: user.campus_id, action: 'SECURITY_USER_UNLOCKED', entityType: 'users', entityId: targetUserId, ip });
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { error: `API route not found: ${method} ${pathname}` });
  } catch (err) {
    console.error('[KSG API Error]', err);
    const code = Number(err?.statusCode || 500);
    return sendJson(res, code, { error: err instanceof Error ? err.message : 'Internal server error' });
  }
}

let initPromise = null;

export async function ensureInitialized() {
  if (!initPromise) {
    initPromise = (async () => {
      initSchema();
      await seedDatabaseIfEmpty();
      await ensureLowerKabeteHqSetup();
      ensureClassesAndLecturerAssignmentsSetup();
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function vercelHandler(req, res) {
  try {
    await ensureInitialized();
    return await handleRequest(req, res);
  } catch (err) {
    console.error('[KSG Vercel Handler Error]', err);
    return sendJson(res, 500, { error: err instanceof Error ? err.message : 'Server initialization error' });
  }
}

async function start() {
  await ensureInitialized();
  const server = http.createServer(handleRequest);
  server.listen(PORT, '127.0.0.1', () => {
    console.log(`[KSG API] Kenya School of Government Certificate Server running at http://127.0.0.1:${PORT}`);
  });
}

const isDirectEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntrypoint) {
  start().catch((err) => {
    console.error('Failed to start KSG API server:', err);
    process.exit(1);
  });
}
