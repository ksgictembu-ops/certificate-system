-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 001: Normalized Relational Schema (20 Core Tables + Settings)
-- Pilot Implementation: Embu Campus (Multi-Campus Ready Architecture)
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. CAMPUSES
create table if not exists public.campuses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  location text not null,
  address text,
  phone text,
  email text,
  director_name text,
  director_designation text default 'Director, Campus',
  is_active boolean not null default true,
  is_pilot boolean not null default false,
  min_payment_percentage numeric(5,2) not null default 100.00
    check (min_payment_percentage >= 0 and min_payment_percentage <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. USERS (Profile table linked to auth.users)
create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text not null,
  phone text,
  staff_number text unique,
  national_id text,
  campus_id uuid references public.campuses(id) on delete restrict,
  designation text,
  department text,
  avatar_url text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. ROLES
create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (
    code in (
      'admin',
      'director',
      'program_assistant',
      'lecturer',
      'finance',
      'ict',
      'participant'
    )
  ),
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

-- 4. USER ROLES (Multi-campus scoped role assignments)
create table if not exists public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete restrict,
  campus_id uuid references public.campuses(id) on delete restrict,
  assigned_by uuid references public.users(id) on delete set null,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique (user_id, role_id, campus_id)
);

-- 5. PARTICIPANTS
create table if not exists public.participants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  registration_number text not null unique,
  full_name text not null,
  national_id text,
  email text not null,
  phone text not null,
  organization text,
  gender text check (gender is null or gender in ('Male', 'Female', 'Other')),
  created_by uuid references public.users(id) on delete set null,
  is_verified boolean not null default false,
  correction_requested boolean not null default false,
  correction_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 6. PROGRAMMES
create table if not exists public.programmes (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete restrict,
  code text not null,
  title text not null,
  department text not null,
  certificate_type text not null default 'Certificate of Completion',
  duration_label text not null,
  default_fee numeric(12,2) not null default 0.00 check (default_fee >= 0),
  description text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campus_id, code)
);

-- 7. PROGRAMME ASSISTANTS
create table if not exists public.programme_assistants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  programme_id uuid references public.programmes(id) on delete set null,
  department text,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique (user_id, campus_id, programme_id)
);

-- 8. LECTURERS (Programme-level authorization for academic clearance)
create table if not exists public.lecturers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  programme_id uuid not null references public.programmes(id) on delete cascade,
  department text,
  specialization text,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  unique (user_id, programme_id)
);

-- 9. PARTICIPANT ENROLMENTS
create table if not exists public.participant_enrolments (
  id uuid primary key default gen_random_uuid(),
  participant_id uuid not null references public.participants(id) on delete cascade,
  programme_id uuid not null references public.programmes(id) on delete restrict,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  training_start_date date not null,
  training_completion_date date not null,
  cohort text,
  workflow_status text not null default 'Participant Registered' check (
    workflow_status in (
      'Participant Registered',
      'Awaiting Academic Clearance',
      'Academic Clearance Rejected',
      'Awaiting Financial Clearance',
      'Financial Clearance Rejected',
      'Awaiting ICT Processing',
      'Eligible for Certificate Generation',
      'Certificate Draft',
      'Awaiting Director Approval',
      'Director Rejected',
      'Approved and Digitally Signed',
      'Certificate Available for Download'
    )
  ),
  academic_status text not null default 'Pending' check (
    academic_status in ('Pending', 'Approved', 'Rejected')
  ),
  financial_status text not null default 'Pending' check (
    financial_status in ('Pending', 'Partially Paid', 'Fully Paid', 'Approved', 'Rejected')
  ),
  registered_by uuid references public.users(id) on delete set null,
  correction_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (training_completion_date >= training_start_date),
  unique (participant_id, programme_id, training_start_date)
);

-- 10. ACADEMIC CLEARANCES
create table if not exists public.academic_clearances (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null unique references public.participant_enrolments(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  lecturer_user_id uuid references public.users(id) on delete set null,
  attended_training boolean not null default false,
  completed_course boolean not null default false,
  fulfilled_requirements boolean not null default false,
  status text not null default 'Pending' check (
    status in ('Pending', 'Approved', 'Rejected')
  ),
  comments text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 11. FINANCIAL RECORDS
create table if not exists public.financial_records (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null unique references public.participant_enrolments(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  total_programme_fees numeric(12,2) not null default 0.00 check (total_programme_fees >= 0),
  total_amount_paid numeric(12,2) not null default 0.00 check (total_amount_paid >= 0),
  outstanding_balance numeric(12,2) generated always as (total_programme_fees - total_amount_paid) stored,
  payment_status text not null default 'Pending' check (
    payment_status in ('Pending', 'Partially Paid', 'Fully Paid')
  ),
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 12. FINANCIAL CLEARANCES
create table if not exists public.financial_clearances (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null unique references public.participant_enrolments(id) on delete cascade,
  financial_record_id uuid not null references public.financial_records(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  finance_user_id uuid references public.users(id) on delete set null,
  status text not null default 'Pending' check (
    status in ('Pending', 'Partially Paid', 'Fully Paid', 'Approved', 'Rejected')
  ),
  meets_requirement boolean not null default false,
  comments text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 13. PAYMENT TRANSACTIONS
create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  financial_record_id uuid not null references public.financial_records(id) on delete cascade,
  enrolment_id uuid not null references public.participant_enrolments(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  payment_reference text not null unique,
  payment_date date not null default current_date,
  amount_paid numeric(12,2) not null check (amount_paid > 0),
  payment_method text not null check (
    payment_method in ('eCitizen', 'MPesa', 'Bank Transfer', 'EFT', 'Cheque', 'Institutional Voucher', 'Cash Receipt')
  ),
  remarks text,
  recorded_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- 14. CERTIFICATE TEMPLATES
create table if not exists public.certificate_templates (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete restrict,
  code text not null,
  name text not null,
  certificate_type text not null default 'Certificate of Completion',
  header_title text not null default 'KENYA SCHOOL OF GOVERNMENT',
  subtitle text not null default 'Empowering the Public Service',
  body_template text not null default 'This is to certify that {{participant_name}} has successfully attended and fulfilled all institutional requirements for the {{programme_title}} conducted from {{training_duration}}.',
  border_style text not null default 'classic-gold' check (border_style in ('classic-gold', 'executive-navy', 'heritage-emblem')),
  primary_color text not null default '#0B2545',
  accent_color text not null default '#B8891E',
  orientation text not null default 'landscape' check (orientation in ('landscape', 'portrait')),
  show_qr_code boolean not null default true,
  is_default boolean not null default false,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (campus_id, code)
);

-- 17. DIGITAL SIGNATURES (Created before certificates/director_approvals for FK)
create table if not exists public.digital_signatures (
  id uuid primary key default gen_random_uuid(),
  director_user_id uuid not null references public.users(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  signatory_name text not null,
  signatory_designation text not null,
  storage_path text not null,
  file_mime_type text not null default 'image/png',
  sha256_checksum text not null,
  x509_subject text,
  x509_fingerprint text,
  is_active boolean not null default true,
  uploaded_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 15. CERTIFICATES
create table if not exists public.certificates (
  id uuid primary key default gen_random_uuid(),
  enrolment_id uuid not null references public.participant_enrolments(id) on delete restrict,
  participant_id uuid not null references public.participants(id) on delete restrict,
  programme_id uuid not null references public.programmes(id) on delete restrict,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  template_id uuid not null references public.certificate_templates(id) on delete restrict,
  serial_number text not null unique,
  verification_code text not null unique,
  generation_mode text not null default 'automatic' check (generation_mode in ('automatic', 'manual')),
  is_replacement boolean not null default false,
  replacement_reason text,
  status text not null default 'Certificate Draft' check (
    status in (
      'Certificate Draft',
      'Awaiting Director Approval',
      'Director Rejected',
      'Approved and Digitally Signed',
      'Certificate Available for Download'
    )
  ),
  recipient_name text not null,
  programme_title text not null,
  training_duration text not null,
  completion_date date not null,
  certificate_type text not null default 'Certificate of Completion',
  generated_by uuid references public.users(id) on delete set null,
  submitted_to_director_at timestamptz,
  director_user_id uuid references public.users(id) on delete set null,
  director_name text,
  director_designation text,
  digital_signature_id uuid references public.digital_signatures(id) on delete set null,
  rejection_comments text,
  approved_at timestamptz,
  signed_at timestamptz,
  pdf_storage_path text,
  pdf_sha256_hash text,
  cryptographic_signature text,
  signing_cert_fingerprint text,
  signing_algorithm text,
  signing_cert_subject text,
  download_count integer not null default 0 check (download_count >= 0),
  last_downloaded_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 16. DIRECTOR APPROVALS
create table if not exists public.director_approvals (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid not null references public.certificates(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete restrict,
  director_user_id uuid not null references public.users(id) on delete restrict,
  action text not null check (action in ('approved', 'rejected')),
  comments text,
  digital_signature_id uuid references public.digital_signatures(id) on delete set null,
  signature_applied boolean not null default false,
  pdf_sha256_hash text,
  cryptographic_signature text,
  acted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

-- 18. CERTIFICATE VERIFICATIONS
create table if not exists public.certificate_verifications (
  id uuid primary key default gen_random_uuid(),
  certificate_id uuid references public.certificates(id) on delete set null,
  serial_number_queried text not null,
  verification_result text not null check (
    verification_result in ('valid', 'invalid', 'not_approved', 'not_found')
  ),
  verified_via text not null default 'serial' check (verified_via in ('serial', 'qr', 'pdf_hash')),
  requester_ip text,
  user_agent text,
  verified_at timestamptz not null default now()
);

-- 19. NOTIFICATIONS
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  campus_id uuid references public.campuses(id) on delete restrict,
  participant_id uuid references public.participants(id) on delete cascade,
  title text not null,
  message text not null,
  event_type text not null,
  channel text not null default 'in_app' check (channel in ('in_app', 'email', 'sms', 'email_sms')),
  delivery_status text not null default 'sent' check (delivery_status in ('queued', 'sent', 'failed', 'logged')),
  portal_link text,
  recipient_email text,
  recipient_phone text,
  is_read boolean not null default false,
  read_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 20. AUDIT LOGS
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_user_id uuid references public.users(id) on delete set null,
  actor_name text,
  actor_role text,
  campus_id uuid references public.campuses(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  old_values jsonb,
  new_values jsonb,
  ip_address text,
  user_agent text,
  created_at timestamptz not null default now()
);

-- SYSTEM SETTINGS (Institutional configuration per campus or global)
create table if not exists public.system_settings (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid references public.campuses(id) on delete cascade,
  setting_key text not null,
  setting_value jsonb not null default '{}'::jsonb,
  description text,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (campus_id, setting_key)
);

-- ============================================================================
-- FOREIGN KEY & QUERY PERFORMANCE INDEXES
-- ============================================================================
create index if not exists users_campus_id_idx on public.users (campus_id);
create index if not exists user_roles_user_id_idx on public.user_roles (user_id);
create index if not exists user_roles_role_id_idx on public.user_roles (role_id);
create index if not exists user_roles_campus_id_idx on public.user_roles (campus_id);

create index if not exists participants_campus_id_idx on public.participants (campus_id);
create index if not exists participants_user_id_idx on public.participants (user_id);
create index if not exists participants_email_idx on public.participants (lower(email));
create index if not exists participants_created_by_idx on public.participants (created_by);

create index if not exists programmes_campus_id_idx on public.programmes (campus_id);
create index if not exists programme_assistants_user_id_idx on public.programme_assistants (user_id);
create index if not exists programme_assistants_campus_id_idx on public.programme_assistants (campus_id);
create index if not exists programme_assistants_programme_id_idx on public.programme_assistants (programme_id);

create index if not exists lecturers_user_id_idx on public.lecturers (user_id);
create index if not exists lecturers_programme_id_idx on public.lecturers (programme_id);
create index if not exists lecturers_campus_id_idx on public.lecturers (campus_id);

create index if not exists enrolments_participant_id_idx on public.participant_enrolments (participant_id);
create index if not exists enrolments_programme_id_idx on public.participant_enrolments (programme_id);
create index if not exists enrolments_campus_status_idx on public.participant_enrolments (campus_id, workflow_status);
create index if not exists enrolments_registered_by_idx on public.participant_enrolments (registered_by);

create index if not exists academic_clearances_campus_status_idx on public.academic_clearances (campus_id, status);
create index if not exists academic_clearances_lecturer_idx on public.academic_clearances (lecturer_user_id);

create index if not exists financial_records_campus_id_idx on public.financial_records (campus_id);
create index if not exists financial_clearances_campus_status_idx on public.financial_clearances (campus_id, status);
create index if not exists financial_clearances_record_id_idx on public.financial_clearances (financial_record_id);
create index if not exists financial_clearances_finance_user_idx on public.financial_clearances (finance_user_id);

create index if not exists payment_transactions_record_id_idx on public.payment_transactions (financial_record_id);
create index if not exists payment_transactions_enrolment_id_idx on public.payment_transactions (enrolment_id);
create index if not exists payment_transactions_campus_id_idx on public.payment_transactions (campus_id);

create index if not exists templates_campus_id_idx on public.certificate_templates (campus_id);

create index if not exists certificates_enrolment_id_idx on public.certificates (enrolment_id);
create index if not exists certificates_participant_id_idx on public.certificates (participant_id);
create index if not exists certificates_programme_id_idx on public.certificates (programme_id);
create index if not exists certificates_campus_status_idx on public.certificates (campus_id, status);
create index if not exists certificates_template_id_idx on public.certificates (template_id);
create index if not exists certificates_director_user_id_idx on public.certificates (director_user_id);

create index if not exists director_approvals_cert_id_idx on public.director_approvals (certificate_id);
create index if not exists director_approvals_director_idx on public.director_approvals (director_user_id);
create index if not exists director_approvals_campus_idx on public.director_approvals (campus_id);

create index if not exists digital_signatures_director_idx on public.digital_signatures (director_user_id, is_active);
create index if not exists digital_signatures_campus_idx on public.digital_signatures (campus_id);

create index if not exists verifications_cert_id_idx on public.certificate_verifications (certificate_id);
create index if not exists verifications_serial_idx on public.certificate_verifications (serial_number_queried);

create index if not exists notifications_user_read_idx on public.notifications (user_id, is_read, created_at desc);
create index if not exists notifications_campus_id_idx on public.notifications (campus_id);
create index if not exists notifications_participant_id_idx on public.notifications (participant_id);

create index if not exists audit_logs_campus_created_idx on public.audit_logs (campus_id, created_at desc);
create index if not exists audit_logs_actor_idx on public.audit_logs (actor_user_id);
create index if not exists audit_logs_entity_idx on public.audit_logs (entity_type, entity_id);

-- Seed canonical roles immediately
insert into public.roles (code, name, description) values
  ('admin', 'System Administrator', 'Centralized system governance, multi-campus administration, reporting, and audit oversight'),
  ('director', 'Campus Director', 'Final approving authority with exclusive digital signature authorization'),
  ('program_assistant', 'Program Assistant', 'Registers participants individually or in bulk and maintains participant records prior to certificate generation'),
  ('lecturer', 'Lecturer', 'Confirms attendance, course completion, and academic clearance for assigned programmes'),
  ('finance', 'Finance Officer', 'Manages programme fees, records payments, calculates balances, and approves financial clearance'),
  ('ict', 'ICT Officer', 'Verifies eligibility, manages templates, generates certificates, and submits drafts to the Director'),
  ('participant', 'Student / Participant', 'Views personal clearance progress, receives notifications, and downloads approved signed certificates')
on conflict (code) do nothing;
