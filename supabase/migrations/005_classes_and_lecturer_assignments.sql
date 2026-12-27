-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 005: Training Classes & Lecturer-to-Class Assignments
-- Allows System Admins to create Classes/Intakes, assign specific Lecturers
-- to each Class, register Participants into a Class, and strictly scope
-- Lecturer Academic Clearance approvals to participants in their assigned Classes.
-- ============================================================================

-- 1. Training Classes table (each class belongs to a Campus & Programme)
create table if not exists public.training_classes (
  id uuid primary key default gen_random_uuid(),
  campus_id uuid not null references public.campuses(id) on delete cascade,
  programme_id uuid not null references public.programmes(id) on delete cascade,
  code text not null,
  name text not null,
  room_or_venue text,
  training_start_date date,
  training_completion_date date,
  is_active boolean not null default true,
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint training_classes_campus_code_unique unique (campus_id, code),
  constraint training_classes_dates_check check (
    training_completion_date is null
    or training_start_date is null
    or training_completion_date >= training_start_date
  )
);

create index if not exists idx_training_classes_campus_id on public.training_classes(campus_id);
create index if not exists idx_training_classes_programme_id on public.training_classes(programme_id);

-- 2. Lecturer-to-Class Assignments join table
create table if not exists public.lecturer_class_assignments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.training_classes(id) on delete cascade,
  lecturer_user_id uuid not null references public.users(id) on delete cascade,
  campus_id uuid not null references public.campuses(id) on delete cascade,
  assigned_by uuid references public.users(id) on delete set null,
  is_active boolean not null default true,
  assigned_at timestamptz not null default now(),
  constraint lecturer_class_unique unique (class_id, lecturer_user_id)
);

create index if not exists idx_lecturer_class_assignments_class_id on public.lecturer_class_assignments(class_id);
create index if not exists idx_lecturer_class_assignments_lecturer_id on public.lecturer_class_assignments(lecturer_user_id);
create index if not exists idx_lecturer_class_assignments_campus_id on public.lecturer_class_assignments(campus_id);

-- 3. Link participant enrolments to a specific Training Class
alter table public.participant_enrolments
  add column if not exists class_id uuid references public.training_classes(id) on delete set null;

create index if not exists idx_participant_enrolments_class_id on public.participant_enrolments(class_id);

-- 4. Explicit Postgres grants for PostgREST authenticated role
grant select, insert, update, delete on table public.training_classes to authenticated;
grant select, insert, update, delete on table public.lecturer_class_assignments to authenticated;

-- 5. Enable Row Level Security (RLS)
alter table public.training_classes enable row level security;
alter table public.lecturer_class_assignments enable row level security;

-- Helper function: checks whether the current authenticated lecturer is assigned to a specific enrolment's class
-- (falls back to programme assignment only for legacy enrolments without a class_id)
create or replace function private.is_assigned_lecturer_for_enrolment(p_enrolment_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
      from public.participant_enrolments pe
     where pe.id = p_enrolment_id
       and (
         (
           pe.class_id is not null
           and exists (
             select 1
               from public.lecturer_class_assignments lca
              where lca.class_id = pe.class_id
                and lca.lecturer_user_id = (select auth.uid())
                and lca.is_active = true
           )
         )
         or (
           pe.class_id is null
           and exists (
             select 1
               from public.lecturers l
              where l.programme_id = pe.programme_id
                and l.user_id = (select auth.uid())
                and l.is_active = true
           )
         )
       )
  );
$$;

-- RLS Policies for training_classes
create policy "training_classes_select_authenticated" on public.training_classes
  for select to authenticated
  using (
    (select private.has_any_role(array['admin', 'lk_certificate_head', 'senior_director_academic', 'director_general']))
    or campus_id = (select private.current_user_campus_id())
  );

create policy "training_classes_admin_manage" on public.training_classes
  for all to authenticated
  using ((select private.has_any_role(array['admin'])))
  with check ((select private.has_any_role(array['admin'])));

-- RLS Policies for lecturer_class_assignments
create policy "lecturer_class_assignments_select_authenticated" on public.lecturer_class_assignments
  for select to authenticated
  using (
    (select private.has_any_role(array['admin']))
    or lecturer_user_id = (select auth.uid())
    or campus_id = (select private.current_user_campus_id())
  );

create policy "lecturer_class_assignments_admin_manage" on public.lecturer_class_assignments
  for all to authenticated
  using ((select private.has_any_role(array['admin'])))
  with check ((select private.has_any_role(array['admin'])));

-- Update academic_clearances lecturer policies to strictly enforce Class assignment
drop policy if exists "academic_clearances_lecturer_select" on public.academic_clearances;
create policy "academic_clearances_lecturer_select" on public.academic_clearances
  for select to authenticated
  using (
    (select private.has_any_role(array['lecturer']))
    and (select private.is_assigned_lecturer_for_enrolment(enrolment_id))
  );

drop policy if exists "academic_clearances_lecturer_update" on public.academic_clearances;
create policy "academic_clearances_lecturer_update" on public.academic_clearances
  for update to authenticated
  using (
    (select private.has_any_role(array['lecturer']))
    and (select private.is_assigned_lecturer_for_enrolment(enrolment_id))
  )
  with check (
    (select private.has_any_role(array['lecturer']))
    and (select private.is_assigned_lecturer_for_enrolment(enrolment_id))
  );
