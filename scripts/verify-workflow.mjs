// ============================================================================
// END-TO-END WORKFLOW & SECURITY VERIFICATION SUITE
// Tests all 10 certificate workflow steps, RBAC boundaries, eligibility blocks,
// real PKCS#7 PDF signing, download locks, and zero-PII public verification.
// ============================================================================

import assert from 'node:assert/strict';

const BASE = process.env.API_BASE || 'http://127.0.0.1:4000';
const DEMO_PASS = 'KsgPilot@2026!';

async function req(path, { method = 'GET', token = null, body = null } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf')) {
    return { status: res.status, buffer: Buffer.from(await res.arrayBuffer()) };
  }
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

async function login(identifier) {
  const r = await req('/api/auth/login', { method: 'POST', body: { identifier, password: DEMO_PASS } });
  assert.equal(r.status, 200, `Login failed for ${identifier}: ${JSON.stringify(r.json)}`);
  return r.json;
}

async function main() {
  console.log('=== KSG EMBU CAMPUS CERTIFICATE SYSTEM — END-TO-END VERIFICATION ===\n');

  // 1. Login across Campus, Admin & Lower Kabete HQ roles
  const admin = await login('admin.demo@embu.ksg.ac.ke');
  const pa = await login('pa.demo@embu.ksg.ac.ke');
  const pa2 = await login('pa2.demo@embu.ksg.ac.ke');
  const lec1 = await login('lecturer1.demo@embu.ksg.ac.ke');
  const lec2 = await login('lecturer2.demo@embu.ksg.ac.ke');
  const fin = await login('finance.demo@embu.ksg.ac.ke');
  const ict = await login('ict.demo@embu.ksg.ac.ke');
  const dir = await login('director.demo@embu.ksg.ac.ke');
  const lkHead = await login('lk.head.demo@ksg.ac.ke');
  const sdaa = await login('sdaa.demo@ksg.ac.ke');
  const dg = await login('dg.demo@ksg.ac.ke');
  console.log('[OK] 1. Authenticated Admin, Embu Campus (2 PAs, 2 Lecturers) & Lower Kabete HQ role portals');

  // 1b. System Admin Class, Program Assistant & Lecturer Assignment Verification (Strict Class-Level Scoping)
  const progsRes = await req('/api/programmes', { token: pa.token });
  const sldp = progsRes.json.programmes.find((p) => p.code === 'SLDP-2026');
  assert.ok(sldp, 'SLDP-2026 programme must exist');

  const classesRes = await req('/api/classes', { token: admin.token });
  assert.equal(classesRes.status, 200);
  const sldpClassA = classesRes.json.classes.find((c) => c.code === 'SLDP-2026-A');
  const sldpClassB = classesRes.json.classes.find((c) => c.code === 'SLDP-2026-B');
  assert.ok(sldpClassA && sldpClassB, 'Seeded SLDP-2026-A and SLDP-2026-B classes must exist');

  // Non-admin must NOT create classes or assign PAs/Lecturers
  const paClassAttempt = await req('/api/classes', {
    method: 'POST',
    token: pa.token,
    body: { programme_id: sldp.id, code: 'UNAUTH-CLS', name: 'Unauthorized Class' },
  });
  assert.equal(paClassAttempt.status, 403, 'Only System Admin may create training classes');

  // Verify PA 2 (assigned ONLY to SLDP-2026-B) sees only SLDP-2026-B and is BLOCKED (403) from registering into SLDP-2026-A!
  const pa2Classes = await req('/api/classes?active_only=1&assigned_to_me=1', { token: pa2.token });
  assert.ok(pa2Classes.json.classes.some((c) => c.id === sldpClassB.id), 'PA 2 must see their assigned SLDP-2026-B class');
  assert.ok(!pa2Classes.json.classes.some((c) => c.id === sldpClassA.id), 'PA 2 must NOT see unassigned SLDP-2026-A class');

  const pa2BlockedReg = await req('/api/participants', {
    method: 'POST',
    token: pa2.token,
    body: {
      full_name: 'Unauthorized Class A Attempt [E2E]',
      registration_number: `KSG/EMB/2026/UNAUTH-${Date.now().toString().slice(-4)}`,
      email: `unauth.${Date.now()}@participants.ksg.ac.ke`,
      phone: '+254799000999',
      programme_id: sldp.id,
      class_id: sldpClassA.id,
      training_start_date: '2026-11-01',
      training_completion_date: '2026-12-10',
      create_portal_account: false,
    },
  });
  assert.equal(pa2BlockedReg.status, 403, 'PA 2 must NOT register a participant into unassigned class SLDP-2026-A');

  // System Admin creates a brand-new SLDP class and initially assigns ONLY Lecturer 2 (no PA yet!)
  const customClassCode = `SLDP-E2E-${Date.now().toString().slice(-4)}`;
  const newClassRes = await req('/api/classes', {
    method: 'POST',
    token: admin.token,
    body: {
      programme_id: sldp.id,
      code: customClassCode,
      name: `SLDP Dynamic Class ${customClassCode}`,
      room_or_venue: 'Admin Test Hall',
      training_start_date: '2026-11-01',
      training_completion_date: '2026-12-10',
      lecturer_user_ids: [lec2.user.id],
    },
  });
  assert.equal(newClassRes.status, 201, `Admin class creation failed: ${JSON.stringify(newClassRes.json)}`);
  const customClassId = newClassRes.json.id;

  const clsReg = `KSG/EMB/2026/CLS-${Date.now().toString().slice(-4)}`;
  const clsPartPayload = {
    full_name: 'Class Scope Test Participant [E2E]',
    registration_number: clsReg,
    email: `cls.${Date.now()}@participants.ksg.ac.ke`,
    phone: '+254799223344',
    programme_id: sldp.id,
    class_id: customClassId,
    training_start_date: '2026-11-01',
    training_completion_date: '2026-12-10',
    create_portal_account: false,
  };

  // Before Admin assigns PA 1 to this class, PA 1 MUST be blocked (403)!
  const pa1BeforeAssign = await req('/api/participants', { method: 'POST', token: pa.token, body: clsPartPayload });
  assert.equal(pa1BeforeAssign.status, 403, 'PA 1 must NOT register into a new class before System Admin assigns them to it');

  // System Admin assigns PA 1 to the new class -> PA 1 can now register into it (201)!
  const assignPaRes = await req(`/api/classes/${customClassId}/program-assistants`, {
    method: 'PUT',
    token: admin.token,
    body: { pa_user_ids: [pa.user.id] },
  });
  assert.equal(assignPaRes.status, 200);
  assert.equal(assignPaRes.json.assigned_count, 1);

  const clsPartRes = await req('/api/participants', { method: 'POST', token: pa.token, body: clsPartPayload });
  assert.equal(clsPartRes.status, 201, `PA 1 registration after class assignment failed: ${JSON.stringify(clsPartRes.json)}`);
  const clsEnrolId = clsPartRes.json.enrolment_id;

  const lec1Blocked = await req(`/api/academic-clearances/${clsEnrolId}`, {
    method: 'PATCH',
    token: lec1.token,
    body: { attended_training: true, completed_course: true, fulfilled_requirements: true, status: 'Approved' },
  });
  assert.equal(lec1Blocked.status, 403, 'Lecturer 1 must NOT approve a participant in a class assigned only to Lecturer 2');

  const lec1List = await req(`/api/academic-clearances?class_id=${customClassId}`, { token: lec1.token });
  assert.equal(lec1List.json.clearances.length, 0, 'Unassigned Lecturer must not see participants from another class');

  const lec2ClassList = await req(`/api/academic-clearances?class_id=${customClassId}`, { token: lec2.token });
  assert.ok(lec2ClassList.json.clearances.some((c) => c.enrolment_id === clsEnrolId), 'Assigned Lecturer 2 must see participant registered in their assigned class');

  const lec2ClassOk = await req(`/api/academic-clearances/${clsEnrolId}`, {
    method: 'PATCH',
    token: lec2.token,
    body: { attended_training: true, completed_course: true, fulfilled_requirements: true, status: 'Approved', comments: 'Approved by assigned class lecturer.' },
  });
  assert.equal(lec2ClassOk.status, 200, `Assigned class lecturer approval failed: ${JSON.stringify(lec2ClassOk.json)}`);
  console.log(`[OK] 1b. System Admin created class ${customClassCode}, enforced PA assignment (403 before / 201 after) & Lecturer isolation (Lec1 403 / Lec2 200)`);

  // 2. Program Assistant registers a brand-new participant into SLDP-2026-A with AUTOMATIC class-based Registration/Admission Number!
  const previewRegRes = await req(
    `/api/participants/next-registration-number?class_id=${encodeURIComponent(sldpClassA.id)}&programme_id=${encodeURIComponent(sldp.id)}`,
    { token: pa.token }
  );
  assert.equal(previewRegRes.status, 200);
  assert.ok(
    previewRegRes.json.registration_number.startsWith('KSG/EMB/SLDP-2026-A/'),
    `Auto registration number must follow class format KSG/EMB/SLDP-2026-A/NNN, got ${previewRegRes.json.registration_number}`
  );

  const email = `e2e.${Date.now()}@participants.ksg.ac.ke`;
  const createRes = await req('/api/participants', {
    method: 'POST',
    token: pa.token,
    body: {
      full_name: 'Dr. Catherine Wanjira Muriithi [E2E]',
      auto_generate_registration_number: true,
      national_id: 'SENSITIVE-NID-99887766',
      email,
      phone: '+254799001122',
      programme_id: sldp.id,
      class_id: sldpClassA.id,
      organization: 'Embu County Referral Hospital',
      gender: 'Female',
      training_start_date: '2026-10-01',
      training_completion_date: '2026-11-12',
      create_portal_account: true,
    },
  });
  assert.equal(createRes.status, 201, `Participant creation failed: ${JSON.stringify(createRes.json)}`);
  const uniqueReg = createRes.json.registration_number;
  assert.ok(uniqueReg && uniqueReg.startsWith('KSG/EMB/SLDP-2026-A/'), `Expected auto-generated class reg no, got ${uniqueReg}`);
  const enrolId = createRes.json.enrolment_id;
  const portalAccount = createRes.json.portal_account;
  assert.ok(portalAccount?.created && portalAccount?.temporary_password, 'PA registration MUST auto-provision Student Portal account + temporary password');
  assert.equal(portalAccount.registration_number, uniqueReg);

  // Verify next preview incremented sequentially by +1!
  const nextPreviewRes = await req(
    `/api/participants/next-registration-number?class_id=${encodeURIComponent(sldpClassA.id)}&programme_id=${encodeURIComponent(sldp.id)}`,
    { token: pa.token }
  );
  assert.equal(nextPreviewRes.json.sequence, previewRegRes.json.sequence + 1, 'Class registration sequence must increment by 1');

  // Verify newly registered participant can IMMEDIATELY log into Student Portal using Registration Number OR Email!
  const partLoginByReg = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: uniqueReg, password: portalAccount.temporary_password },
  });
  assert.equal(partLoginByReg.status, 200, 'Participant must be able to login immediately using Registration Number');
  assert.equal(partLoginByReg.json.user.role, 'participant');

  const partLoginByEmail = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: email, password: portalAccount.temporary_password },
  });
  assert.equal(partLoginByEmail.status, 200, 'Participant must be able to login immediately using Email');
  const participantToken = partLoginByEmail.json.token;

  // Verify participant sees ONLY their own enrolment in Student Portal
  const ownPartData = await req('/api/participants', { token: participantToken });
  assert.equal(ownPartData.status, 200);
  assert.equal(ownPartData.json.participants.length, 1);
  assert.equal(ownPartData.json.participants[0].registration_number, uniqueReg);
  console.log(`[OK] 2. Program Assistant registered ${uniqueReg} & auto-provisioned Student Portal login (verified login by Reg No & Email)`);

  // 2b. Verify PA can also provision Student Portal login for an existing participant without one (KSG/EMB/2026/003)
  const existingList = await req('/api/participants?search=KSG%2FEMB%2F2026%2F003', { token: pa.token });
  const faith = existingList.json.participants[0];
  assert.ok(faith, 'Seeded participant KSG/EMB/2026/003 should exist');
  const provExisting = await req(`/api/participants/${faith.id}/provision-portal`, {
    method: 'POST',
    token: pa.token,
    body: { reset_password: true },
  });
  assert.equal(provExisting.status, 200);
  assert.ok(provExisting.json.portal_account.temporary_password);
  const faithLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: faith.registration_number, password: provExisting.json.portal_account.temporary_password },
  });
  assert.equal(faithLogin.status, 200, 'Existing participant provisioned by PA must be able to log into Student Portal');
  console.log(`[OK] 2b. Program Assistant provisioned Student Portal login for existing participant ${faith.registration_number}`);

  // 2c. Verify Bulk Upload auto-generates class-based Registration Numbers when blank, auto-provisions Student Portal accounts & enforces PA assigned class scope
  const bulkEmail = `bulk.${Date.now()}@participants.ksg.ac.ke`;
  const bulkRes = await req('/api/participants/bulk', {
    method: 'POST',
    token: pa.token,
    body: {
      create_portal_accounts: true,
      rows: [
        {
          full_name: 'Bulk Portal Test Participant [E2E]',
          registration_number: '',
          email: bulkEmail,
          phone: '+254799112233',
          programme_code: 'SLDP-2026',
          class_code: 'SLDP-2026-A',
          training_start_date: '2026-10-01',
          training_completion_date: '2026-11-12',
        },
        {
          full_name: 'Bulk Blocked Unassigned Class [E2E]',
          registration_number: '',
          email: `blkno.${Date.now()}@participants.ksg.ac.ke`,
          phone: '+254799112244',
          programme_code: 'SLDP-2026',
          class_code: 'SLDP-2026-B',
          training_start_date: '2026-11-02',
          training_completion_date: '2026-12-11',
        },
      ],
    },
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.json.imported_count, 1, 'Bulk upload must import the assigned class row only');
  assert.equal(bulkRes.json.error_count, 1, 'Bulk upload must reject the unassigned class SLDP-2026-B row for PA 1');
  const bulkReg = bulkRes.json.created[0].registration_number;
  assert.ok(bulkReg && bulkReg.startsWith('KSG/EMB/SLDP-2026-A/'), `Bulk row with blank reg no must auto-generate class reg no, got ${bulkReg}`);
  assert.ok(bulkRes.json.created[0].temporary_password, 'Bulk upload must generate Student Portal password');
  const bulkLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { identifier: bulkReg, password: bulkRes.json.created[0].temporary_password },
  });
  assert.equal(bulkLogin.status, 200, 'Bulk-uploaded participant must be able to log into Student Portal immediately');
  console.log(`[OK] 2c. PA bulk upload auto-generated ${bulkReg} in assigned SLDP-2026-A & blocked unassigned SLDP-2026-B`);

  // 3. Duplicate registration MUST be blocked
  const dupRes = await req('/api/participants', {
    method: 'POST',
    token: pa.token,
    body: {
      full_name: 'Duplicate Test',
      registration_number: uniqueReg,
      email: 'dup@test.ke',
      phone: '+254700000000',
      programme_id: sldp.id,
      class_id: sldpClassA.id,
      training_start_date: '2026-10-01',
      training_completion_date: '2026-11-12',
    },
  });
  assert.equal(dupRes.status, 409, 'Duplicate registration number should return 409');
  console.log('[OK] 3. Duplicate participant registration blocked (409)');

  // 4. Separation of duties checks: PA cannot approve academic/financial clearance
  const paAcadAttempt = await req(`/api/academic-clearances/${enrolId}`, {
    method: 'PATCH',
    token: pa.token,
    body: { attended_training: true, completed_course: true, fulfilled_requirements: true, status: 'Approved' },
  });
  assert.equal(paAcadAttempt.status, 403, 'Program Assistant must NOT approve academic clearance');

  // Lecturer 2 (PFM/M&E) must NOT approve SLDP participant (assigned only to Lecturer 1!)
  const lec2Attempt = await req(`/api/academic-clearances/${enrolId}`, {
    method: 'PATCH',
    token: lec2.token,
    body: { attended_training: true, completed_course: true, fulfilled_requirements: true, status: 'Approved' },
  });
  assert.equal(lec2Attempt.status, 403, 'Unassigned Lecturer must NOT approve academic clearance');
  console.log('[OK] 4. Role & Lecturer-programme scope isolation verified (403)');

  // 5. ICT generation MUST be blocked while clearances are pending
  const blockedGen = await req('/api/certificates/generate', {
    method: 'POST',
    token: ict.token,
    body: { enrolment_id: enrolId, generation_mode: 'automatic' },
  });
  assert.equal(blockedGen.json.results[0].ok, false, 'Certificate generation must be blocked before approvals');
  console.log('[OK] 5. ICT certificate generation blocked prior to clearances:', blockedGen.json.results[0].error);

  // 6. Lecturer 1 approves academic clearance
  const lec1Ok = await req(`/api/academic-clearances/${enrolId}`, {
    method: 'PATCH',
    token: lec1.token,
    body: {
      attended_training: true,
      completed_course: true,
      fulfilled_requirements: true,
      status: 'Approved',
      comments: '100% attendance and distinction on capstone project.',
    },
  });
  assert.equal(lec1Ok.status, 200, `Lecturer 1 approval failed: ${JSON.stringify(lec1Ok.json)}`);
  console.log('[OK] 6. Lecturer 1 approved Academic Clearance');

  // 7. Finance records partial payment -> Finance approval MUST be blocked until fully paid!
  const partPay = await req(`/api/financial-clearances/${enrolId}/payments`, {
    method: 'POST',
    token: fin.token,
    body: {
      payment_reference: `ECIT-E2E-P1-${Date.now()}`,
      payment_date: '2026-10-05',
      amount_paid: 45000,
      payment_method: 'eCitizen',
      remarks: 'Instalment 1',
    },
  });
  assert.equal(partPay.status, 201);
  assert.equal(partPay.json.outstanding_balance, 100000, 'Outstanding balance must equal Total Fees - Amount Paid');

  const blockedFin = await req(`/api/financial-clearances/${enrolId}/decision`, {
    method: 'PATCH',
    token: fin.token,
    body: { status: 'Approved' },
  });
  assert.equal(blockedFin.status, 400, 'Finance clearance must block approval when balance remains unpaid');

  // Finance records remaining KES 100,000 -> balance becomes 0 -> approves financial clearance!
  const fullPay = await req(`/api/financial-clearances/${enrolId}/payments`, {
    method: 'POST',
    token: fin.token,
    body: {
      payment_reference: `ECIT-E2E-P2-${Date.now()}`,
      payment_date: '2026-10-12',
      amount_paid: 100000,
      payment_method: 'EFT',
      remarks: 'Final balance settlement',
    },
  });
  assert.equal(fullPay.json.outstanding_balance, 0);

  const finOk = await req(`/api/financial-clearances/${enrolId}/decision`, {
    method: 'PATCH',
    token: fin.token,
    body: { status: 'Approved', comments: 'Full KES 145,000 verified.' },
  });
  assert.equal(finOk.status, 200);
  console.log('[OK] 7. Finance partial-block, balance auto-calc, and full clearance approval verified');

  // 8. ICT generates draft certificate, then verifies ICT CANNOT sign it, then submits to Director
  const genOk = await req('/api/certificates/generate', {
    method: 'POST',
    token: ict.token,
    body: { enrolment_id: enrolId, generation_mode: 'automatic', submit_to_director: false },
  });
  assert.equal(genOk.json.results[0].ok, true);
  const certId = genOk.json.results[0].certificate_id;
  const serial = genOk.json.results[0].serial_number;

  // ICT attempt to sign MUST return 403
  const ictSignAttempt = await req('/api/director/decide', {
    method: 'POST',
    token: ict.token,
    body: { certificate_ids: [certId], action: 'approve' },
  });
  assert.equal(ictSignAttempt.status, 403, 'ICT must NEVER be permitted to authorize Director signature');

  // Draft download MUST be blocked (403)
  const draftDl = await req(`/api/certificates/${certId}/download-pdf`, { token: ict.token });
  assert.equal(draftDl.status, 403, 'Draft certificate PDF download must be blocked');

  // Public verification of Draft MUST return is_valid: false
  const pubDraft = await req(`/api/public/verify/${encodeURIComponent(serial)}`);
  assert.equal(pubDraft.json.is_valid, false, 'Unapproved/Draft certificate must NOT verify as valid');

  // Submit Draft to Director
  const submitRes = await req(`/api/certificates/${certId}/submit`, { method: 'POST', token: ict.token });
  assert.equal(submitRes.status, 200);
  console.log(`[OK] 8. ICT generated ${serial}, verified signing & download locks, and submitted to Director`);

  // 9. Campus Director approves -> forwards to Lower Kabete HQ (still NOT downloadable until HQ dual signing!)
  const campusDirRes = await req('/api/director/decide', {
    method: 'POST',
    token: dir.token,
    body: { certificate_ids: [certId], action: 'approve', comments: 'Approved by Embu Campus Director and forwarded to Lower Kabete HQ.' },
  });
  assert.equal(campusDirRes.status, 200);
  assert.equal(campusDirRes.json.results[0].ok, true);
  assert.equal(campusDirRes.json.results[0].status, 'Awaiting Lower Kabete Verification');

  // Verify strict stage gating & download lock right after Campus Director approval
  const dlAfterCampus = await req(`/api/certificates/${certId}/download-pdf`, { token: participantToken });
  assert.equal(dlAfterCampus.status, 403, 'Participant MUST NOT download before Lower Kabete HQ dual signing');
  const pubAfterCampus = await req(`/api/public/verify/${encodeURIComponent(serial)}`);
  assert.equal(pubAfterCampus.json.is_valid, false, 'Certificate must NOT verify as valid before Director General final approval');

  // Verify HQ stage-skipping & RBAC blocks
  const earlySdaa = await req('/api/lower-kabete/sdaa/decide', {
    method: 'POST',
    token: sdaa.token,
    body: { certificate_ids: [certId], action: 'approve' },
  });
  assert.equal(earlySdaa.json.results[0].ok, false, 'SDAA must NOT bypass Lower Kabete Certificate Head verification');

  const earlyDg = await req('/api/lower-kabete/dg/decide', {
    method: 'POST',
    token: dg.token,
    body: { certificate_ids: [certId], action: 'approve' },
  });
  assert.equal(earlyDg.json.results[0].ok, false, 'Director General must NOT bypass LK Head and SDAA approval');

  const headAttemptDg = await req('/api/lower-kabete/dg/decide', {
    method: 'POST',
    token: lkHead.token,
    body: { certificate_ids: [certId], action: 'approve' },
  });
  assert.equal(headAttemptDg.status, 403, 'LK Certificate Head must NEVER invoke Director General signing');
  console.log(`[OK] 9. Campus Director approved ${serial} -> forwarded to Lower Kabete HQ (stage-skip & download locks verified)`);

  // 10. Lower Kabete HQ Stage 1: Head of Certificate Production checks cross-campus overview & forwards to SDAA
  const hqOverview = await req('/api/lower-kabete/overview', { token: lkHead.token });
  assert.equal(hqOverview.status, 200);
  assert.ok(hqOverview.json.campus_breakdown.length >= 2, 'Lower Kabete HQ overview must aggregate multiple KSG campuses');
  const foundInHq = hqOverview.json.certificates.some((c) => c.id === certId);
  assert.ok(foundInHq, 'Embu Campus approved certificate must appear in Lower Kabete Head queue');

  const headForward = await req('/api/lower-kabete/head/decide', {
    method: 'POST',
    token: lkHead.token,
    body: { certificate_ids: [certId], action: 'approve', comments: 'Verified Embu Campus submission for SDAA approval.' },
  });
  assert.equal(headForward.status, 200);
  assert.equal(headForward.json.results[0].ok, true);
  assert.equal(headForward.json.results[0].status, 'Awaiting Senior Director Academic Affairs');
  console.log(`[OK] 10. Lower Kabete Certificate Head verified ${serial} & forwarded to Senior Director, Academic Affairs`);

  // 11. Lower Kabete HQ Stage 2: Senior Director, Academic Affairs approves & applies SDAA signature -> forwards to Director General
  const sdaaApprove = await req('/api/lower-kabete/sdaa/decide', {
    method: 'POST',
    token: sdaa.token,
    body: { certificate_ids: [certId], action: 'approve', comments: 'Approved & SDAA signature applied.' },
  });
  assert.equal(sdaaApprove.status, 200);
  assert.equal(sdaaApprove.json.results[0].ok, true);
  assert.equal(sdaaApprove.json.results[0].status, 'Awaiting Director General Approval');

  // Verify STILL locked from participant download until Director General gives final approval!
  const dlAfterSdaa = await req(`/api/certificates/${certId}/download-pdf`, { token: participantToken });
  assert.equal(dlAfterSdaa.status, 403, 'Certificate must remain locked after SDAA signature until Director General approves');
  const sdaaAttemptDg = await req('/api/lower-kabete/dg/decide', {
    method: 'POST',
    token: sdaa.token,
    body: { certificate_ids: [certId], action: 'approve' },
  });
  assert.equal(sdaaAttemptDg.status, 403, 'SDAA must NOT authorize Director General final signature');
  console.log(`[OK] 11. Senior Director, Academic Affairs approved & signed ${serial} -> forwarded to Director General (download still locked)`);

  // 12. Lower Kabete HQ Stage 3: Director General gives FINAL approval -> dual-signed PDF (SDAA + DG) + PKCS#7 -> released to Participant Portal!
  const dgApprove = await req('/api/lower-kabete/dg/decide', {
    method: 'POST',
    token: dg.token,
    body: { certificate_ids: [certId], action: 'approve', comments: 'Final approval granted by Director General.' },
  });
  assert.equal(dgApprove.status, 200);
  assert.equal(dgApprove.json.results[0].ok, true);
  assert.equal(dgApprove.json.results[0].status, 'Certificate Available for Download');
  assert.ok(dgApprove.json.results[0].pdf_sha256_hash, 'Cryptographic PDF SHA-256 hash must be produced');
  console.log(`[OK] 12. Director General gave final approval & dual-signed ${serial} (SHA-256: ${dgApprove.json.results[0].pdf_sha256_hash.slice(0, 16)}...)`);

  // 13. Participant downloads dual-signed PDF from Student Portal, and Public Verification returns BOTH HQ signatures & zero PII!
  const dlPdf = await req(`/api/certificates/${certId}/download-pdf`, { token: participantToken });
  assert.equal(dlPdf.status, 200);
  assert.equal(dlPdf.buffer.slice(0, 5).toString('ascii'), '%PDF-', 'Downloaded file must be a valid PDF');

  // Public verification by serial
  const pubValid = await req(`/api/public/verify/${encodeURIComponent(serial)}?via=qr`);
  assert.equal(pubValid.json.is_valid, true);
  assert.equal(pubValid.json.participant_name, 'Dr. Catherine Wanjira Muriithi [E2E]');
  assert.ok(pubValid.json.sdaa_name, 'Public verification must display Senior Director Academic Affairs signatory');
  assert.ok(pubValid.json.dg_name, 'Public verification must display Director General signatory');
  assert.equal(pubValid.json.national_id, undefined, 'Public verification MUST NEVER leak National ID');
  assert.equal(pubValid.json.phone, undefined, 'Public verification MUST NEVER leak phone');
  assert.equal(pubValid.json.total_programme_fees, undefined, 'Public verification MUST NEVER leak payment info');

  // Public cryptographic PDF SHA-256 integrity verification (original passes, tampered fails!)
  const pdfOk = await req('/api/public/verify-pdf', {
    method: 'POST',
    body: { serial_number: serial, pdf_base64: dlPdf.buffer.toString('base64') },
  });
  assert.equal(pdfOk.json.pdf_hash_verified, true, 'Original dual-signed PDF must verify cryptographically');

  const tampered = Buffer.concat([dlPdf.buffer, Buffer.from('TAMPERED')]);
  const pdfBad = await req('/api/public/verify-pdf', {
    method: 'POST',
    body: { serial_number: serial, pdf_base64: tampered.toString('base64') },
  });
  assert.equal(pdfBad.json.pdf_hash_verified, false, 'Tampered PDF MUST fail cryptographic SHA-256 check');

  console.log(`[OK] 13. Participant downloaded dual-signed PDF (SDAA: ${pubValid.json.sdaa_name} & DG: ${pubValid.json.dg_name}) & public QR + SHA-256 checks passed!`);
  console.log('\n=== ALL MULTI-CAMPUS TO LOWER KABETE HQ WORKFLOW & SECURITY ASSERTIONS PASSED ===');
}

main().catch((err) => {
  console.error('\n[FAILED]', err);
  process.exit(1);
});
