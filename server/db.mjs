// ============================================================================
// KSG LOCAL PILOT DATABASE (Node 24 built-in node:sqlite)
// Exact 20-table relational model matching Supabase PostgreSQL migrations,
// seeded with clearly marked Kenya School of Government – Embu Campus pilot data.
// ============================================================================

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import {
  buildCertificatePdf,
  ensureDemoDirectorSignaturePng,
  getCertificateFilePath,
  getSigningIdentitySummaryFast,
} from './crypto-pdf.mjs';
import { initSecurityTables, computeAuditHash } from './security.mjs';

// Precomputed scryptSync hash for the pilot demonstration password ('KsgPilot@2026!')
// Zero CPU cost on serverless cold start while verifying with full scryptSync + timingSafeEqual at login
export const PILOT_DEMO_PASSWORD_HASH =
  '7a8f2c1e9b4d6035a2c8e4f1903b5d72:e99ace3fde564fd77fe53e22cca3f0b109c287e95c0630402928acd5b0684889c67904ca03ef5515d8e57649f0099e4807c7a5dd779edc0224579c271177802c';

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const DATA_DIR = IS_SERVERLESS
  ? path.join(os.tmpdir(), 'ksg-certificate-system', 'data')
  : path.resolve(process.cwd(), 'server', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const DB_PATH = path.join(DATA_DIR, 'ksg_certificates.db');

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA cache_size = -64000;');
db.exec('PRAGMA temp_store = MEMORY;');
db.exec('PRAGMA busy_timeout = 5000;');

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(derived, 'hex'));
}

export function uuid() {
  return crypto.randomUUID();
}

export function initSchema() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS campuses (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      location TEXT NOT NULL,
      address TEXT,
      phone TEXT,
      email TEXT,
      director_name TEXT,
      director_designation TEXT DEFAULT 'Director, Campus',
      is_active INTEGER NOT NULL DEFAULT 1,
      is_pilot INTEGER NOT NULL DEFAULT 0,
      min_payment_percentage REAL NOT NULL DEFAULT 100.0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      staff_number TEXT UNIQUE,
      national_id TEXT,
      campus_id TEXT REFERENCES campuses(id),
      designation TEXT,
      department TEXT,
      avatar_url TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS roles (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_roles (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_id TEXT NOT NULL REFERENCES roles(id),
      campus_id TEXT REFERENCES campuses(id),
      assigned_by TEXT REFERENCES users(id),
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, role_id, campus_id)
    );

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      registration_number TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      national_id TEXT,
      email TEXT NOT NULL,
      phone TEXT NOT NULL,
      organization TEXT,
      gender TEXT,
      created_by TEXT REFERENCES users(id),
      is_verified INTEGER NOT NULL DEFAULT 0,
      correction_requested INTEGER NOT NULL DEFAULT 0,
      correction_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS programmes (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      code TEXT NOT NULL,
      title TEXT NOT NULL,
      department TEXT NOT NULL,
      certificate_type TEXT NOT NULL DEFAULT 'Certificate of Completion',
      duration_label TEXT NOT NULL,
      default_fee REAL NOT NULL DEFAULT 0,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campus_id, code)
    );

    CREATE TABLE IF NOT EXISTS programme_assistants (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      programme_id TEXT REFERENCES programmes(id),
      department TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS lecturers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      programme_id TEXT NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
      department TEXT,
      specialization TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, programme_id)
    );

    CREATE TABLE IF NOT EXISTS participant_enrolments (
      id TEXT PRIMARY KEY,
      participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      programme_id TEXT NOT NULL REFERENCES programmes(id),
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      training_start_date TEXT NOT NULL,
      training_completion_date TEXT NOT NULL,
      cohort TEXT,
      workflow_status TEXT NOT NULL DEFAULT 'Participant Registered',
      academic_status TEXT NOT NULL DEFAULT 'Pending',
      financial_status TEXT NOT NULL DEFAULT 'Pending',
      registered_by TEXT REFERENCES users(id),
      correction_notes TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(participant_id, programme_id, training_start_date)
    );

    CREATE TABLE IF NOT EXISTS academic_clearances (
      id TEXT PRIMARY KEY,
      enrolment_id TEXT NOT NULL UNIQUE REFERENCES participant_enrolments(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      lecturer_user_id TEXT REFERENCES users(id),
      attended_training INTEGER NOT NULL DEFAULT 0,
      completed_course INTEGER NOT NULL DEFAULT 0,
      fulfilled_requirements INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Pending',
      comments TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS financial_records (
      id TEXT PRIMARY KEY,
      enrolment_id TEXT NOT NULL UNIQUE REFERENCES participant_enrolments(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      total_programme_fees REAL NOT NULL DEFAULT 0,
      total_amount_paid REAL NOT NULL DEFAULT 0,
      outstanding_balance REAL GENERATED ALWAYS AS (total_programme_fees - total_amount_paid) STORED,
      payment_status TEXT NOT NULL DEFAULT 'Pending',
      updated_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS financial_clearances (
      id TEXT PRIMARY KEY,
      enrolment_id TEXT NOT NULL UNIQUE REFERENCES participant_enrolments(id) ON DELETE CASCADE,
      financial_record_id TEXT NOT NULL REFERENCES financial_records(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      finance_user_id TEXT REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'Pending',
      meets_requirement INTEGER NOT NULL DEFAULT 0,
      comments TEXT,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_transactions (
      id TEXT PRIMARY KEY,
      financial_record_id TEXT NOT NULL REFERENCES financial_records(id) ON DELETE CASCADE,
      enrolment_id TEXT NOT NULL REFERENCES participant_enrolments(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      payment_reference TEXT NOT NULL UNIQUE,
      payment_date TEXT NOT NULL,
      amount_paid REAL NOT NULL,
      payment_method TEXT NOT NULL,
      remarks TEXT,
      recorded_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS certificate_templates (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      certificate_type TEXT NOT NULL DEFAULT 'Certificate of Completion',
      header_title TEXT NOT NULL DEFAULT 'KENYA SCHOOL OF GOVERNMENT',
      subtitle TEXT NOT NULL DEFAULT 'Empowering the Public Service',
      body_template TEXT NOT NULL,
      border_style TEXT NOT NULL DEFAULT 'classic-gold',
      primary_color TEXT NOT NULL DEFAULT '#0B2545',
      accent_color TEXT NOT NULL DEFAULT '#B8891E',
      orientation TEXT NOT NULL DEFAULT 'landscape',
      show_qr_code INTEGER NOT NULL DEFAULT 1,
      is_default INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT REFERENCES users(id),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campus_id, code)
    );

    CREATE TABLE IF NOT EXISTS digital_signatures (
      id TEXT PRIMARY KEY,
      director_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      signatory_name TEXT NOT NULL,
      signatory_designation TEXT NOT NULL,
      storage_path TEXT NOT NULL,
      file_mime_type TEXT NOT NULL DEFAULT 'image/png',
      sha256_checksum TEXT NOT NULL,
      x509_subject TEXT,
      x509_fingerprint TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS certificates (
      id TEXT PRIMARY KEY,
      enrolment_id TEXT NOT NULL REFERENCES participant_enrolments(id),
      participant_id TEXT NOT NULL REFERENCES participants(id),
      programme_id TEXT NOT NULL REFERENCES programmes(id),
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      template_id TEXT NOT NULL REFERENCES certificate_templates(id),
      serial_number TEXT NOT NULL UNIQUE,
      verification_code TEXT NOT NULL UNIQUE,
      generation_mode TEXT NOT NULL DEFAULT 'automatic',
      is_replacement INTEGER NOT NULL DEFAULT 0,
      replacement_reason TEXT,
      status TEXT NOT NULL DEFAULT 'Certificate Draft',
      recipient_name TEXT NOT NULL,
      programme_title TEXT NOT NULL,
      training_duration TEXT NOT NULL,
      completion_date TEXT NOT NULL,
      certificate_type TEXT NOT NULL DEFAULT 'Certificate of Completion',
      generated_by TEXT REFERENCES users(id),
      submitted_to_director_at TEXT,
      director_user_id TEXT REFERENCES users(id),
      director_name TEXT,
      director_designation TEXT,
      digital_signature_id TEXT REFERENCES digital_signatures(id),
      rejection_comments TEXT,
      approved_at TEXT,
      signed_at TEXT,
      pdf_storage_path TEXT,
      pdf_sha256_hash TEXT,
      cryptographic_signature TEXT,
      signing_cert_fingerprint TEXT,
      signing_algorithm TEXT,
      signing_cert_subject TEXT,
      download_count INTEGER NOT NULL DEFAULT 0,
      last_downloaded_at TEXT,
      delivered_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS director_approvals (
      id TEXT PRIMARY KEY,
      certificate_id TEXT NOT NULL REFERENCES certificates(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id),
      director_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      comments TEXT,
      digital_signature_id TEXT REFERENCES digital_signatures(id),
      signature_applied INTEGER NOT NULL DEFAULT 0,
      pdf_sha256_hash TEXT,
      cryptographic_signature TEXT,
      acted_at TEXT NOT NULL DEFAULT (datetime('now')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS certificate_verifications (
      id TEXT PRIMARY KEY,
      certificate_id TEXT REFERENCES certificates(id) ON DELETE SET NULL,
      serial_number_queried TEXT NOT NULL,
      verification_result TEXT NOT NULL,
      verified_via TEXT NOT NULL DEFAULT 'serial',
      requester_ip TEXT,
      user_agent TEXT,
      verified_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT REFERENCES campuses(id),
      participant_id TEXT REFERENCES participants(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      event_type TEXT NOT NULL,
      channel TEXT NOT NULL DEFAULT 'in_app',
      delivery_status TEXT NOT NULL DEFAULT 'sent',
      portal_link TEXT,
      recipient_email TEXT,
      recipient_phone TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      read_at TEXT,
      metadata TEXT DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT,
      actor_role TEXT,
      campus_id TEXT REFERENCES campuses(id),
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      old_values TEXT,
      new_values TEXT,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      id TEXT PRIMARY KEY,
      campus_id TEXT REFERENCES campuses(id) ON DELETE CASCADE,
      setting_key TEXT NOT NULL,
      setting_value TEXT NOT NULL DEFAULT '{}',
      description TEXT,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campus_id, setting_key)
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS password_resets (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS training_classes (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
      programme_id TEXT NOT NULL REFERENCES programmes(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      room_or_venue TEXT,
      training_start_date TEXT,
      training_completion_date TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(campus_id, code)
    );

    CREATE TABLE IF NOT EXISTS lecturer_class_assignments (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES training_classes(id) ON DELETE CASCADE,
      lecturer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
      assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, lecturer_user_id)
    );

    CREATE TABLE IF NOT EXISTS pa_class_assignments (
      id TEXT PRIMARY KEY,
      class_id TEXT NOT NULL REFERENCES training_classes(id) ON DELETE CASCADE,
      pa_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campus_id TEXT NOT NULL REFERENCES campuses(id) ON DELETE CASCADE,
      assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(class_id, pa_user_id)
    );
  `);
  initSecurityTables(db);
}

export function recomputeEnrolmentWorkflow(enrolmentId) {
  const ac = db.prepare('SELECT status FROM academic_clearances WHERE enrolment_id = ?').get(enrolmentId);
  const fc = db.prepare('SELECT status FROM financial_clearances WHERE enrolment_id = ?').get(enrolmentId);
  const cert = db
    .prepare('SELECT status FROM certificates WHERE enrolment_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(enrolmentId);

  const acad = ac?.status || 'Pending';
  const fin = fc?.status || 'Pending';

  let nextStatus = 'Awaiting Academic Clearance';
  if (cert) {
    nextStatus = cert.status;
  } else if (acad === 'Rejected') {
    nextStatus = 'Academic Clearance Rejected';
  } else if (fin === 'Rejected') {
    nextStatus = 'Financial Clearance Rejected';
  } else if (acad === 'Approved' && fin === 'Approved') {
    nextStatus = 'Eligible for Certificate Generation';
  } else if (acad === 'Approved' && fin !== 'Approved') {
    nextStatus = 'Awaiting Financial Clearance';
  } else {
    nextStatus = 'Awaiting Academic Clearance';
  }

  db.prepare(
    `UPDATE participant_enrolments
        SET academic_status = ?, financial_status = ?, workflow_status = ?, updated_at = datetime('now')
      WHERE id = ?`
  ).run(acad, fin, nextStatus, enrolmentId);

  return { academic_status: acad, financial_status: fin, workflow_status: nextStatus };
}

export function writeAudit({ actorUserId, actorName, actorRole, campusId, action, entityType, entityId, oldValues, newValues, ip = '127.0.0.1' }) {
  const id = uuid();
  const createdAt = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const newValuesJson = newValues ? JSON.stringify(newValues) : null;
  const oldValuesJson = oldValues ? JSON.stringify(oldValues) : null;
  const lastRow = db
    .prepare('SELECT entry_hash FROM audit_logs WHERE entry_hash IS NOT NULL ORDER BY rowid DESC LIMIT 1')
    .get();
  const prevHash = lastRow?.entry_hash || 'GENESIS_KSG_OCMS_2026';
  const entryHash = computeAuditHash(prevHash, {
    id,
    actorUserId: actorUserId || null,
    action,
    entityType,
    entityId: entityId ? String(entityId) : null,
    newValuesJson,
    createdAt,
  });

  db.prepare(
    `INSERT INTO audit_logs (id, actor_user_id, actor_name, actor_role, campus_id, action, entity_type, entity_id, old_values, new_values, ip_address, prev_hash, entry_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    actorUserId || null,
    actorName || 'System',
    actorRole || 'system',
    campusId || null,
    action,
    entityType,
    entityId ? String(entityId) : null,
    oldValuesJson,
    newValuesJson,
    ip,
    prevHash,
    entryHash,
    createdAt
  );
}

export function createNotification({ userId, campusId, participantId, title, message, eventType, channel = 'email', portalLink = '/', recipientEmail = null, recipientPhone = null }) {
  db.prepare(
    `INSERT INTO notifications (id, user_id, campus_id, participant_id, title, message, event_type, channel, delivery_status, portal_link, recipient_email, recipient_phone)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?)`
  ).run(
    uuid(),
    userId || null,
    campusId || null,
    participantId || null,
    title,
    message,
    eventType,
    channel,
    portalLink,
    recipientEmail,
    recipientPhone
  );
}

export async function seedDatabaseIfEmpty() {
  const existing = db.prepare('SELECT COUNT(*) as c FROM campuses').get();
  if (existing.c > 0) return;

  console.log('[KSG DB] Seeding Embu Campus Pilot demonstration dataset...');
  db.exec('BEGIN;');
  try {

  // 1. Roles
  const roleDefs = [
    ['admin', 'System Administrator', 'Centralized system governance, multi-campus oversight, and audit administration'],
    ['director', 'Campus Director', 'Final approving authority with exclusive digital signature authorization'],
    ['program_assistant', 'Program Assistant', 'Registers participants individually or in bulk and manages corrections'],
    ['lecturer', 'Lecturer', 'Confirms attendance, course completion, and approves academic clearance for assigned programmes'],
    ['finance', 'Finance Officer', 'Manages programme fees, payment transactions, balances, and financial clearance'],
    ['ict', 'ICT Officer', 'Verifies eligibility, manages certificate templates, generates certificates, and submits to Director'],
    ['participant', 'Student / Participant', 'Tracks personal clearance progress and downloads Director-approved signed certificates'],
  ];
  const roleIds = {};
  for (const [code, name, description] of roleDefs) {
    const id = uuid();
    roleIds[code] = id;
    db.prepare('INSERT INTO roles (id, code, name, description) VALUES (?, ?, ?, ?)').run(id, code, name, description);
  }

  // 2. Campuses (Embu active pilot + future expansion campuses)
  const embuId = uuid();
  const kabeteId = uuid();
  const mombasaId = uuid();
  const matugaId = uuid();
  const baringoId = uuid();

  db.prepare(
    `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    embuId, 'KSG-EMB', 'KSG Embu Campus', 'Embu County, Kenya', 'P.O. Box 402 - 60100, Embu',
    '+254 68 2231824', 'embu@ksg.ac.ke', 'Dr. Margaret Wanjiku Njoroge [DEMO]', 'Director, KSG Embu Campus', 1, 1, 100.0
  );
  db.prepare(
    `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    kabeteId, 'KSG-LKB', 'KSG Lower Kabete Campus', 'Nairobi County, Kenya', 'P.O. Box 23030 - 00604, Lower Kabete',
    '+254 20 4015000', 'info@ksg.ac.ke', 'Office of the Director (Phase 2 Expansion)', 'Director, Lower Kabete Campus', 0, 0, 100.0
  );
  db.prepare(
    `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    mombasaId, 'KSG-MBA', 'KSG Mombasa Campus', 'Mombasa County, Kenya', 'P.O. Box 84027 - 80100, Mombasa',
    '+254 41 2312785', 'mombasa@ksg.ac.ke', 'Office of the Director (Phase 2 Expansion)', 'Director, Mombasa Campus', 0, 0, 100.0
  );
  db.prepare(
    `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    matugaId, 'KSG-MTG', 'KSG Matuga Campus', 'Kwale County, Kenya', 'P.O. Box 31 - 80406, Matuga',
    '+254 40 3300047', 'matuga@ksg.ac.ke', 'Office of the Director (Phase 3 Expansion)', 'Director, Matuga Campus', 0, 0, 100.0
  );
  db.prepare(
    `INSERT INTO campuses (id, code, name, location, address, phone, email, director_name, director_designation, is_active, is_pilot, min_payment_percentage)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    baringoId, 'KSG-BRG', 'KSG Baringo Campus', 'Baringo County, Kenya', 'P.O. Box 91 - 30400, Kabarnet',
    '+254 53 22056', 'baringo@ksg.ac.ke', 'Office of the Director (Phase 3 Expansion)', 'Director, Baringo Campus', 0, 0, 100.0
  );

  // 3. Demonstration Users (password: KsgPilot@2026!) — precomputed scrypt hash avoids cold-start CPU spike
  const demoPassHash = PILOT_DEMO_PASSWORD_HASH;
  const usersMap = {};

  function addUser(key, { email, fullName, phone, staffNumber, designation, department, roleCode }) {
    const id = uuid();
    usersMap[key] = { id, email, fullName, roleCode, designation };
    db.prepare(
      `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(id, email, demoPassHash, fullName, phone, staffNumber, embuId, designation, department);
    db.prepare(
      `INSERT INTO user_roles (id, user_id, role_id, campus_id, is_active) VALUES (?, ?, ?, ?, 1)`
    ).run(uuid(), id, roleIds[roleCode], embuId);
    return id;
  }

  addUser('admin', {
    email: 'admin.demo@embu.ksg.ac.ke',
    fullName: 'Samuel Mwangi Kariuki [DEMO]',
    phone: '+254700100001',
    staffNumber: 'KSG-EMB-ADM-001',
    designation: 'Chief Systems Administrator',
    department: 'Corporate ICT & Governance',
    roleCode: 'admin',
  });
  addUser('director', {
    email: 'director.demo@embu.ksg.ac.ke',
    fullName: 'Dr. Margaret Wanjiku Njoroge [DEMO]',
    phone: '+254700100002',
    staffNumber: 'KSG-EMB-DIR-001',
    designation: 'Director, KSG Embu Campus',
    department: 'Office of the Director',
    roleCode: 'director',
  });
  addUser('pa', {
    email: 'pa.demo@embu.ksg.ac.ke',
    fullName: 'Beatrice Muthoni Gitonga [DEMO]',
    phone: '+254700100003',
    staffNumber: 'KSG-EMB-PA-001',
    designation: 'Senior Program Assistant',
    department: 'Academic Registry & Programmes',
    roleCode: 'program_assistant',
  });
  addUser('lecturer1', {
    email: 'lecturer1.demo@embu.ksg.ac.ke',
    fullName: 'Dr. Peter Kamau Ndungu [DEMO]',
    phone: '+254700100004',
    staffNumber: 'KSG-EMB-LEC-001',
    designation: 'Principal Lecturer',
    department: 'Leadership & Governance',
    roleCode: 'lecturer',
  });
  addUser('lecturer2', {
    email: 'lecturer2.demo@embu.ksg.ac.ke',
    fullName: 'CPA Grace Achieng Otieno [DEMO]',
    phone: '+254700100005',
    staffNumber: 'KSG-EMB-LEC-002',
    designation: 'Senior Lecturer',
    department: 'Public Finance Management',
    roleCode: 'lecturer',
  });
  addUser('finance', {
    email: 'finance.demo@embu.ksg.ac.ke',
    fullName: 'David Kipchoge Korir [DEMO]',
    phone: '+254700100006',
    staffNumber: 'KSG-EMB-FIN-001',
    designation: 'Campus Finance Officer',
    department: 'Finance & Accounts',
    roleCode: 'finance',
  });
  addUser('ict', {
    email: 'ict.demo@embu.ksg.ac.ke',
    fullName: 'Kelvin Mutua Musyoka [DEMO]',
    phone: '+254700100007',
    staffNumber: 'KSG-EMB-ICT-001',
    designation: 'ICT Certification Officer',
    department: 'Information Communication Technology',
    roleCode: 'ict',
  });
  addUser('student1', {
    email: 'amina.hassan.demo@participants.ksg.ac.ke',
    fullName: 'Amina Hassan Mohamed [DEMO]',
    phone: '+254711200001',
    staffNumber: 'KSG/EMB/2026/001',
    designation: 'County Director of Administration',
    department: 'Embu County Government',
    roleCode: 'participant',
  });
  addUser('student2', {
    email: 'joseph.muturi.demo@participants.ksg.ac.ke',
    fullName: 'Joseph Muturi Nyaga [DEMO]',
    phone: '+254711200002',
    staffNumber: 'KSG/EMB/2026/002',
    designation: 'Senior Economist',
    department: 'State Department for Planning',
    roleCode: 'participant',
  });

  // 4. Programmes at Embu Campus
  const progs = {};
  const progDefs = [
    ['sldp', 'SLDP-2026', 'Strategic Leadership Development Programme (SLDP)', 'Leadership & Governance', 'Executive Certificate of Completion', '6 Weeks (180 Contact Hours)', 145000, 'Flagship executive leadership course for senior public officers.'],
    ['smc', 'SMC-2026', 'Senior Management Course (SMC)', 'Management & Public Administration', 'Certificate of Completion', '4 Weeks (120 Contact Hours)', 98000, 'Core management competencies for senior public service managers.'],
    ['pfm', 'PFM-2026', 'Public Finance Management & IFMIS Governance', 'Public Finance Management', 'Certificate of Professional Proficiency', '2 Weeks (60 Contact Hours)', 65000, 'Treasury compliance, public budgeting, and IFMIS governance.'],
    ['me', 'ME-2026', 'Results-Based Monitoring & Evaluation', 'Public Policy & Research', 'Certificate of Achievement', '3 Weeks (90 Contact Hours)', 78000, 'National and county-level M&E frameworks and impact evaluation.'],
  ];
  for (const [key, code, title, dept, certType, duration, fee, desc] of progDefs) {
    const id = uuid();
    progs[key] = { id, code, title, dept, certType, duration, fee };
    db.prepare(
      `INSERT INTO programmes (id, campus_id, code, title, department, certificate_type, duration_label, default_fee, description, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(id, embuId, code, title, dept, certType, duration, fee, desc);
  }

  // Assign Lecturers & Program Assistant
  db.prepare('INSERT INTO lecturers (id, user_id, campus_id, programme_id, department, specialization) VALUES (?, ?, ?, ?, ?, ?)').run(
    uuid(), usersMap.lecturer1.id, embuId, progs.sldp.id, 'Leadership & Governance', 'Strategic Public Leadership'
  );
  db.prepare('INSERT INTO lecturers (id, user_id, campus_id, programme_id, department, specialization) VALUES (?, ?, ?, ?, ?, ?)').run(
    uuid(), usersMap.lecturer1.id, embuId, progs.smc.id, 'Management & Public Administration', 'Public Administration & Policy'
  );
  db.prepare('INSERT INTO lecturers (id, user_id, campus_id, programme_id, department, specialization) VALUES (?, ?, ?, ?, ?, ?)').run(
    uuid(), usersMap.lecturer2.id, embuId, progs.pfm.id, 'Public Finance Management', 'PFM & Treasury Audit'
  );
  db.prepare('INSERT INTO lecturers (id, user_id, campus_id, programme_id, department, specialization) VALUES (?, ?, ?, ?, ?, ?)').run(
    uuid(), usersMap.lecturer2.id, embuId, progs.me.id, 'Public Policy & Research', 'Monitoring & Evaluation'
  );
  db.prepare('INSERT INTO programme_assistants (id, user_id, campus_id, programme_id, department) VALUES (?, ?, ?, ?, ?)').run(
    uuid(), usersMap.pa.id, embuId, progs.sldp.id, 'Academic Registry & Programmes'
  );

  // 5. Certificate Templates
  const tplGoldId = uuid();
  const tplExecId = uuid();
  const tplHeritageId = uuid();
  db.prepare(
    `INSERT INTO certificate_templates (id, campus_id, code, name, certificate_type, header_title, subtitle, body_template, border_style, primary_color, accent_color, orientation, show_qr_code, is_default, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'landscape', 1, ?, 1, ?)`
  ).run(
    tplGoldId, embuId, 'KSG-EMB-GOLD-01', 'KSG Official Executive Gold', 'Executive Certificate of Completion',
    'KENYA SCHOOL OF GOVERNMENT', 'Empowering the Public Service',
    'This is to certify that {{participant_name}} has successfully attended and fulfilled all institutional requirements for the {{programme_title}} conducted at KSG Embu Campus.',
    'classic-gold', '#0B2545', '#B8891E', 1, usersMap.ict.id
  );
  db.prepare(
    `INSERT INTO certificate_templates (id, campus_id, code, name, certificate_type, header_title, subtitle, body_template, border_style, primary_color, accent_color, orientation, show_qr_code, is_default, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'landscape', 1, ?, 1, ?)`
  ).run(
    tplExecId, embuId, 'KSG-EMB-NAVY-02', 'KSG Senior Management Navy', 'Certificate of Completion',
    'KENYA SCHOOL OF GOVERNMENT', 'Building Capacity for Public Service Transformation',
    'This is to certify that {{participant_name}} successfully completed the {{programme_title}} and satisfied all academic assessments.',
    'executive-navy', '#0F2E5A', '#0F6E43', 0, usersMap.ict.id
  );
  db.prepare(
    `INSERT INTO certificate_templates (id, campus_id, code, name, certificate_type, header_title, subtitle, body_template, border_style, primary_color, accent_color, orientation, show_qr_code, is_default, is_active, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'landscape', 1, ?, 1, ?)`
  ).run(
    tplHeritageId, embuId, 'KSG-EMB-PROF-03', 'KSG Professional Proficiency Emblem', 'Certificate of Professional Proficiency',
    'KENYA SCHOOL OF GOVERNMENT', 'Centre of Excellence in Public Service Training',
    'Awarded to {{participant_name}} upon successful completion of {{programme_title}}.',
    'heritage-emblem', '#133C6D', '#C59B27', 0, usersMap.ict.id
  );

  // 6. Director Authorized Digital Signature (stored privately; PNG & X.509 materialized on demand for instant cold starts)
  const identity = getSigningIdentitySummaryFast();
  const dirSigId = uuid();
  db.prepare(
    `INSERT INTO digital_signatures (id, director_user_id, campus_id, signatory_name, signatory_designation, storage_path, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  ).run(
    dirSigId, usersMap.director.id, embuId,
    'Dr. Margaret Wanjiku Njoroge [DEMO]', 'Director, KSG Embu Campus',
    'demo-director-embu-signature.png', 'image/png', 'demo-campus-sig-on-demand',
    identity.subject, identity.fingerprint
  );
  const sigRecord = db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(dirSigId);

  // 7. System Settings
  const defaultSettings = [
    ['payment_policy', { min_payment_percentage: 100, allow_institutional_voucher: true, require_reference_number: true }, 'Minimum fee percentage required before Finance can approve clearance'],
    ['notifications', { email_enabled: true, sms_enabled: false, provider_email: 'Resend / Institutional SMTP', provider_sms: "Africa's Talking (Configure API Key)", sender_email: 'certificates@embu.ksg.ac.ke' }, 'Automated email and SMS dispatch settings'],
    ['serial_format', { prefix: 'KSG-EMB', year: '2026', padding: 5, include_programme_code: true }, 'Unique certificate serial numbering standard'],
    ['digital_signing', { mode: identity.isDemoCertificate ? 'pilot_demo_x509' : 'institutional_ca_x509', algorithm: identity.algorithm, cert_subject: identity.subject, cert_fingerprint: identity.fingerprint, valid_to: identity.validTo }, 'Cryptographic PDF digital signature authority'],
  ];
  for (const [key, val, desc] of defaultSettings) {
    db.prepare('INSERT INTO system_settings (id, campus_id, setting_key, setting_value, description, updated_by) VALUES (?, ?, ?, ?, ?, ?)').run(
      uuid(), embuId, key, JSON.stringify(val), desc, usersMap.admin.id
    );
  }

  // 8. Sample Participants covering EVERY workflow stage!
  const sampleCases = [
    {
      reg: 'KSG/EMB/2026/001', name: 'Amina Hassan Mohamed [DEMO]', nid: 'DEMO-30482911', email: 'amina.hassan.demo@participants.ksg.ac.ke',
      phone: '+254711200001', org: 'Embu County Government', gender: 'Female', userId: usersMap.student1.id,
      prog: progs.sldp, start: '2026-08-03', end: '2026-09-11', cohort: 'SLDP Cohort 42/2026',
      acad: 'Approved', lecturer: usersMap.lecturer1.id, paid: 145000, payRef: 'ECIT-2026-88101', payMethod: 'eCitizen', fin: 'Approved',
      stage: 'signed', serial: 'KSG-EMB-SLDP-2026-00001',
    },
    {
      reg: 'KSG/EMB/2026/002', name: 'Joseph Muturi Nyaga [DEMO]', nid: 'DEMO-28910422', email: 'joseph.muturi.demo@participants.ksg.ac.ke',
      phone: '+254711200002', org: 'State Department for Planning', gender: 'Male', userId: usersMap.student2.id,
      prog: progs.pfm, start: '2026-09-14', end: '2026-09-25', cohort: 'PFM Cohort 19/2026',
      acad: 'Approved', lecturer: usersMap.lecturer2.id, paid: 65000, payRef: 'ECIT-2026-88102', payMethod: 'EFT', fin: 'Approved',
      stage: 'signed', serial: 'KSG-EMB-PFM-2026-00002',
    },
    {
      reg: 'KSG/EMB/2026/003', name: 'Faith Wambui Mwangi [DEMO]', nid: 'DEMO-31924810', email: 'faith.mwangi.demo@participants.ksg.ac.ke',
      phone: '+254711200003', org: 'Kirinyaga County Assembly', gender: 'Female', userId: null,
      prog: progs.sldp, start: '2026-09-07', end: '2026-10-16', cohort: 'SLDP Cohort 43/2026',
      acad: 'Approved', lecturer: usersMap.lecturer1.id, paid: 145000, payRef: 'ECIT-2026-88103', payMethod: 'eCitizen', fin: 'Approved',
      stage: 'awaiting_director', serial: 'KSG-EMB-SLDP-2026-00003',
    },
    {
      reg: 'KSG/EMB/2026/004', name: 'Daniel Omondi Onyango [DEMO]', nid: 'DEMO-27845091', email: 'daniel.omondi.demo@participants.ksg.ac.ke',
      phone: '+254711200004', org: 'National Treasury Kenya', gender: 'Male', userId: null,
      prog: progs.pfm, start: '2026-10-05', end: '2026-10-16', cohort: 'PFM Cohort 20/2026',
      acad: 'Approved', lecturer: usersMap.lecturer2.id, paid: 65000, payRef: 'MPESA-2026-90412', payMethod: 'MPesa', fin: 'Approved',
      stage: 'awaiting_director', serial: 'KSG-EMB-PFM-2026-00004',
    },
    {
      reg: 'KSG/EMB/2026/005', name: 'Mercy Chebet Kiprop [DEMO]', nid: 'DEMO-33491205', email: 'mercy.chebet.demo@participants.ksg.ac.ke',
      phone: '+254711200005', org: 'Meru County Public Service Board', gender: 'Female', userId: null,
      prog: progs.smc, start: '2026-10-05', end: '2026-10-30', cohort: 'SMC Cohort 31/2026',
      acad: 'Approved', lecturer: usersMap.lecturer1.id, paid: 98000, payRef: 'ECIT-2026-88105', payMethod: 'Bank Transfer', fin: 'Approved',
      stage: 'draft', serial: 'KSG-EMB-SMC-2026-00005',
    },
    {
      reg: 'KSG/EMB/2026/006', name: 'Harrison Kioko Mwendwa [DEMO]', nid: 'DEMO-29451188', email: 'harrison.kioko.demo@participants.ksg.ac.ke',
      phone: '+254711200006', org: 'Tharaka Nithi County Government', gender: 'Male', userId: null,
      prog: progs.smc, start: '2026-10-05', end: '2026-10-30', cohort: 'SMC Cohort 31/2026',
      acad: 'Approved', lecturer: usersMap.lecturer1.id, paid: 98000, payRef: 'ECIT-2026-88106', payMethod: 'Institutional Voucher', fin: 'Approved',
      stage: 'eligible',
    },
    {
      reg: 'KSG/EMB/2026/007', name: 'Esther Njeri Karanja [DEMO]', nid: 'DEMO-32819940', email: 'esther.njeri.demo@participants.ksg.ac.ke',
      phone: '+254711200007', org: 'Ministry of Health', gender: 'Female', userId: null,
      prog: progs.me, start: '2026-10-12', end: '2026-10-30', cohort: 'M&E Cohort 14/2026',
      acad: 'Approved', lecturer: usersMap.lecturer2.id, paid: 78000, payRef: 'ECIT-2026-88107', payMethod: 'eCitizen', fin: 'Approved',
      stage: 'eligible',
    },
    {
      reg: 'KSG/EMB/2026/008', name: 'Benson Kiptoo Bett [DEMO]', nid: 'DEMO-30112944', email: 'benson.kiptoo.demo@participants.ksg.ac.ke',
      phone: '+254711200008', org: 'Kenya Revenue Authority', gender: 'Male', userId: null,
      prog: progs.smc, start: '2026-11-02', end: '2026-11-27', cohort: 'SMC Cohort 32/2026',
      acad: 'Approved', lecturer: usersMap.lecturer1.id, paid: 50000, payRef: 'MPESA-2026-90888', payMethod: 'MPesa', fin: 'Partially Paid',
      stage: 'awaiting_finance',
    },
    {
      reg: 'KSG/EMB/2026/009', name: 'Lydia Mwikali Nzomo [DEMO]', nid: 'DEMO-34209111', email: 'lydia.mwikali.demo@participants.ksg.ac.ke',
      phone: '+254711200009', org: 'Public Service Commission', gender: 'Female', userId: null,
      prog: progs.pfm, start: '2026-11-09', end: '2026-11-20', cohort: 'PFM Cohort 21/2026',
      acad: 'Pending', lecturer: usersMap.lecturer2.id, paid: 65000, payRef: 'ECIT-2026-88109', payMethod: 'eCitizen', fin: 'Approved',
      stage: 'awaiting_academic',
    },
    {
      reg: 'KSG/EMB/2026/010', name: 'Patrick Wekesa Barasa [DEMO]', nid: 'DEMO-29984412', email: 'patrick.wekesa.demo@participants.ksg.ac.ke',
      phone: '+254711200010', org: 'Office of the Auditor-General', gender: 'Male', userId: null,
      prog: progs.me, start: '2026-09-21', end: '2026-10-09', cohort: 'M&E Cohort 13/2026',
      acad: 'Approved', lecturer: usersMap.lecturer2.id, paid: 78000, payRef: 'ECIT-2026-88110', payMethod: 'EFT', fin: 'Approved',
      stage: 'director_rejected', serial: 'KSG-EMB-ME-2026-00010',
    },
  ];

  for (const c of sampleCases) {
    const partId = uuid();
    const enrolId = uuid();
    const finRecId = uuid();

    db.prepare(
      `INSERT INTO participants (id, user_id, campus_id, registration_number, full_name, national_id, email, phone, organization, gender, created_by, is_verified, correction_requested, correction_notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      partId, c.userId, embuId, c.reg, c.name, c.nid, c.email, c.phone, c.org, c.gender, usersMap.pa.id,
      c.stage === 'awaiting_academic' ? 0 : 1,
      c.stage === 'director_rejected' ? 1 : 0,
      c.stage === 'director_rejected' ? 'Please confirm middle name spelling matches National ID before re-submission.' : null
    );

    db.prepare(
      `INSERT INTO participant_enrolments (id, participant_id, programme_id, campus_id, training_start_date, training_completion_date, cohort, registered_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(enrolId, partId, c.prog.id, embuId, c.start, c.end, c.cohort, usersMap.pa.id);

    // Academic clearance
    db.prepare(
      `INSERT INTO academic_clearances (id, enrolment_id, campus_id, lecturer_user_id, attended_training, completed_course, fulfilled_requirements, status, comments, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuid(), enrolId, embuId, c.acad === 'Approved' ? c.lecturer : null,
      c.acad === 'Approved' ? 1 : 0,
      c.acad === 'Approved' ? 1 : 0,
      c.acad === 'Approved' ? 1 : 0,
      c.acad,
      c.acad === 'Approved' ? 'Attendance verified (100%) and all course assessments completed.' : null,
      c.acad === 'Approved' ? new Date(Date.now() - 86400000 * 5).toISOString() : null
    );

    // Financial record & transaction
    const payStatus = c.paid >= c.prog.fee ? 'Fully Paid' : c.paid > 0 ? 'Partially Paid' : 'Pending';
    db.prepare(
      `INSERT INTO financial_records (id, enrolment_id, campus_id, total_programme_fees, total_amount_paid, payment_status, updated_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(finRecId, enrolId, embuId, c.prog.fee, c.paid, payStatus, usersMap.finance.id);

    if (c.paid > 0) {
      db.prepare(
        `INSERT INTO payment_transactions (id, financial_record_id, enrolment_id, campus_id, payment_reference, payment_date, amount_paid, payment_method, remarks, recorded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuid(), finRecId, enrolId, embuId, c.payRef, c.start, c.paid, c.payMethod,
        c.paid >= c.prog.fee ? 'Full tuition settlement verified on eCitizen/Treasury receipt.' : 'Initial partial instalment received; balance pending.',
        usersMap.finance.id
      );
    }

    db.prepare(
      `INSERT INTO financial_clearances (id, enrolment_id, financial_record_id, campus_id, finance_user_id, status, meets_requirement, comments, reviewed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuid(), enrolId, finRecId, embuId,
      c.fin === 'Approved' ? usersMap.finance.id : null,
      c.fin,
      c.paid >= c.prog.fee ? 1 : 0,
      c.fin === 'Approved' ? 'Full fees confirmed settled with zero balance.' : 'Outstanding fee balance must be cleared before approval.',
      c.fin === 'Approved' ? new Date(Date.now() - 86400000 * 4).toISOString() : null
    );

    // Certificates where applicable
    if (['draft', 'awaiting_director', 'director_rejected', 'signed'].includes(c.stage)) {
      const certId = uuid();
      const verCode = 'VER-' + crypto.randomBytes(4).toString('hex').toUpperCase();
      const certStatus =
        c.stage === 'signed'
          ? 'Certificate Available for Download'
          : c.stage === 'awaiting_director'
          ? 'Awaiting Director Approval'
          : c.stage === 'director_rejected'
          ? 'Director Rejected'
          : 'Certificate Draft';

      const durationText = `${c.start} to ${c.end} (${c.prog.duration})`;
      const certPayload = {
        id: certId,
        serial_number: c.serial,
        recipient_name: c.name,
        programme_title: c.prog.title,
        training_duration: durationText,
        completion_date: c.end,
        certificate_type: c.prog.certType,
        director_name: c.stage === 'signed' ? sigRecord.signatory_name : null,
        director_designation: c.stage === 'signed' ? sigRecord.signatory_designation : null,
        approved_at: c.stage === 'signed' ? new Date(Date.now() - 86400000 * 2).toISOString() : null,
      };

      // Final dual-signed PDFs for seeded certificates are materialized on-demand via materializeSignedCertificatePdf()
      // so cold starts complete in <150ms instead of blocking on 4x PDF/RSA builds.
      const signedArtifact = null;

      db.prepare(
        `INSERT INTO certificates (
           id, enrolment_id, participant_id, programme_id, campus_id, template_id,
           serial_number, verification_code, generation_mode, status,
           recipient_name, programme_title, training_duration, completion_date, certificate_type,
           generated_by, submitted_to_director_at, director_user_id, director_name, director_designation,
           digital_signature_id, rejection_comments, approved_at, signed_at,
           pdf_storage_path, pdf_sha256_hash, cryptographic_signature,
           signing_cert_fingerprint, signing_algorithm, signing_cert_subject,
           download_count, delivered_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'automatic', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        certId, enrolId, partId, c.prog.id, embuId, tplGoldId,
        c.serial, verCode, certStatus,
        c.name, c.prog.title, durationText, c.end, c.prog.certType,
        usersMap.ict.id,
        c.stage === 'draft' ? null : new Date(Date.now() - 86400000 * 3).toISOString(),
        ['signed', 'director_rejected'].includes(c.stage) ? usersMap.director.id : null,
        c.stage === 'signed' ? sigRecord.signatory_name : null,
        c.stage === 'signed' ? sigRecord.signatory_designation : null,
        c.stage === 'signed' ? dirSigId : null,
        c.stage === 'director_rejected' ? 'Middle name on record needs verification against official National ID before signing.' : null,
        certPayload.approved_at,
        certPayload.approved_at,
        signedArtifact?.pdfStoragePath || null,
        signedArtifact?.pdfSha256 || null,
        signedArtifact?.cryptographicSignature || null,
        signedArtifact ? identity.fingerprint : null,
        signedArtifact ? identity.algorithm : null,
        signedArtifact ? identity.subject : null,
        c.stage === 'signed' ? 1 : 0,
        certPayload.approved_at
      );

      if (c.stage === 'signed') {
        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, action, comments, digital_signature_id, signature_applied, pdf_sha256_hash, cryptographic_signature, acted_at)
           VALUES (?, ?, ?, ?, 'approved', ?, ?, 1, ?, ?, ?)`
        ).run(
          uuid(), certId, embuId, usersMap.director.id,
          'Verified all academic & financial clearances. Approved and digitally signed.',
          dirSigId, signedArtifact?.pdfSha256 || null, signedArtifact?.cryptographicSignature?.slice(0, 1024) || null, certPayload.approved_at
        );

        createNotification({
          userId: c.userId,
          campusId: embuId,
          participantId: partId,
          title: 'Official Certificate Ready for Download',
          message: `Your KSG Embu Campus certificate (${c.serial}) for ${c.prog.title} has been approved and digitally signed by the Campus Director.`,
          eventType: 'certificate_available',
          channel: 'email_sms',
          portalLink: '/certificates/download',
          recipientEmail: c.email,
          recipientPhone: c.phone,
        });

        db.prepare(
          `INSERT INTO certificate_verifications (id, certificate_id, serial_number_queried, verification_result, verified_via, requester_ip)
           VALUES (?, ?, ?, 'valid', 'qr', '196.201.214.12')`
        ).run(uuid(), certId, c.serial);
      } else if (c.stage === 'director_rejected') {
        db.prepare(
          `INSERT INTO director_approvals (id, certificate_id, campus_id, director_user_id, action, comments, signature_applied, acted_at)
           VALUES (?, ?, ?, ?, 'rejected', ?, 0, ?)`
        ).run(
          uuid(), certId, embuId, usersMap.director.id,
          'Middle name on record needs verification against official National ID before signing.',
          new Date(Date.now() - 86400000).toISOString()
        );
      } else if (c.stage === 'awaiting_director') {
        createNotification({
          userId: usersMap.director.id,
          campusId: embuId,
          participantId: partId,
          title: 'Certificate Submitted for Director Approval',
          message: `ICT has submitted certificate ${c.serial} for ${c.name} (${c.prog.title}) for your review and digital signature.`,
          eventType: 'submitted_to_director',
          channel: 'email',
          portalLink: '/director/approvals',
          recipientEmail: usersMap.director.email,
        });
      }
    }

    recomputeEnrolmentWorkflow(enrolId);
  }

  // Initial staff notifications & audit trail entries
  createNotification({
    userId: usersMap.ict.id,
    campusId: embuId,
    title: '2 Participants Newly Eligible for Certificate Generation',
    message: 'Harrison Kioko Mwendwa [DEMO] and Esther Njeri Karanja [DEMO] have passed both Academic and Financial clearance.',
    eventType: 'eligible_for_generation',
    channel: 'in_app',
    portalLink: '/certificates/generate',
  });
  createNotification({
    userId: usersMap.pa.id,
    campusId: embuId,
    title: 'Correction Requested on Participant Record',
    message: 'Patrick Wekesa Barasa [DEMO] (KSG/EMB/2026/010): Please confirm middle name spelling matches National ID.',
    eventType: 'correction_requested',
    channel: 'email',
    portalLink: '/participants',
  });

  writeAudit({
    actorUserId: usersMap.admin.id,
    actorName: usersMap.admin.fullName,
    actorRole: 'admin',
    campusId: embuId,
    action: 'SYSTEM_PILOT_INITIALIZED',
    entityType: 'campuses',
    entityId: embuId,
    newValues: { campus: 'KSG Embu Campus', mode: 'Pilot Demonstration Dataset', x509_fingerprint: identity.fingerprint },
  });
  writeAudit({
    actorUserId: usersMap.director.id,
    actorName: usersMap.director.fullName,
    actorRole: 'director',
    campusId: embuId,
    action: 'DIRECTOR_SIGNED_CERTIFICATES',
    entityType: 'certificates',
    entityId: 'KSG-EMB-SLDP-2026-00001',
    newValues: { serial: 'KSG-EMB-SLDP-2026-00001', signing_algorithm: identity.algorithm },
  });

  db.exec('COMMIT;');
  console.log('[KSG DB] Seed complete! 10 demo participants & signed certificate metadata ready.');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

/**
 * Idempotent Lower Kabete National HQ Schema Upgrade & Seed Migration
 * Safely adds HQ columns, 3 HQ roles, HQ officers, distinct private SDAA & DG
 * signatures, and cross-campus demonstration certificates across all 3 HQ queues.
 */
export async function ensureLowerKabeteHqSetup() {
  const existingCols = new Set(db.prepare('PRAGMA table_info(certificates)').all().map((c) => c.name));
  const addCertCols = [
    ['campus_director_approved_at', 'TEXT'],
    ['campus_director_name', 'TEXT'],
    ['lk_head_user_id', 'TEXT REFERENCES users(id)'],
    ['lk_head_name', 'TEXT'],
    ['lk_head_verified_at', 'TEXT'],
    ['lk_head_comments', 'TEXT'],
    ['sdaa_user_id', 'TEXT REFERENCES users(id)'],
    ['sdaa_name', 'TEXT'],
    ['sdaa_designation', 'TEXT'],
    ['sdaa_signature_id', 'TEXT REFERENCES digital_signatures(id)'],
    ['sdaa_approved_at', 'TEXT'],
    ['sdaa_comments', 'TEXT'],
    ['dg_user_id', 'TEXT REFERENCES users(id)'],
    ['dg_name', 'TEXT'],
    ['dg_designation', 'TEXT'],
    ['dg_signature_id', 'TEXT REFERENCES digital_signatures(id)'],
    ['dg_approved_at', 'TEXT'],
    ['dg_comments', 'TEXT'],
  ];
  for (const [col, def] of addCertCols) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE certificates ADD COLUMN ${col} ${def};`);
    }
  }

  const approvalCols = new Set(db.prepare('PRAGMA table_info(director_approvals)').all().map((c) => c.name));
  if (!approvalCols.has('approval_stage')) {
    db.exec(`ALTER TABLE director_approvals ADD COLUMN approval_stage TEXT NOT NULL DEFAULT 'campus_director';`);
  }

  // Ensure the 3 Lower Kabete HQ roles exist
  const hqRoles = [
    [
      'lk_certificate_head',
      'Head of Certificate Production (Lower Kabete)',
      'Reviews certificates approved by Campus Directors across all KSG campuses and forwards verified batches to Senior Director, Academic Affairs',
    ],
    [
      'senior_director_academic',
      'Senior Director, Academic Affairs (Lower Kabete)',
      'Reviews Lower Kabete verified certificates, approves academic standards, applies SDAA digital signature, and forwards to Director General',
    ],
    [
      'director_general',
      'Director General (Lower Kabete)',
      'Final approving authority across all KSG campuses; applies Director General signature alongside SDAA signature and releases to Participant Portal',
    ],
  ];
  const roleMap = {};
  for (const [code, name, desc] of hqRoles) {
    let row = db.prepare('SELECT id FROM roles WHERE code = ?').get(code);
    if (!row) {
      const id = uuid();
      db.prepare('INSERT INTO roles (id, code, name, description) VALUES (?, ?, ?, ?)').run(id, code, name, desc);
      row = { id };
    }
    roleMap[code] = row.id;
  }

  // Activate Lower Kabete HQ & Mombasa (for multi-campus demonstration)
  const lkCampus = db.prepare("SELECT * FROM campuses WHERE code = 'KSG-LKB'").get();
  const embuCampus = db.prepare("SELECT * FROM campuses WHERE code = 'KSG-EMB'").get();
  const mombasaCampus = db.prepare("SELECT * FROM campuses WHERE code = 'KSG-MBA'").get();
  if (!lkCampus || !embuCampus) return;

  db.prepare(
    `UPDATE campuses
        SET is_active = 1,
            director_name = 'Prof. Josephat Kiprono Mutai [DEMO]',
            director_designation = 'Director General, Kenya School of Government',
            updated_at = datetime('now')
      WHERE id = ?`
  ).run(lkCampus.id);

  // Ensure the 3 Lower Kabete HQ Demo Officers exist (password: KsgPilot@2026!)
  db.exec('BEGIN;');
  try {
  const demoHash = PILOT_DEMO_PASSWORD_HASH;
  function ensureHqUser({ email, fullName, phone, staffNumber, designation, department, roleCode }) {
    let u = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email);
    if (!u) {
      const id = uuid();
      db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(id, email, demoHash, fullName, phone, staffNumber, lkCampus.id, designation, department);
      db.prepare(
        'INSERT OR IGNORE INTO user_roles (id, user_id, role_id, campus_id, is_active) VALUES (?, ?, ?, ?, 1)'
      ).run(uuid(), id, roleMap[roleCode], lkCampus.id);
      u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    }
    return u;
  }

  const lkHead = ensureHqUser({
    email: 'lk.head.demo@ksg.ac.ke',
    fullName: 'CPA James Mworia Kirimi [DEMO]',
    phone: '+254700200001',
    staffNumber: 'KSG-LKB-HCD-001',
    designation: 'Head of Certificate Production, Lower Kabete HQ',
    department: 'Central Certification & Registry — Lower Kabete',
    roleCode: 'lk_certificate_head',
  });
  const sdaaUser = ensureHqUser({
    email: 'sdaa.demo@ksg.ac.ke',
    fullName: 'Prof. Nura Mohamed Adan [DEMO]',
    phone: '+254700200002',
    staffNumber: 'KSG-LKB-SDAA-001',
    designation: 'Senior Director, Academic Affairs',
    department: 'Academic Affairs Directorate — Lower Kabete HQ',
    roleCode: 'senior_director_academic',
  });
  const dgUser = ensureHqUser({
    email: 'dg.demo@ksg.ac.ke',
    fullName: 'Prof. Josephat Kiprono Mutai [DEMO]',
    phone: '+254700200003',
    staffNumber: 'KSG-LKB-DG-001',
    designation: 'Director General, Kenya School of Government',
    department: 'Office of the Director General — Lower Kabete HQ',
    roleCode: 'director_general',
  });

  // Ensure distinct private signature metadata for SDAA and Director General (PNGs rendered lazily on first PDF build)
  const identity = getSigningIdentitySummaryFast();
  function ensureHqSig(userObj, filename, variant, designation) {
    let sig = db.prepare('SELECT * FROM digital_signatures WHERE director_user_id = ? AND is_active = 1 LIMIT 1').get(userObj.id);
    if (!sig) {
      const id = uuid();
      db.prepare(
        `INSERT INTO digital_signatures (id, director_user_id, campus_id, signatory_name, signatory_designation, storage_path, file_mime_type, sha256_checksum, x509_subject, x509_fingerprint, is_active)
         VALUES (?, ?, ?, ?, ?, ?, 'image/png', ?, ?, ?, 1)`
      ).run(id, userObj.id, lkCampus.id, userObj.full_name, designation, filename, `demo-${variant}-sig-on-demand`, identity.subject, identity.fingerprint);
      sig = db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(id);
    }
    return sig;
  }

  const sdaaSig = ensureHqSig(sdaaUser, 'demo-sdaa-lower-kabete-signature.png', 'sdaa', 'Senior Director, Academic Affairs');
  const dgSig = ensureHqSig(dgUser, 'demo-dg-lower-kabete-signature.png', 'dg', 'Director General, Kenya School of Government');

  // Upgrade existing signed certificates with BOTH SDAA and Director General signatory metadata instantly
  // (Real dual-signed PKCS#7 PDF bytes are materialized on demand via materializeSignedCertificatePdf)
  const signedCertsNeedingDual = db
    .prepare(
      "SELECT * FROM certificates WHERE status IN ('Approved and Digitally Signed','Certificate Available for Download') AND (sdaa_signature_id IS NULL OR dg_signature_id IS NULL)"
    )
    .all();

  for (const cert of signedCertsNeedingDual) {
    const sdaaAt = new Date(Date.now() - 86400000 * 2.5).toISOString();
    const dgAt = cert.approved_at || new Date(Date.now() - 86400000 * 2).toISOString();

    db.prepare(
      `UPDATE certificates
          SET campus_director_approved_at = COALESCE(campus_director_approved_at, ?),
              campus_director_name = COALESCE(campus_director_name, 'Dr. Margaret Wanjiku Njoroge [DEMO]'),
              lk_head_user_id = ?, lk_head_name = ?, lk_head_verified_at = ?,
              sdaa_user_id = ?, sdaa_name = ?, sdaa_designation = ?, sdaa_signature_id = ?, sdaa_approved_at = ?,
              dg_user_id = ?, dg_name = ?, dg_designation = ?, dg_signature_id = ?, dg_approved_at = ?,
              director_name = ?, director_designation = ?,
              signing_algorithm = COALESCE(signing_algorithm, ?),
              signing_cert_subject = COALESCE(signing_cert_subject, ?),
              signing_cert_fingerprint = COALESCE(signing_cert_fingerprint, ?)
        WHERE id = ?`
    ).run(
      new Date(Date.now() - 86400000 * 3.5).toISOString(),
      lkHead.id, lkHead.full_name, new Date(Date.now() - 86400000 * 3).toISOString(),
      sdaaUser.id, sdaaSig.signatory_name, sdaaSig.signatory_designation, sdaaSig.id, sdaaAt,
      dgUser.id, dgSig.signatory_name, dgSig.signatory_designation, dgSig.id, dgAt,
      dgSig.signatory_name, dgSig.signatory_designation,
      identity.algorithm, identity.subject, identity.fingerprint,
      cert.id
    );
  }

  // Seed 3 cross-campus demonstration certificates specifically in each of the 3 Lower Kabete HQ queues (idempotent!)
  const hasHqSamples = db.prepare("SELECT id FROM certificates WHERE serial_number = 'KSG-EMB-SLDP-2026-HQ001'").get();
  if (!hasHqSamples) {
    const embuProg = db.prepare("SELECT * FROM programmes WHERE campus_id = ? LIMIT 1").get(embuCampus.id);
    const embuTpl = db.prepare("SELECT * FROM certificate_templates WHERE campus_id = ? AND is_default = 1 LIMIT 1").get(embuCampus.id)
      || db.prepare('SELECT * FROM certificate_templates LIMIT 1').get();

    // Ensure a sample Mombasa Campus programme & template exist so LK Head sees multi-campus submissions!
    let mbaProg = mombasaCampus ? db.prepare('SELECT * FROM programmes WHERE campus_id = ? LIMIT 1').get(mombasaCampus.id) : null;
    if (mombasaCampus && !mbaProg) {
      db.prepare("UPDATE campuses SET is_active = 1, director_name = 'Dr. Salim Hassan Bakari [DEMO]', director_designation = 'Director, KSG Mombasa Campus' WHERE id = ?").run(mombasaCampus.id);
      const mpId = uuid();
      db.prepare(
        `INSERT INTO programmes (id, campus_id, code, title, department, certificate_type, duration_label, default_fee, description, is_active)
         VALUES (?, ?, 'SMC-MBA-2026', 'Senior Management Course (SMC) — Coastal Cohort', 'Management & Public Administration', 'Certificate of Completion', '4 Weeks (120 Contact Hours)', 98000, 'Regional coastal management programme.', 1)`
      ).run(mpId, mombasaCampus.id);
      mbaProg = db.prepare('SELECT * FROM programmes WHERE id = ?').get(mpId);
    }

    const hqSamples = [
      {
        serial: 'KSG-EMB-SLDP-2026-HQ001',
        reg: 'KSG/EMB/2026/101',
        name: 'Eng. Samuel Kipruto Rotich [DEMO]',
        email: 'samuel.rotich.demo@participants.ksg.ac.ke',
        phone: '+254712300101',
        org: 'KeNHA Eastern Region',
        campus: embuCampus,
        prog: embuProg,
        campusDirName: 'Dr. Margaret Wanjiku Njoroge [DEMO]',
        status: 'Awaiting Lower Kabete Verification',
      },
      {
        serial: 'KSG-MBA-SMC-2026-HQ002',
        reg: 'KSG/MBA/2026/204',
        name: 'Fatuma Ali Mwamburi [DEMO]',
        email: 'fatuma.mwamburi.demo@participants.ksg.ac.ke',
        phone: '+254712300204',
        org: 'Mombasa County Public Service',
        campus: mombasaCampus || embuCampus,
        prog: mbaProg || embuProg,
        campusDirName: 'Dr. Salim Hassan Bakari [DEMO]',
        status: 'Awaiting Senior Director Academic Affairs',
      },
      {
        serial: 'KSG-EMB-SLDP-2026-HQ003',
        reg: 'KSG/EMB/2026/103',
        name: 'Dr. Alice Muthoni Kariuki [DEMO]',
        email: 'alice.kariuki.demo@participants.ksg.ac.ke',
        phone: '+254712300103',
        org: 'Ministry of Interior & National Administration',
        campus: embuCampus,
        prog: embuProg,
        campusDirName: 'Dr. Margaret Wanjiku Njoroge [DEMO]',
        status: 'Awaiting Director General Approval',
      },
    ];

    for (const s of hqSamples) {
      if (!s.prog || !embuTpl) continue;
      const partId = uuid();
      const enrolId = uuid();
      const finRecId = uuid();
      const certId = uuid();
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO participants (id, campus_id, registration_number, full_name, national_id, email, phone, organization, gender, is_verified)
         VALUES (?, ?, ?, ?, 'DEMO-HQ-ID', ?, ?, ?, 'Female', 1)`
      ).run(partId, s.campus.id, s.reg, s.name, s.email, s.phone, s.org);

      db.prepare(
        `INSERT INTO participant_enrolments (id, participant_id, programme_id, campus_id, training_start_date, training_completion_date, cohort, workflow_status, academic_status, financial_status)
         VALUES (?, ?, ?, ?, '2026-09-01', '2026-10-16', ?, ?, 'Approved', 'Approved')`
      ).run(enrolId, partId, s.prog.id, s.campus.id, s.prog.code, s.status);

      db.prepare(
        `INSERT INTO academic_clearances (id, enrolment_id, campus_id, attended_training, completed_course, fulfilled_requirements, status, comments, reviewed_at)
         VALUES (?, ?, ?, 1, 1, 1, 'Approved', 'Verified academic completion.', ?)`
      ).run(uuid(), enrolId, s.campus.id, nowIso);

      db.prepare(
        `INSERT INTO financial_records (id, enrolment_id, campus_id, total_programme_fees, total_amount_paid, payment_status)
         VALUES (?, ?, ?, ?, ?, 'Fully Paid')`
      ).run(finRecId, enrolId, s.campus.id, s.prog.default_fee || 98000, s.prog.default_fee || 98000);

      db.prepare(
        `INSERT INTO financial_clearances (id, enrolment_id, financial_record_id, campus_id, status, meets_requirement, comments, reviewed_at)
         VALUES (?, ?, ?, ?, 'Approved', 1, 'Full fee settlement confirmed.', ?)`
      ).run(uuid(), enrolId, finRecId, s.campus.id, nowIso);

      const isAtSdaaOrDg = ['Awaiting Senior Director Academic Affairs', 'Awaiting Director General Approval'].includes(s.status);
      const isAtDg = s.status === 'Awaiting Director General Approval';

      db.prepare(
        `INSERT INTO certificates (
           id, enrolment_id, participant_id, programme_id, campus_id, template_id,
           serial_number, verification_code, generation_mode, status,
           recipient_name, programme_title, training_duration, completion_date, certificate_type,
           submitted_to_director_at, campus_director_approved_at, campus_director_name,
           lk_head_user_id, lk_head_name, lk_head_verified_at, lk_head_comments,
           sdaa_user_id, sdaa_name, sdaa_designation, sdaa_signature_id, sdaa_approved_at, sdaa_comments
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'automatic', ?, ?, ?, ?, '2026-10-16', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        certId, enrolId, partId, s.prog.id, s.campus.id, embuTpl.id,
        s.serial, 'VER-' + crypto.randomBytes(4).toString('hex').toUpperCase(), s.status,
        s.name, s.prog.title, `2026-09-01 to 2026-10-16 (${s.prog.duration_label})`, s.prog.certificate_type,
        new Date(Date.now() - 86400000 * 4).toISOString(),
        new Date(Date.now() - 86400000 * 3).toISOString(),
        s.campusDirName,
        isAtSdaaOrDg ? lkHead.id : null,
        isAtSdaaOrDg ? lkHead.full_name : null,
        isAtSdaaOrDg ? new Date(Date.now() - 86400000 * 2).toISOString() : null,
        isAtSdaaOrDg ? 'Campus Director submission checked & verified for Lower Kabete academic sign-off.' : null,
        isAtDg ? sdaaUser.id : null,
        isAtDg ? sdaaSig.signatory_name : null,
        isAtDg ? sdaaSig.signatory_designation : null,
        isAtDg ? sdaaSig.id : null,
        isAtDg ? new Date(Date.now() - 86400000).toISOString() : null,
        isAtDg ? 'Approved & signed by Senior Director, Academic Affairs. Forwarded to Director General.' : null
      );
    }

    createNotification({
      userId: lkHead.id,
      campusId: lkCampus.id,
      title: 'New Campus-Approved Certificate Awaiting Lower Kabete Verification',
      message: 'KSG Embu Campus Director forwarded KSG-EMB-SLDP-2026-HQ001 for Lower Kabete quality check.',
      eventType: 'awaiting_lower_kabete',
      portalLink: '/lower-kabete/certificate-head',
    });
    createNotification({
      userId: sdaaUser.id,
      campusId: lkCampus.id,
      title: 'Certificate Forwarded for Academic Affairs Approval & Signature',
      message: 'Lower Kabete Certificate Head forwarded KSG-MBA-SMC-2026-HQ002 (KSG Mombasa Campus) for SDAA signature.',
      eventType: 'awaiting_sdaa',
      portalLink: '/lower-kabete/senior-director-academic',
    });
    createNotification({
      userId: dgUser.id,
      campusId: lkCampus.id,
      title: 'Certificate Awaiting Director General Final Approval & Signature',
      message: 'Senior Director, Academic Affairs has signed KSG-EMB-SLDP-2026-HQ003. Ready for Director General final approval.',
      eventType: 'awaiting_dg',
      portalLink: '/lower-kabete/director-general',
    });
  }

  db.exec('COMMIT;');
  console.log('[KSG DB] Lower Kabete HQ 3-stage workflow & dual-signature vault ready.');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

/**
 * On-demand cryptographic dual-signed PDF materialization for seeded or ephemeral-disk signed certificates.
 * Keeps serverless cold starts <150ms while guaranteeing 100% genuine PKCS#7 & SHA-256 PDFs on download/audit.
 */
export async function materializeSignedCertificatePdf(certId, publicAppUrl) {
  const cert = db.prepare('SELECT * FROM certificates WHERE id = ?').get(certId);
  if (!cert) return null;
  const isSigned =
    ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && Boolean(cert.signed_at);
  if (!isSigned) return cert;

  const existingFile = cert.pdf_storage_path ? getCertificateFilePath(cert.pdf_storage_path) : null;
  if (cert.pdf_sha256_hash && cert.cryptographic_signature && existingFile && fs.existsSync(existingFile)) {
    return cert;
  }

  const camp = db.prepare('SELECT * FROM campuses WHERE id = ?').get(cert.campus_id);
  const tpl = db.prepare('SELECT * FROM certificate_templates WHERE id = ?').get(cert.template_id);
  const sdaaSig = cert.sdaa_signature_id
    ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.sdaa_signature_id)
    : null;
  const dgSig = cert.dg_signature_id
    ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.dg_signature_id)
    : cert.digital_signature_id
    ? db.prepare('SELECT * FROM digital_signatures WHERE id = ?').get(cert.digital_signature_id)
    : null;

  if (sdaaSig?.storage_path === 'demo-sdaa-lower-kabete-signature.png') {
    ensureDemoDirectorSignaturePng('demo-sdaa-lower-kabete-signature.png', 'sdaa');
  }
  if (dgSig?.storage_path === 'demo-dg-lower-kabete-signature.png') {
    ensureDemoDirectorSignaturePng('demo-dg-lower-kabete-signature.png', 'dg');
  }

  const artifact = await buildCertificatePdf({
    certificate: cert,
    campus: camp,
    template: tpl,
    sdaaSignatureRecord: sdaaSig,
    dgSignatureRecord: dgSig,
    mode: 'signed',
    publicAppUrl,
  });

  db.prepare(
    `UPDATE certificates
        SET pdf_storage_path = ?,
            pdf_sha256_hash = ?,
            cryptographic_signature = ?,
            signing_cert_fingerprint = ?,
            signing_algorithm = ?,
            signing_cert_subject = ?,
            updated_at = datetime('now')
      WHERE id = ?`
  ).run(
    artifact.pdfStoragePath,
    artifact.pdfSha256,
    artifact.cryptographicSignature,
    artifact.identity.fingerprint,
    artifact.identity.algorithm,
    artifact.identity.subject,
    cert.id
  );

  return db.prepare('SELECT * FROM certificates WHERE id = ?').get(cert.id);
}

// ============================================================================
// IDEMPOTENT MIGRATION & SEED: TRAINING CLASSES & LECTURER CLASS ASSIGNMENTS
// Allows System Admin to create Classes, assign Lecturers to Classes, register
// Participants to a specific Class, and strictly scope Lecturer Approvals by Class.
// ============================================================================
export function ensureClassesAndLecturerAssignmentsSetup() {
  const enrolCols = new Set(db.prepare('PRAGMA table_info(participant_enrolments)').all().map((c) => c.name));
  if (!enrolCols.has('class_id')) {
    db.exec('ALTER TABLE participant_enrolments ADD COLUMN class_id TEXT REFERENCES training_classes(id);');
  }

  db.exec('CREATE INDEX IF NOT EXISTS idx_training_classes_campus_id ON training_classes(campus_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_training_classes_programme_id ON training_classes(programme_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_lca_class_id ON lecturer_class_assignments(class_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_lca_lecturer_id ON lecturer_class_assignments(lecturer_user_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_pca_class_id ON pa_class_assignments(class_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_pca_pa_user_id ON pa_class_assignments(pa_user_id);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_pe_class_id ON participant_enrolments(class_id);');

  const embuCampus = db.prepare("SELECT * FROM campuses WHERE code = 'KSG-EMB'").get();
  if (!embuCampus) return;

  db.exec('BEGIN;');
  try {

  const adminUser = db.prepare("SELECT id FROM users WHERE lower(email) = 'admin.demo@embu.ksg.ac.ke'").get();
  const lec1 = db.prepare("SELECT id FROM users WHERE lower(email) = 'lecturer1.demo@embu.ksg.ac.ke'").get();
  const lec2 = db.prepare("SELECT id FROM users WHERE lower(email) = 'lecturer2.demo@embu.ksg.ac.ke'").get();

  const progsByCode = {};
  for (const p of db.prepare('SELECT * FROM programmes WHERE campus_id = ?').all(embuCampus.id)) {
    progsByCode[p.code] = p;
  }

  const classSeeds = [
    {
      code: 'SLDP-2026-A',
      name: 'SLDP Cohort 42/2026 — Class A',
      progCode: 'SLDP-2026',
      venue: 'Nyayo Executive Hall (Embu)',
      start: '2026-09-01',
      end: '2026-10-16',
      lecturers: lec1 ? [lec1.id] : [],
      isDefaultForProg: true,
    },
    {
      code: 'SLDP-2026-B',
      name: 'SLDP Cohort 43/2026 — Class B',
      progCode: 'SLDP-2026',
      venue: 'Mt. Kenya Executive Room (Embu)',
      start: '2026-11-02',
      end: '2026-12-11',
      lecturers: lec2 ? [lec2.id] : [],
      isDefaultForProg: false,
    },
    {
      code: 'SMC-2026-A',
      name: 'SMC Intake 18/2026 — Class A',
      progCode: 'SMC-2026',
      venue: 'Embu Seminar Room 1',
      start: '2026-09-14',
      end: '2026-10-09',
      lecturers: lec1 ? [lec1.id] : [],
      isDefaultForProg: true,
    },
    {
      code: 'PFM-2026-A',
      name: 'PFM & IFMIS Batch 15/2026 — Class A',
      progCode: 'PFM-2026',
      venue: 'Treasury ICT & IFMIS Lab',
      start: '2026-10-05',
      end: '2026-10-16',
      lecturers: lec2 ? [lec2.id] : [],
      isDefaultForProg: true,
    },
    {
      code: 'ME-2026-A',
      name: 'Monitoring & Evaluation Batch 09/2026 — Class A',
      progCode: 'ME-2026',
      venue: 'Policy & Research Hall B',
      start: '2026-10-12',
      end: '2026-10-30',
      lecturers: lec2 ? [lec2.id] : [],
      isDefaultForProg: true,
    },
  ];

  const defaultClassByProgrammeId = {};

  for (const s of classSeeds) {
    const prog = progsByCode[s.progCode];
    if (!prog) continue;

    let cls = db.prepare('SELECT * FROM training_classes WHERE campus_id = ? AND code = ?').get(embuCampus.id, s.code);
    if (!cls) {
      const clsId = uuid();
      db.prepare(
        `INSERT INTO training_classes (id, campus_id, programme_id, code, name, room_or_venue, training_start_date, training_completion_date, is_active, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(clsId, embuCampus.id, prog.id, s.code, s.name, s.venue, s.start, s.end, adminUser?.id || null);
      cls = db.prepare('SELECT * FROM training_classes WHERE id = ?').get(clsId);

      // Assign initial seeded lecturer(s) to this class
      for (const lecUserId of s.lecturers) {
        db.prepare(
          `INSERT OR IGNORE INTO lecturer_class_assignments (id, class_id, lecturer_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), cls.id, lecUserId, embuCampus.id, adminUser?.id || null);
      }
    }

    if (s.isDefaultForProg) {
      defaultClassByProgrammeId[prog.id] = cls;
    }
  }

  // Backfill existing Embu enrolments that do not yet have a class_id into their programme's default Class A
  const unassignedEnrols = db
    .prepare('SELECT id, programme_id, cohort FROM participant_enrolments WHERE campus_id = ? AND class_id IS NULL')
    .all(embuCampus.id);
  for (const e of unassignedEnrols) {
    const defaultCls = defaultClassByProgrammeId[e.programme_id];
    if (defaultCls) {
      db.prepare('UPDATE participant_enrolments SET class_id = ?, cohort = COALESCE(NULLIF(cohort, \'\'), ?) WHERE id = ?').run(
        defaultCls.id,
        defaultCls.name,
        e.id
      );
    }
  }

  // Ensure a second Embu Campus Program Assistant demo account exists for demonstrating class-level PA isolation
  const paRole = db.prepare("SELECT id FROM roles WHERE code = 'program_assistant'").get();
  const pa1 = db.prepare("SELECT id FROM users WHERE lower(email) = 'pa.demo@embu.ksg.ac.ke'").get();
  let pa2 = db.prepare("SELECT id FROM users WHERE lower(email) = 'pa2.demo@embu.ksg.ac.ke'").get();
  if (!pa2 && paRole) {
    const pa2Id = uuid();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, full_name, phone, staff_number, campus_id, designation, department, is_active)
       VALUES (?, 'pa2.demo@embu.ksg.ac.ke', ?, 'Faith Wambui Kamau [DEMO]', '+254700100018', 'KSG-EMB-PA-002', ?, 'Program Assistant', 'Academic Registry & Programmes', 1)`
    ).run(pa2Id, PILOT_DEMO_PASSWORD_HASH, embuCampus.id);
    db.prepare('INSERT OR IGNORE INTO user_roles (id, user_id, role_id, campus_id, is_active) VALUES (?, ?, ?, ?, 1)').run(
      uuid(), pa2Id, paRole.id, embuCampus.id
    );
    pa2 = db.prepare('SELECT id FROM users WHERE id = ?').get(pa2Id);
  }

  // Seed initial Program Assistant-to-Class assignments once (never overrides subsequent System Admin edits)
  const existingPaClassCount = db.prepare('SELECT COUNT(*) as c FROM pa_class_assignments').get().c;
  if (existingPaClassCount === 0) {
    const paSeedMap = {
      'SLDP-2026-A': pa1 ? [pa1.id] : [],
      'SMC-2026-A': pa1 ? [pa1.id] : [],
      'PFM-2026-A': pa1 ? [pa1.id] : [],
      'ME-2026-A': pa1 ? [pa1.id] : [],
      'SLDP-2026-B': pa2 ? [pa2.id] : [],
    };
    for (const [clsCode, paIds] of Object.entries(paSeedMap)) {
      const cls = db.prepare('SELECT id FROM training_classes WHERE campus_id = ? AND code = ?').get(embuCampus.id, clsCode);
      if (!cls) continue;
      for (const paUserId of paIds) {
        db.prepare(
          `INSERT OR IGNORE INTO pa_class_assignments (id, class_id, pa_user_id, campus_id, assigned_by, is_active)
           VALUES (?, ?, ?, ?, ?, 1)`
        ).run(uuid(), cls.id, paUserId, embuCampus.id, adminUser?.id || null);
      }
    }
  }

  db.exec('COMMIT;');
  console.log('[KSG DB] Training classes, lecturer & program assistant class assignments ready.');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
