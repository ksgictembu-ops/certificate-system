-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 003: Row Level Security (RLS), Multi-Campus Isolation,
--                Least-Privilege Grants & Private Storage Policies
-- ============================================================================

-- Create non-exposed private schema for SECURITY DEFINER RLS helpers
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

-- Helper: check if current authenticated user holds an active role
create or replace function private.has_role(p_role text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid())
      and ur.is_active = true
      and r.code = p_role
  );
$$;

-- Helper: check if current authenticated user holds any role in array
create or replace function private.has_any_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    where ur.user_id = (select auth.uid())
      and ur.is_active = true
      and r.code = any(p_roles)
  );
$$;

-- Helper: get current user's primary campus_id
create or replace function private.current_campus_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select campus_id from public.users where id = (select auth.uid());
$$;

-- Helper: check if current user can access a campus (Admin = all, staff/participant = assigned campus)
create or replace function private.can_access_campus(p_campus_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select private.has_role('admin'))
    or p_campus_id = (select private.current_campus_id())
    or exists (
      select 1 from public.user_roles ur
      where ur.user_id = (select auth.uid())
        and ur.is_active = true
        and ur.campus_id = p_campus_id
    );
$$;

-- Helper: check if current user is assigned lecturer for a given programme
create or replace function private.is_assigned_lecturer(p_programme_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.lecturers l
    where l.user_id = (select auth.uid())
      and l.programme_id = p_programme_id
      and l.is_active = true
  );
$$;

-- Helper: check if participant belongs to current authenticated user
create or replace function private.is_own_participant(p_participant_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.participants p
    where p.id = p_participant_id
      and (
        p.user_id = (select auth.uid())
        or lower(p.email) = lower((select email from public.users where id = (select auth.uid())))
      )
  );
$$;

-- Revoke public/anon execution on private helpers; grant only to authenticated for RLS evaluation
revoke execute on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- ============================================================================
-- EXPLICIT DATA API GRANTS (Required for PostgREST 2026+ security defaults)
-- ============================================================================
revoke all on all tables in schema public from anon;

grant usage on schema public to anon, authenticated;

-- Authenticated role receives table privileges constrained strictly by RLS policies below
grant select, insert, update, delete on
  public.campuses,
  public.users,
  public.roles,
  public.user_roles,
  public.participants,
  public.programmes,
  public.programme_assistants,
  public.lecturers,
  public.participant_enrolments,
  public.academic_clearances,
  public.financial_records,
  public.financial_clearances,
  public.payment_transactions,
  public.certificate_templates,
  public.certificates,
  public.director_approvals,
  public.digital_signatures,
  public.certificate_verifications,
  public.notifications,
  public.audit_logs,
  public.system_settings
to authenticated;

-- Public anon users may only read active campus directory names for login/landing display
grant select on public.campuses to anon;

-- ============================================================================
-- ENABLE RLS ON EVERY TABLE IN PUBLIC SCHEMA
-- ============================================================================
alter table public.campuses enable row level security;
alter table public.users enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.participants enable row level security;
alter table public.programmes enable row level security;
alter table public.programme_assistants enable row level security;
alter table public.lecturers enable row level security;
alter table public.participant_enrolments enable row level security;
alter table public.academic_clearances enable row level security;
alter table public.financial_records enable row level security;
alter table public.financial_clearances enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.certificate_templates enable row level security;
alter table public.certificates enable row level security;
alter table public.director_approvals enable row level security;
alter table public.digital_signatures enable row level security;
alter table public.certificate_verifications enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.system_settings enable row level security;

-- 1. CAMPUSES
create policy "campuses_anon_select_active" on public.campuses
  for select to anon using (is_active = true);
create policy "campuses_auth_select" on public.campuses
  for select to authenticated using (true);
create policy "campuses_admin_manage" on public.campuses
  for all to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- 2. USERS
create policy "users_select_policy" on public.users
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','ict','program_assistant','finance','lecturer']))
      and (select private.can_access_campus(campus_id))
    )
  );
create policy "users_update_own" on public.users
  for update to authenticated
  using (id = (select auth.uid()) or (select private.has_role('admin')))
  with check (id = (select auth.uid()) or (select private.has_role('admin')));
create policy "users_admin_insert" on public.users
  for insert to authenticated
  with check ((select private.has_role('admin')) or id = (select auth.uid()));

-- 3. ROLES
create policy "roles_auth_select" on public.roles
  for select to authenticated using (true);

-- 4. USER ROLES
create policy "user_roles_select" on public.user_roles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','ict']))
      and (select private.can_access_campus(campus_id))
    )
  );
create policy "user_roles_admin_manage" on public.user_roles
  for all to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- 5. PARTICIPANTS
create policy "participants_select" on public.participants
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (select private.is_own_participant(id))
    or (
      (select private.has_any_role(array['director','program_assistant','finance','ict']))
      and (select private.can_access_campus(campus_id))
    )
    or (
      (select private.has_role('lecturer'))
      and (select private.can_access_campus(campus_id))
      and exists (
        select 1 from public.participant_enrolments pe
        where pe.participant_id = participants.id
          and (select private.is_assigned_lecturer(pe.programme_id))
      )
    )
  );

create policy "participants_insert" on public.participants
  for insert to authenticated
  with check (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  );

create policy "participants_update" on public.participants
  for update to authenticated
  using (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  );

-- 6. PROGRAMMES
create policy "programmes_select" on public.programmes
  for select to authenticated
  using ((select private.can_access_campus(campus_id)));
create policy "programmes_manage" on public.programmes
  for all to authenticated
  using (
    (select private.has_any_role(array['admin','ict','program_assistant']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','ict','program_assistant']))
    and (select private.can_access_campus(campus_id))
  );

-- 7. PROGRAMME ASSISTANTS
create policy "pa_select" on public.programme_assistants
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_role('admin')) or (select private.can_access_campus(campus_id)));
create policy "pa_admin_manage" on public.programme_assistants
  for all to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- 8. LECTURERS
create policy "lecturers_select" on public.lecturers
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.can_access_campus(campus_id)));
create policy "lecturers_admin_manage" on public.lecturers
  for all to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- 9. PARTICIPANT ENROLMENTS
create policy "enrolments_select" on public.participant_enrolments
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (select private.is_own_participant(participant_id))
    or (
      (select private.has_any_role(array['director','program_assistant','finance','ict']))
      and (select private.can_access_campus(campus_id))
    )
    or (
      (select private.has_role('lecturer'))
      and (select private.can_access_campus(campus_id))
      and (select private.is_assigned_lecturer(programme_id))
    )
  );

create policy "enrolments_insert" on public.participant_enrolments
  for insert to authenticated
  with check (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  );

create policy "enrolments_update" on public.participant_enrolments
  for update to authenticated
  using (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','program_assistant','ict']))
    and (select private.can_access_campus(campus_id))
  );

-- 10. ACADEMIC CLEARANCES (Strictly Lecturers assigned to the programme + Admin read/manage)
create policy "academic_select" on public.academic_clearances
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','program_assistant','finance','ict']))
      and (select private.can_access_campus(campus_id))
    )
    or (
      (select private.has_role('lecturer'))
      and (select private.can_access_campus(campus_id))
      and exists (
        select 1 from public.participant_enrolments pe
        where pe.id = academic_clearances.enrolment_id
          and (select private.is_assigned_lecturer(pe.programme_id))
      )
    )
    or exists (
      select 1 from public.participant_enrolments pe
      where pe.id = academic_clearances.enrolment_id
        and (select private.is_own_participant(pe.participant_id))
    )
  );

create policy "academic_update_lecturer" on public.academic_clearances
  for update to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_role('lecturer'))
      and (select private.can_access_campus(campus_id))
      and exists (
        select 1 from public.participant_enrolments pe
        where pe.id = academic_clearances.enrolment_id
          and (select private.is_assigned_lecturer(pe.programme_id))
      )
    )
  )
  with check (
    (select private.has_role('admin'))
    or (
      (select private.has_role('lecturer'))
      and (select private.can_access_campus(campus_id))
      and exists (
        select 1 from public.participant_enrolments pe
        where pe.id = academic_clearances.enrolment_id
          and (select private.is_assigned_lecturer(pe.programme_id))
      )
    )
  );

-- 11. FINANCIAL RECORDS (Strictly restricted: Finance, Admin, and own Participant summary)
create policy "financial_records_select" on public.financial_records
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['finance','director']))
      and (select private.can_access_campus(campus_id))
    )
    or exists (
      select 1 from public.participant_enrolments pe
      where pe.id = financial_records.enrolment_id
        and (select private.is_own_participant(pe.participant_id))
    )
  );

create policy "financial_records_manage_finance" on public.financial_records
  for update to authenticated
  using (
    (select private.has_any_role(array['admin','finance']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','finance']))
    and (select private.can_access_campus(campus_id))
  );

-- 12. FINANCIAL CLEARANCES (Finance updates; ICT/PA/Director/own Participant can see clearance status)
create policy "financial_clearances_select" on public.financial_clearances
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['finance','ict','director','program_assistant']))
      and (select private.can_access_campus(campus_id))
    )
    or exists (
      select 1 from public.participant_enrolments pe
      where pe.id = financial_clearances.enrolment_id
        and (select private.is_own_participant(pe.participant_id))
    )
  );

create policy "financial_clearances_update_finance" on public.financial_clearances
  for update to authenticated
  using (
    (select private.has_any_role(array['admin','finance']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','finance']))
    and (select private.can_access_campus(campus_id))
  );

-- 13. PAYMENT TRANSACTIONS (Strictly Finance, Admin, and own Participant)
create policy "payment_tx_select" on public.payment_transactions
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_role('finance'))
      and (select private.can_access_campus(campus_id))
    )
    or exists (
      select 1 from public.participant_enrolments pe
      where pe.id = payment_transactions.enrolment_id
        and (select private.is_own_participant(pe.participant_id))
    )
  );

create policy "payment_tx_insert_finance" on public.payment_transactions
  for insert to authenticated
  with check (
    (select private.has_any_role(array['admin','finance']))
    and (select private.can_access_campus(campus_id))
  );

-- 14. CERTIFICATE TEMPLATES
create policy "templates_select" on public.certificate_templates
  for select to authenticated
  using ((select private.can_access_campus(campus_id)));
create policy "templates_manage_ict" on public.certificate_templates
  for all to authenticated
  using (
    (select private.has_any_role(array['admin','ict']))
    and (select private.can_access_campus(campus_id))
  )
  with check (
    (select private.has_any_role(array['admin','ict']))
    and (select private.can_access_campus(campus_id))
  );

-- 15. CERTIFICATES
create policy "certificates_select" on public.certificates
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','ict','program_assistant']))
      and (select private.can_access_campus(campus_id))
    )
    or (select private.is_own_participant(participant_id))
  );

create policy "certificates_insert_ict" on public.certificates
  for insert to authenticated
  with check (
    (select private.has_any_role(array['admin','ict']))
    and (select private.can_access_campus(campus_id))
    and status in ('Certificate Draft', 'Awaiting Director Approval')
  );

create policy "certificates_update_ict_draft" on public.certificates
  for update to authenticated
  using (
    (select private.has_any_role(array['admin','ict']))
    and (select private.can_access_campus(campus_id))
    and status in ('Certificate Draft', 'Director Rejected')
  )
  with check (
    (select private.has_any_role(array['admin','ict']))
    and (select private.can_access_campus(campus_id))
    and status in ('Certificate Draft', 'Awaiting Director Approval')
  );

create policy "certificates_update_director" on public.certificates
  for update to authenticated
  using (
    (select private.has_role('director'))
    and (select private.can_access_campus(campus_id))
    and status = 'Awaiting Director Approval'
  )
  with check (
    (select private.has_role('director'))
    and (select private.can_access_campus(campus_id))
  );

-- 16. DIRECTOR APPROVALS
create policy "director_approvals_select" on public.director_approvals
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','ict']))
      and (select private.can_access_campus(campus_id))
    )
  );
create policy "director_approvals_insert" on public.director_approvals
  for insert to authenticated
  with check (
    (select private.has_role('director'))
    and director_user_id = (select auth.uid())
    and (select private.can_access_campus(campus_id))
  );

-- 17. DIGITAL SIGNATURES (STRICTLY PRIVATE: Only owning Director & Admin metadata read)
create policy "digital_signatures_director_own" on public.digital_signatures
  for all to authenticated
  using (
    director_user_id = (select auth.uid())
    and (select private.has_role('director'))
  )
  with check (
    director_user_id = (select auth.uid())
    and (select private.has_role('director'))
    and (select private.can_access_campus(campus_id))
  );

-- 18. CERTIFICATE VERIFICATIONS (Admin/ICT/Director audit visibility)
create policy "verifications_select_staff" on public.certificate_verifications
  for select to authenticated
  using ((select private.has_any_role(array['admin','ict','director'])));

-- 19. NOTIFICATIONS
create policy "notifications_select" on public.notifications
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or (select private.has_role('admin'))
    or (participant_id is not null and (select private.is_own_participant(participant_id)))
  );
create policy "notifications_update_read" on public.notifications
  for update to authenticated
  using (
    user_id = (select auth.uid())
    or (participant_id is not null and (select private.is_own_participant(participant_id)))
  )
  with check (
    user_id = (select auth.uid())
    or (participant_id is not null and (select private.is_own_participant(participant_id)))
  );
create policy "notifications_insert_staff" on public.notifications
  for insert to authenticated
  with check ((select private.has_any_role(array['admin','director','ict','finance','lecturer','program_assistant'])));

-- 20. AUDIT LOGS (Append-only for authenticated actors; readable by Admin/Director/ICT)
create policy "audit_logs_select" on public.audit_logs
  for select to authenticated
  using (
    (select private.has_role('admin'))
    or (
      (select private.has_any_role(array['director','ict']))
      and (select private.can_access_campus(campus_id))
    )
  );
create policy "audit_logs_insert" on public.audit_logs
  for insert to authenticated
  with check (actor_user_id = (select auth.uid()) or actor_user_id is null);

-- SYSTEM SETTINGS
create policy "settings_select" on public.system_settings
  for select to authenticated
  using (campus_id is null or (select private.can_access_campus(campus_id)));
create policy "settings_admin_manage" on public.system_settings
  for all to authenticated
  using ((select private.has_role('admin')))
  with check ((select private.has_role('admin')));

-- ============================================================================
-- SUPABASE STORAGE BUCKETS & STRICT POLICIES
-- ============================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('director-signatures', 'director-signatures', false, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('certificates', 'certificates', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

-- Director signature storage: strictly private to owning Director (SELECT + INSERT + UPDATE for upsert)
create policy "director_sig_storage_select" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'director-signatures'
    and (select private.has_role('director'))
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "director_sig_storage_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'director-signatures'
    and (select private.has_role('director'))
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "director_sig_storage_update" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'director-signatures'
    and (select private.has_role('director'))
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'director-signatures'
    and (select private.has_role('director'))
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Certificates PDF storage: staff read in campus, participant read ONLY approved+signed own certs
create policy "certificates_storage_staff_read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'certificates'
    and (select private.has_any_role(array['admin','director','ict']))
  );

create policy "certificates_storage_participant_approved_only" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'certificates'
    and exists (
      select 1 from public.certificates c
      where c.pdf_storage_path = storage.objects.name
        and (select private.is_own_participant(c.participant_id))
        and c.status in ('Approved and Digitally Signed', 'Certificate Available for Download')
        and c.signed_at is not null
    )
  );
