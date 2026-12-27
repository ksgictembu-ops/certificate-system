-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 006: Program Assistant-to-Class Assignments
-- Allows System Admins to assign specific Program Assistants to specific
-- Training Classes so each Program Assistant can register participants
-- strictly into their assigned classes.
-- ============================================================================

create table if not exists public.pa_class_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.training_classes(id) on delete cascade,
  pa_user_id uuid not null references public.users(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete cascade,
  assigned_by uuid references public.users(id) on delete set null,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  constraint pa_class_unique unique (class_id, pa_user_id)
);

create index if not exists idx_pa_class_assignments_class_id on public.pa_class_assignments(class_id);
create index if not exists idx_pa_class_assignments_pa_user_id on public.pa_class_assignments(pa_user_id);
create index if not exists idx_pa_class_assignments_campus_id on public.pa_class_assignments(campus_id);

grant select, insert, update, delete on table public.pa_class_assignments to authenticated;

alter table public.pa_class_assignments enable row level security;

create or replace function private.is_assigned_pa_for_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.pa_class_assignments pca
     where pca.class_id = p_class_id
       and pca.pa_user_id = (select auth.uid())
       and pca.is_active = true
  );
$$;

create policy "pa_class_assignments_select_authenticated" on public.pa_class_assignments
  for select to authenticated
  using (
    (select private.has_any_role(array['admin']))
    or pa_user_id = (select auth.uid())
    or campus_id = (select private.current_user_campus_id())
  );

create policy "pa_class_assignments_admin_manage" on public.pa_class_assignments
  for all to authenticated
  using ((select private.has_any_role(array['admin'])))
  with check ((select private.has_any_role(array['admin'])));

-- Restrict Program Assistant enrolment inserts to classes assigned to that PA
drop policy if exists "enrolments_pa_assigned_class_insert" on public.participant_enrolments;
create policy "enrolments_pa_assigned_class_insert" on public.participant_enrolments
  for insert to authenticated
  with check (
    (select private.has_any_role(array['admin', 'ict']))
    or (
      (select private.has_any_role(array['program_assistant']))
      and class_id is not null
      and (select private.is_assigned_pa_for_class(class_id))
    )
  );
