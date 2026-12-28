-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 007: Enterprise Security Hardening, Self-Defense Tables,
--                Immutable Tamper-Evident Audit Hash Chain & 1M-Scale Indexes
-- ============================================================================

-- 1. User-level session token version & account lockout columns
alter table public.users
  add column if not exists token_version integer not null default 1,
  add column if not exists failed_login_attempts integer not null default 0,
  add column if not exists locked_until timestamptz,
  add column if not exists last_login_at timestamptz,
  add column if not exists last_login_ip text;

-- 2. Tamper-evident cryptographic hash chain on audit_logs (append-only ledger)
alter table public.audit_logs
  add column if not exists prev_hash text,
  add column if not exists entry_hash text;

create or replace function private.prevent_audit_log_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Security policy violation: audit_logs is immutable and append-only.';
end;
$$;

drop trigger if exists trg_audit_logs_immutable_update on public.audit_logs;
create trigger trg_audit_logs_immutable_update
  before update or delete on public.audit_logs
  for each row execute function private.prevent_audit_log_mutation();

-- 3. Security Incidents & Intrusion Detection Table
create table if not exists public.security_incidents (
  id uuid primary key default gen_random_uuid(),
  severity text not null check (severity in ('low', 'medium', 'high', 'critical')),
  category text not null,
  client_ip text,
  actor_user_id uuid references public.users(id) on delete set null,
  request_method text,
  request_path text,
  summary text not null,
  evidence jsonb not null default '{}'::jsonb,
  auto_action_taken text,
  resolved boolean not null default false,
  resolved_by uuid references public.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

-- 4. Automated IP Quarantine / Self-Protection Blocklist
create table if not exists public.security_blocked_ips (
  ip_address text primary key,
  reason text not null,
  threat_score integer not null default 30,
  blocked_at timestamptz not null default now(),
  expires_at timestamptz,
  is_permanent boolean not null default false,
  blocked_by text not null default 'AUTO_DEFENSE'
);

-- 5. Brute-Force Login Telemetry Table
create table if not exists public.security_login_attempts (
  id uuid primary key default gen_random_uuid(),
  identifier text not null,
  client_ip text not null,
  succeeded boolean not null default false,
  reason text,
  created_at timestamptz not null default now()
);

-- Explicit PostgREST grants (strictly admin-accessible via RLS)
grant select, insert, update on table public.security_incidents to authenticated;
grant select, insert, update, delete on table public.security_blocked_ips to authenticated;
grant select, insert on table public.security_login_attempts to authenticated;

alter table public.security_incidents enable row level security;
alter table public.security_blocked_ips enable row level security;
alter table public.security_login_attempts enable row level security;

create policy "security_incidents_admin_only" on public.security_incidents
  for all to authenticated
  using ((select private.has_any_role(array['admin'])))
  with check ((select private.has_any_role(array['admin'])));

create policy "security_blocked_ips_admin_only" on public.security_blocked_ips
  for all to authenticated
  using ((select private.has_any_role(array['admin'])))
  with check ((select private.has_any_role(array['admin'])));

create policy "security_login_attempts_admin_only" on public.security_login_attempts
  for select to authenticated
  using ((select private.has_any_role(array['admin'])));

-- 6. High-Concurrency Scale Indexes (Optimized for 1,000,000+ users & records)
create index if not exists idx_security_incidents_created on public.security_incidents(created_at desc);
create index if not exists idx_security_incidents_ip on public.security_incidents(client_ip, created_at desc);
create index if not exists idx_security_login_attempts_lookup on public.security_login_attempts(identifier, client_ip, created_at desc);

create index if not exists idx_participants_campus_reg on public.participants(campus_id, registration_number);
create index if not exists idx_participants_email_lower on public.participants(lower(email));
create index if not exists idx_participants_user_id on public.participants(user_id);

create index if not exists idx_enrolments_campus_status_created on public.participant_enrolments(campus_id, workflow_status, created_at desc);
create index if not exists idx_enrolments_class_acad on public.participant_enrolments(class_id, academic_status);

create index if not exists idx_certificates_serial_upper on public.certificates(upper(serial_number));
create index if not exists idx_certificates_status_updated on public.certificates(status, updated_at desc);
create index if not exists idx_certificates_campus_status on public.certificates(campus_id, status);
create index if not exists idx_certificates_participant on public.certificates(participant_id, status);

create index if not exists idx_notifications_user_unread on public.notifications(user_id, is_read, created_at desc);
create index if not exists idx_audit_logs_campus_created on public.audit_logs(campus_id, created_at desc);
create index if not exists idx_audit_logs_action_created on public.audit_logs(action, created_at desc);
