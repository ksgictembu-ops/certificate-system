// ============================================================================
// KSG SECURITY PENETRATION, SELF-PROTECTION & HIGH-CONCURRENCY CACHE VERIFIER
// Tests:
//  1. Hardened Security Headers & Gzip Wire Compression
//  2. Strict Cross-Origin CSRF Protection (403)
//  3. SQL Injection WAF Block + Automatic IP Quarantine Self-Defense (403)
//  4. XSS, Prototype Pollution & Path Traversal WAF Blocks (403)
//  5. Brute-Force Account Lockout (423 Locked) + Admin Unlock
//  6. Hijacked Account Privilege-Escalation Auto-Containment (5 probes -> auto-suspend)
//  7. Admin SOC Telemetry & Tamper-Evident Audit Hash-Chain Integrity Verification
//  8. Emergency Lockdown Circuit Breaker (503 writes) + Edge-Cached Public Verify (200 + ETag 304)
//  9. Global Session Epoch Revocation Kill-Switch (instant 401 across all prior tokens)
// ============================================================================

import assert from 'node:assert/strict';
import http from 'node:http';
import { URL } from 'node:url';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000';
const DEMO_PASS = 'KsgPilot@2026!';
const TEST_ATTACKER_IPS = ['203.0.113.10', '203.0.113.11', '203.0.113.12', '203.0.113.13', '203.0.113.14', '203.0.113.15'];

async function req(pathname, { method = 'GET', token = null, body = null, rawBody = null, extraHeaders = {} } = {}) {
  const headers = { ...extraHeaders };
  if (body !== null || rawBody !== null) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${BASE}${pathname}`, {
    method,
    headers,
    body: rawBody !== null ? rawBody : body !== null ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json };
}

function rawHttpGet(pathname, headers = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(`${BASE}${pathname}`);
    const r = http.request(
      {
        hostname: u.hostname,
        port: u.port || 80,
        path: `${u.pathname}${u.search}`,
        method: 'GET',
        headers,
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
      }
    );
    r.on('error', reject);
    r.end();
  });
}

async function login(identifier, password = DEMO_PASS, extraHeaders = {}) {
  return req('/api/auth/login', {
    method: 'POST',
    body: { identifier, password },
    extraHeaders,
  });
}

async function main() {
  console.log('=== KSG SECURITY PENETRATION, SELF-DEFENSE & 1M-SCALE CACHE VERIFICATION ===\n');

  let adminToken = null;
  let pa2UserId = null;

  try {
    // 0. Authenticate System Admin from localhost
    const adminLogin = await login('admin.demo@embu.ksg.ac.ke');
    assert.equal(adminLogin.status, 200, `Admin login failed: ${JSON.stringify(adminLogin.json)}`);
    adminToken = adminLogin.json.token;

    // Ensure clean state before running tests
    for (const ip of TEST_ATTACKER_IPS) {
      await req('/api/security/unblock-ip', { method: 'POST', token: adminToken, body: { ip_address: ip } });
    }

    // 1. Security Headers + Gzip Compression
    const health = await req('/api/health');
    assert.equal(health.status, 200);
    assert.ok(health.headers.get('strict-transport-security')?.includes('max-age='), 'Missing HSTS header');
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff', 'Missing X-Content-Type-Options');
    assert.equal(health.headers.get('x-frame-options'), 'DENY', 'Missing X-Frame-Options: DENY');
    assert.ok(health.headers.get('permissions-policy'), 'Missing Permissions-Policy');
    assert.equal(health.headers.get('cross-origin-opener-policy'), 'same-origin', 'Missing COOP header');
    assert.ok(health.headers.get('cdn-cache-control')?.includes('s-maxage='), 'Missing CDN-Cache-Control on /api/health');
    assert.ok(health.headers.get('x-ratelimit-limit'), 'Missing X-RateLimit-Limit header');

    const gzipRes = await rawHttpGet('/api/dashboard/summary', {
      Authorization: `Bearer ${adminToken}`,
      'Accept-Encoding': 'gzip',
    });
    assert.equal(gzipRes.status, 200);
    assert.equal(gzipRes.headers['content-encoding'], 'gzip', 'Large JSON responses must use gzip compression');
    console.log('[OK] 1. Hardened security headers (HSTS, X-Frame-Options, COOP, Permissions-Policy) & Gzip wire compression verified');

    // 2. Cross-Origin CSRF Defense
    const csrfAttempt = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: 'admin.demo@embu.ksg.ac.ke', password: DEMO_PASS },
      extraHeaders: { Origin: 'https://evil-phishing-site.example', 'X-Forwarded-For': '203.0.113.15' },
    });
    assert.equal(csrfAttempt.status, 403, `Untrusted cross-origin POST must be blocked (403), got ${csrfAttempt.status}`);
    console.log('[OK] 2. Strict Cross-Origin CSRF mutation block verified (403)');

    // 3. SQL Injection Detection + Self-Protection Automatic IP Quarantine
    const sqliAttempt = await req("/api/public/verify/'%20UNION%20SELECT%20*%20FROM%20users--", {
      extraHeaders: { 'X-Forwarded-For': '203.0.113.10' },
    });
    assert.equal(sqliAttempt.status, 403, `SQLi probe must be blocked (403), got ${sqliAttempt.status}`);
    assert.ok(String(sqliAttempt.json.error || '').includes('SQL_INJECTION'), 'Must classify SQL_INJECTION');

    const quarantinedFollowUp = await req('/api/health', {
      extraHeaders: { 'X-Forwarded-For': '203.0.113.10' },
    });
    assert.equal(quarantinedFollowUp.status, 403, 'Auto-quarantined attacker IP must be rejected on subsequent requests');
    assert.equal(quarantinedFollowUp.json.code, 'IP_QUARANTINED', 'Expected IP_QUARANTINED self-defense block');
    console.log('[OK] 3. SQL Injection blocked (403) & attacking IP automatically quarantined (IP_QUARANTINED)');

    // 4. XSS, Prototype Pollution & Path Traversal WAF Blocks
    const xssAttempt = await req('/api/auth/login', {
      method: 'POST',
      body: { identifier: '<script>alert("xss")</script>', password: 'Password123' },
      extraHeaders: { 'X-Forwarded-For': '203.0.113.11' },
    });
    assert.equal(xssAttempt.status, 403, 'XSS script injection must be blocked (403)');

    const protoAttempt = await req('/api/auth/login', {
      method: 'POST',
      rawBody: '{"__proto__":{"isAdmin":true},"identifier":"test@ksg.ac.ke","password":"Password123"}',
      extraHeaders: { 'X-Forwarded-For': '203.0.113.12' },
    });
    assert.equal(protoAttempt.status, 403, 'Prototype pollution payload must be blocked (403)');

    const traversalAttempt = await req('/api/public/verify/..%2f..%2fetc%2fpasswd', {
      extraHeaders: { 'X-Forwarded-For': '203.0.113.13' },
    });
    assert.equal(traversalAttempt.status, 403, 'Path traversal probe must be blocked (403)');
    console.log('[OK] 4. XSS, Prototype Pollution & Path Traversal attacks blocked (403)');

    // 5. Progressive Brute-Force Account Lockout (423 Locked) + Admin Unlock
    const usersRes = await req('/api/users', { token: adminToken });
    const pa2User = usersRes.json.users.find((u) => u.email === 'pa2.demo@embu.ksg.ac.ke');
    assert.ok(pa2User, 'Seeded pa2.demo@embu.ksg.ac.ke must exist');
    pa2UserId = pa2User.id;
    await req('/api/security/unlock-user', { method: 'POST', token: adminToken, body: { user_id: pa2UserId } });

    for (let i = 1; i <= 4; i++) {
      const fail = await login('pa2.demo@embu.ksg.ac.ke', `WrongPass#${i}`, { 'X-Forwarded-For': '203.0.113.14' });
      assert.equal(fail.status, 401, `Attempt ${i} should return 401, got ${fail.status}`);
    }
    const fifthFail = await login('pa2.demo@embu.ksg.ac.ke', 'WrongPass#5', { 'X-Forwarded-For': '203.0.113.14' });
    assert.equal(fifthFail.status, 423, `5th consecutive failure must lock account (423), got ${fifthFail.status}`);
    assert.equal(fifthFail.json.code, 'ACCOUNT_LOCKED');

    // Even the REAL password must be blocked while locked!
    const lockedRealLogin = await login('pa2.demo@embu.ksg.ac.ke', DEMO_PASS, { 'X-Forwarded-For': '203.0.113.14' });
    assert.equal(lockedRealLogin.status, 423, 'Locked account must reject even valid credentials until unlocked or expiry');

    // Admin unlocks account -> login succeeds again!
    const unlockRes = await req('/api/security/unlock-user', { method: 'POST', token: adminToken, body: { user_id: pa2UserId } });
    assert.equal(unlockRes.status, 200);
    const pa2Restored = await login('pa2.demo@embu.ksg.ac.ke', DEMO_PASS);
    assert.equal(pa2Restored.status, 200, 'Unlocked user must be able to authenticate again');
    console.log('[OK] 5. Brute-force account lockout (423 ACCOUNT_LOCKED after 5 fails) & Admin unlock verified');

    // 6. Hijacked Account Self-Protection (Auto-Containment after 5 privilege escalation probes)
    const hijackEmail = `hijack.drill.${Date.now()}@participants.ksg.ac.ke`;
    const createdTemp = await req('/api/users', {
      method: 'POST',
      token: adminToken,
      body: {
        full_name: 'Compromised Session Drill Account',
        email: hijackEmail,
        role_code: 'participant',
        password: 'DrillUser@2026!',
      },
    });
    assert.equal(createdTemp.status, 201, `Failed creating temp drill account: ${JSON.stringify(createdTemp.json)}`);
    const hijackLogin = await login(hijackEmail, 'DrillUser@2026!');
    assert.equal(hijackLogin.status, 200);
    const hijackToken = hijackLogin.json.token;

    for (let i = 1; i <= 5; i++) {
      const probe = await req('/api/security/status', { token: hijackToken });
      assert.equal(probe.status, 403, `Unauthorized SOC probe #${i} must be 403`);
    }
    // After 5 privilege escalation attempts, token MUST be immediately auto-revoked and account suspended!
    const postContainMe = await req('/api/auth/me', { token: hijackToken });
    assert.equal(postContainMe.status, 401, 'Auto-contained hijacked token MUST immediately return 401 Unauthorized');
    const postContainLogin = await login(hijackEmail, 'DrillUser@2026!');
    assert.equal(postContainLogin.status, 403, 'Auto-contained account MUST reject new logins (403 suspended)');
    console.log('[OK] 6. Hijacked account privilege-escalation auto-containment verified (auto-suspended + sessions revoked)');

    // 7. Admin SOC Dashboard Status + Cryptographic Audit Hash-Chain & Certificate Integrity Check
    const socStatus = await req('/api/security/status', { token: adminToken });
    assert.equal(socStatus.status, 200);
    assert.ok(socStatus.json.blocked_ips.some((b) => b.ip_address === '203.0.113.10'), 'SOC must list auto-quarantined attacker IP');
    assert.ok(socStatus.json.recent_incidents.length >= 4, 'SOC must record blocked security incidents');
    assert.equal(socStatus.json.audit_integrity.chain_valid, true, 'Audit SHA-256 hash chain must verify valid');

    const integrity = await req('/api/security/integrity', { token: adminToken });
    assert.equal(integrity.status, 200);
    assert.equal(integrity.json.audit_integrity.chain_valid, true, 'Full integrity audit must pass audit hash chain');
    assert.equal(integrity.json.certificates_integrity.tampered_or_invalid, 0, 'Zero signed certificates may show tampering');
    console.log(
      `[OK] 7. Admin SOC telemetry & cryptographic audit verified (${integrity.json.audit_integrity.checked_entries} hash-chained logs, ${integrity.json.certificates_integrity.verified} signed certs intact)`
    );

    // 8. Emergency Lockdown Circuit Breaker + Edge-Cached Public Verification (ETag / 304)
    const lockOn = await req('/api/security/lockdown', {
      method: 'POST',
      token: adminToken,
      body: { enabled: true, reason: 'Automated self-defense penetration drill' },
    });
    assert.equal(lockOn.status, 200);
    assert.equal(lockOn.json.defense_state.lockdown_enabled, true);

    const dirLogin = await login('director.demo@embu.ksg.ac.ke');
    assert.equal(dirLogin.status, 200);
    const blockedSign = await req('/api/director/decide', {
      method: 'POST',
      token: dirLogin.json.token,
      body: { certificate_ids: ['dummy'], action: 'approve' },
    });
    assert.equal(blockedSign.status, 503, `Signing MUST freeze (503) during Emergency Lockdown, got ${blockedSign.status}`);
    assert.equal(blockedSign.json.code, 'EMERGENCY_LOCKDOWN');

    // Public verification MUST stay online & serve Edge CDN + ETag headers for 1M+ concurrent scans!
    const pubVerify = await req('/api/public/verify/KSG-EMB-SLDP-2026-00001');
    assert.equal(pubVerify.status, 200, 'Public verification MUST remain available during Emergency Lockdown');
    assert.equal(pubVerify.json.is_valid, true);
    assert.ok(pubVerify.headers.get('cdn-cache-control')?.includes('s-maxage=3600'), 'Valid certificate verification must set CDN s-maxage=3600');
    const etag = pubVerify.headers.get('etag');
    assert.ok(etag, 'Valid certificate verification must include ETag header');

    const notModified = await req('/api/public/verify/KSG-EMB-SLDP-2026-00001', {
      extraHeaders: { 'If-None-Match': etag },
    });
    assert.equal(notModified.status, 304, 'Matching If-None-Match must return 304 Not Modified');

    // Lift Lockdown
    const lockOff = await req('/api/security/lockdown', {
      method: 'POST',
      token: adminToken,
      body: { enabled: false, reason: 'Drill completed' },
    });
    assert.equal(lockOff.status, 200);
    assert.equal(lockOff.json.defense_state.lockdown_enabled, false);
    console.log('[OK] 8. Emergency Lockdown circuit breaker (503 writes) + Edge CDN s-maxage=3600 & ETag 304 verified');

    // 9. Global Session Epoch Revocation Kill-Switch
    const lecLogin = await login('lecturer1.demo@embu.ksg.ac.ke');
    assert.equal(lecLogin.status, 200);
    const lecOldToken = lecLogin.json.token;
    const oldAdminToken = adminToken;

    const revokeRes = await req('/api/security/revoke-all-sessions', { method: 'POST', token: adminToken });
    assert.equal(revokeRes.status, 200);
    assert.ok(revokeRes.json.fresh_admin_token, 'Global revocation must issue fresh_admin_token in new epoch');
    adminToken = revokeRes.json.fresh_admin_token;

    const lecAfterRevoke = await req('/api/auth/me', { token: lecOldToken });
    assert.equal(lecAfterRevoke.status, 401, 'Prior Lecturer session token MUST be invalidated immediately (401)');

    const oldAdminAfterRevoke = await req('/api/auth/me', { token: oldAdminToken });
    assert.equal(oldAdminAfterRevoke.status, 401, 'Prior Admin session token MUST be invalidated immediately (401)');

    const freshAdminMe = await req('/api/auth/me', { token: adminToken });
    assert.equal(freshAdminMe.status, 200, 'New-epoch Admin session token must work seamlessly');
    console.log(`[OK] 9. Global Session Epoch Revocation verified (new epoch #${revokeRes.json.session_epoch}; prior tokens 401)`);

    console.log('\n=== ALL KSG SECURITY, SELF-PROTECTION & 1M-SCALE CACHE ASSERTIONS PASSED ===');
  } finally {
    if (adminToken) {
      await req('/api/security/lockdown', { method: 'POST', token: adminToken, body: { enabled: false, reason: 'Cleanup' } }).catch(() => {});
      for (const ip of TEST_ATTACKER_IPS) {
        await req('/api/security/unblock-ip', { method: 'POST', token: adminToken, body: { ip_address: ip } }).catch(() => {});
      }
      if (pa2UserId) {
        await req('/api/security/unlock-user', { method: 'POST', token: adminToken, body: { user_id: pa2UserId } }).catch(() => {});
      }
    }
  }
}

main().catch((err) => {
  console.error('\n[SECURITY TEST FAILED]', err);
  process.exit(1);
});
