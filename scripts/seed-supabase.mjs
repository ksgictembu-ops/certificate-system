// ============================================================================
// SUPABASE SEED SCRIPT — Kenya School of Government (Embu Campus Pilot)
// Provisions demonstration Auth users, campus, programmes, participants,
// clearances, templates, certificates, and audit logs in a live Supabase project.
//
// Usage:
//   Set VITE_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env
//   Run: npm run seed:supabase
// ============================================================================

import { createClient } from '@supabase/supabase-js';
import fs from 'node:fs';
import path from 'node:path';

// Minimal .env loader
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !process.env[match[1]]) {
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceKey) {
  console.error('Missing VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env');
  process.exit(1);
}

const supabase = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

async function ensureAuthUser({ email, password, full_name, role, campus_id, designation, department, staff_number, phone }) {
  const { data: list } = await supabase.auth.admin.listUsers();
  let user = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: { role, campus_id },
      user_metadata: { full_name },
    });
    if (error) throw error;
    user = data.user;
  }

  await supabase.from('users').upsert({
    id: user.id,
    email,
    full_name,
    phone,
    staff_number,
    campus_id,
    designation,
    department,
    is_active: true,
  });

  const { data: roleRow } = await supabase.from('roles').select('id').eq('code', role).single();
  if (roleRow) {
    await supabase.from('user_roles').upsert(
      { user_id: user.id, role_id: roleRow.id, campus_id, is_active: true },
      { onConflict: 'user_id,role_id,campus_id' }
    );
  }
  return user;
}

async function main() {
  console.log('Seeding KSG Embu Campus Pilot data into Supabase...');

  // 1. Campuses
  const { data: embu, error: campErr } = await supabase
    .from('campuses')
    .upsert(
      {
        code: 'KSG-EMB',
        name: 'KSG Embu Campus',
        location: 'Embu County, Kenya',
        address: 'P.O. Box 402 - 60100, Embu',
        phone: '+254 68 2231824',
        email: 'embu@ksg.ac.ke',
        director_name: 'Dr. Margaret Wanjiku Njoroge [DEMO]',
        director_designation: 'Director, KSG Embu Campus',
        is_active: true,
        is_pilot: true,
        min_payment_percentage: 100.0,
      },
      { onConflict: 'code' }
    )
    .select()
    .single();
  if (campErr) throw campErr;

  await supabase.from('campuses').upsert(
    [
      {
        code: 'KSG-LKB',
        name: 'KSG Lower Kabete Campus',
        location: 'Nairobi County, Kenya',
        address: 'P.O. Box 23030 - 00604, Lower Kabete',
        email: 'info@ksg.ac.ke',
        director_name: 'Campus Director (Planned Expansion)',
        director_designation: 'Director, Lower Kabete Campus',
        is_active: false,
        is_pilot: false,
        min_payment_percentage: 100.0,
      },
      {
        code: 'KSG-MBA',
        name: 'KSG Mombasa Campus',
        location: 'Mombasa County, Kenya',
        address: 'P.O. Box 84027 - 80100, Mombasa',
        email: 'mombasa@ksg.ac.ke',
        director_name: 'Campus Director (Planned Expansion)',
        director_designation: 'Director, Mombasa Campus',
        is_active: false,
        is_pilot: false,
        min_payment_percentage: 100.0,
      },
    ],
    { onConflict: 'code' }
  );

  // 2. Demo Accounts (clearly marked demonstration credentials)
  const demoPass = 'KsgPilot@2026!';
  const adminUser = await ensureAuthUser({
    email: 'admin.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'Samuel Mwangi Kariuki [DEMO]',
    role: 'admin',
    campus_id: embu.id,
    designation: 'Chief Systems Administrator',
    department: 'Corporate ICT & Governance',
    staff_number: 'KSG-EMB-ADM-001',
    phone: '+254700100001',
  });
  const directorUser = await ensureAuthUser({
    email: 'director.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'Dr. Margaret Wanjiku Njoroge [DEMO]',
    role: 'director',
    campus_id: embu.id,
    designation: 'Director, KSG Embu Campus',
    department: 'Office of the Director',
    staff_number: 'KSG-EMB-DIR-001',
    phone: '+254700100002',
  });
  const paUser = await ensureAuthUser({
    email: 'pa.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'Beatrice Muthoni Gitonga [DEMO]',
    role: 'program_assistant',
    campus_id: embu.id,
    designation: 'Senior Program Assistant',
    department: 'Academic Registry & Programmes',
    staff_number: 'KSG-EMB-PA-001',
    phone: '+254700100003',
  });
  const lecturer1 = await ensureAuthUser({
    email: 'lecturer1.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'Dr. Peter Kamau Ndungu [DEMO]',
    role: 'lecturer',
    campus_id: embu.id,
    designation: 'Principal Lecturer',
    department: 'Leadership & Governance',
    staff_number: 'KSG-EMB-LEC-001',
    phone: '+254700100004',
  });
  const lecturer2 = await ensureAuthUser({
    email: 'lecturer2.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'CPA Grace Achieng Otieno [DEMO]',
    role: 'lecturer',
    campus_id: embu.id,
    designation: 'Senior Lecturer',
    department: 'Public Finance Management',
    staff_number: 'KSG-EMB-LEC-002',
    phone: '+254700100005',
  });
  const financeUser = await ensureAuthUser({
    email: 'finance.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'David Kipchoge Korir [DEMO]',
    role: 'finance',
    campus_id: embu.id,
    designation: 'Campus Finance Officer',
    department: 'Finance & Accounts',
    staff_number: 'KSG-EMB-FIN-001',
    phone: '+254700100006',
  });
  const ictUser = await ensureAuthUser({
    email: 'ict.demo@embu.ksg.ac.ke',
    password: demoPass,
    full_name: 'Kelvin Mutua Musyoka [DEMO]',
    role: 'ict',
    campus_id: embu.id,
    designation: 'ICT Certification Officer',
    department: 'Information Communication Technology',
    staff_number: 'KSG-EMB-ICT-001',
    phone: '+254700100007',
  });
  const student1 = await ensureAuthUser({
    email: 'amina.hassan.demo@participants.ksg.ac.ke',
    password: demoPass,
    full_name: 'Amina Hassan Mohamed [DEMO]',
    role: 'participant',
    campus_id: embu.id,
    designation: 'County Administrative Officer',
    department: 'Embu County Government',
    staff_number: 'KSG/EMB/2026/001',
    phone: '+254711200001',
  });

  // 3. Programmes
  const { data: progs } = await supabase
    .from('programmes')
    .upsert(
      [
        {
          campus_id: embu.id,
          code: 'SLDP-2026',
          title: 'Strategic Leadership Development Programme (SLDP)',
          department: 'Leadership & Governance',
          certificate_type: 'Executive Certificate of Completion',
          duration_label: '6 Weeks (180 Contact Hours)',
          default_fee: 145000.0,
          description: 'Flagship executive leadership programme for senior public service officers.',
        },
        {
          campus_id: embu.id,
          code: 'SMC-2026',
          title: 'Senior Management Course (SMC)',
          department: 'Management & Public Administration',
          certificate_type: 'Certificate of Completion',
          duration_label: '4 Weeks (120 Contact Hours)',
          default_fee: 98000.0,
          description: 'Competency-based management course for middle-to-senior public managers.',
        },
        {
          campus_id: embu.id,
          code: 'PFM-2026',
          title: 'Public Finance Management & IFMIS Governance',
          department: 'Public Finance Management',
          certificate_type: 'Certificate of Professional Proficiency',
          duration_label: '2 Weeks (60 Contact Hours)',
          default_fee: 65000.0,
          description: 'Practical public budgeting, treasury operations, and compliance training.',
        },
      ],
      { onConflict: 'campus_id,code' }
    )
    .select();

  const sldp = progs.find((p) => p.code === 'SLDP-2026');
  const smc = progs.find((p) => p.code === 'SMC-2026');
  const pfm = progs.find((p) => p.code === 'PFM-2026');

  // Assign Lecturers & PA
  await supabase.from('lecturers').upsert(
    [
      { user_id: lecturer1.id, campus_id: embu.id, programme_id: sldp.id, department: 'Leadership & Governance' },
      { user_id: lecturer1.id, campus_id: embu.id, programme_id: smc.id, department: 'Management & Public Administration' },
      { user_id: lecturer2.id, campus_id: embu.id, programme_id: pfm.id, department: 'Public Finance Management' },
    ],
    { onConflict: 'user_id,programme_id' }
  );

  await supabase.from('programme_assistants').upsert(
    { user_id: paUser.id, campus_id: embu.id, programme_id: sldp.id, department: 'Academic Registry & Programmes' },
    { onConflict: 'user_id,campus_id,programme_id' }
  );

  // Default template
  await supabase.from('certificate_templates').upsert(
    {
      campus_id: embu.id,
      code: 'KSG-EMB-STD-01',
      name: 'KSG Official Executive Gold Template',
      certificate_type: 'Certificate of Completion',
      header_title: 'KENYA SCHOOL OF GOVERNMENT',
      subtitle: 'Empowering the Public Service',
      border_style: 'classic-gold',
      primary_color: '#0B2545',
      accent_color: '#B8891E',
      is_default: true,
      is_active: true,
      created_by: ictUser.id,
    },
    { onConflict: 'campus_id,code' }
  );

  // Sample Participant
  const { data: part1 } = await supabase
    .from('participants')
    .upsert(
      {
        user_id: student1.id,
        campus_id: embu.id,
        registration_number: 'KSG/EMB/2026/001',
        full_name: 'Amina Hassan Mohamed [DEMO]',
        national_id: 'DEMO-ID-30482911',
        email: 'amina.hassan.demo@participants.ksg.ac.ke',
        phone: '+254711200001',
        organization: 'Embu County Government',
        gender: 'Female',
        created_by: paUser.id,
        is_verified: true,
      },
      { onConflict: 'registration_number' }
    )
    .select()
    .single();

  await supabase.from('participant_enrolments').upsert(
    {
      participant_id: part1.id,
      programme_id: sldp.id,
      campus_id: embu.id,
      training_start_date: '2026-09-01',
      training_completion_date: '2026-10-16',
      cohort: 'SLDP Cohort 42/2026',
      registered_by: paUser.id,
    },
    { onConflict: 'participant_id,programme_id,training_start_date' }
  );

  console.log('Done! Demo password for all pilot accounts:', demoPass);
  console.log({
    admin: adminUser.email,
    director: directorUser.email,
    program_assistant: paUser.email,
    lecturer1: lecturer1.email,
    lecturer2: lecturer2.email,
    finance: financeUser.email,
    ict: ictUser.email,
    participant: student1.email,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
