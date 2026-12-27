-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 004: Lower Kabete National Headquarters 3-Stage Final Approval
--                & Dual-Signature Workflow (Head of Certificate Production ->
--                Senior Director Academic Affairs -> Director General)
-- ============================================================================

-- 1. Expand allowed role codes to include the 3 Lower Kabete HQ roles
alter table public.roles drop constraint if exists roles_code_check;
alter table public.roles add constraint roles_code_check check (
  code in (
    'admin',
    'director',
    'program_assistant',
    'lecturer',
    'finance',
    'ict',
    'participant',
    'lk_certificate_head',
    'senior_director_academic',
    'director_general'
  )
);

insert into public.roles (code, name, description) values
  ('lk_certificate_head', 'Head of Certificate Production (Lower Kabete)', 'Checks certificates forwarded by Campus Directors across all campuses and submits verified batches to the Senior Director, Academic Affairs'),
  ('senior_director_academic', 'Senior Director, Academic Affairs (Lower Kabete)', 'Reviews Lower Kabete verified certificates, approves academic standards, applies Senior Director signature, and forwards to the Director General'),
  ('director_general', 'Director General (Lower Kabete)', 'Final approving authority for all KSG certificates; approval embeds both SDAA and Director General signatures and releases to the Participant Portal')
on conflict (code) do nothing;

-- 2. Expand allowed workflow & certificate statuses
alter table public.participant_enrolments drop constraint if exists participant_enrolments_workflow_status_check;
alter table public.participant_enrolments add constraint participant_enrolments_workflow_status_check check (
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
    'Awaiting Lower Kabete Verification',
    'Lower Kabete Rejected',
    'Awaiting Senior Director Academic Affairs',
    'Senior Director Academic Rejected',
    'Awaiting Director General Approval',
    'Director General Rejected',
    'Approved and Digitally Signed',
    'Certificate Available for Download'
  )
);

alter table public.certificates drop constraint if exists certificates_status_check;
alter table public.certificates add constraint certificates_status_check check (
  status in (
    'Certificate Draft',
    'Awaiting Director Approval',
    'Director Rejected',
    'Awaiting Lower Kabete Verification',
    'Lower Kabete Rejected',
    'Awaiting Senior Director Academic Affairs',
    'Senior Director Academic Rejected',
    'Awaiting Director General Approval',
    'Director General Rejected',
    'Approved and Digitally Signed',
    'Certificate Available for Download'
  )
);

-- 3. Add Lower Kabete HQ tracking & dual-signature columns to certificates
alter table public.certificates
  add column if not exists campus_director_approved_at timestamptz,
  add column if not exists campus_director_name text,
  add column if not exists lk_head_user_id uuid references public.users(id) on delete set null,
  add column if not exists lk_head_name text,
  add column if not exists lk_head_verified_at timestamptz,
  add column if not exists lk_head_comments text,
  add column if not exists sdaa_user_id uuid references public.users(id) on delete set null,
  add column if not exists sdaa_name text,
  add column if not exists sdaa_designation text,
  add column if not exists sdaa_signature_id uuid references public.digital_signatures(id) on delete set null,
  add column if not exists sdaa_approved_at timestamptz,
  add column if not exists sdaa_comments text,
  add column if not exists dg_user_id uuid references public.users(id) on delete set null,
  add column if not exists dg_name text,
  add column if not exists dg_designation text,
  add column if not exists dg_signature_id uuid references public.digital_signatures(id) on delete set null,
  add column if not exists dg_approved_at timestamptz,
  add column if not exists dg_comments text;

alter table public.director_approvals
  add column if not exists approval_stage text not null default 'campus_director'
  check (approval_stage in ('campus_director', 'lk_certificate_head', 'senior_director_academic', 'director_general'));

-- 4. Update RLS policies so Lower Kabete HQ roles can review certificates across ALL campuses
create policy "certificates_select_lower_kabete_hq" on public.certificates
  for select to authenticated
  using ((select private.has_any_role(array['lk_certificate_head', 'senior_director_academic', 'director_general'])));

create policy "certificates_update_lower_kabete_hq" on public.certificates
  for update to authenticated
  using ((select private.has_any_role(array['lk_certificate_head', 'senior_director_academic', 'director_general'])))
  with check ((select private.has_any_role(array['lk_certificate_head', 'senior_director_academic', 'director_general'])));

create policy "digital_signatures_hq_own" on public.digital_signatures
  for all to authenticated
  using (
    director_user_id = (select auth.uid())
    and (select private.has_any_role(array['senior_director_academic', 'director_general']))
  )
  with check (
    director_user_id = (select auth.uid())
    and (select private.has_any_role(array['senior_director_academic', 'director_general']))
  );

create policy "director_approvals_hq_select" on public.director_approvals
  for select to authenticated
  using ((select private.has_any_role(array['lk_certificate_head', 'senior_director_academic', 'director_general'])));

create policy "director_approvals_hq_insert" on public.director_approvals
  for insert to authenticated
  with check (
    director_user_id = (select auth.uid())
    and (select private.has_any_role(array['lk_certificate_head', 'senior_director_academic', 'director_general']))
  );

-- Activate Lower Kabete HQ campus
update public.campuses
   set is_active = true,
       director_name = 'Prof. Josephat Kiprono Mutai [DEMO]',
       director_designation = 'Director General, Kenya School of Government'
 where code = 'KSG-LKB';
