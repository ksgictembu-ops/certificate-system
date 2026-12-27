-- ============================================================================
-- KENYA SCHOOL OF GOVERNMENT — ONLINE CERTIFICATE MANAGEMENT SYSTEM
-- Migration 002: Automated Workflow Triggers, Eligibility Guardrails,
--                Cryptographic Signing Protections, and Public Verification RPC
-- ============================================================================

-- Helper: auto-update updated_at timestamp
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Apply updated_at triggers
do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'campuses', 'users', 'participants', 'programmes', 'participant_enrolments',
    'academic_clearances', 'financial_records', 'financial_clearances',
    'certificate_templates', 'certificates', 'digital_signatures', 'system_settings'
  ] loop
    execute format('drop trigger if exists trg_%s_updated_at on public.%I', tbl, tbl);
    execute format(
      'create trigger trg_%s_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      tbl, tbl
    );
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- Auto-initialize clearance & financial rows whenever a participant enrols
-- ----------------------------------------------------------------------------
create or replace function public.init_enrolment_clearances()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_default_fee numeric(12,2);
  v_fin_record_id uuid;
begin
  select coalesce(default_fee, 0.00)
    into v_default_fee
    from public.programmes
   where id = new.programme_id;

  insert into public.academic_clearances (enrolment_id, campus_id, status)
  values (new.id, new.campus_id, 'Pending')
  on conflict (enrolment_id) do nothing;

  insert into public.financial_records (enrolment_id, campus_id, total_programme_fees, total_amount_paid, payment_status)
  values (
    new.id,
    new.campus_id,
    coalesce(v_default_fee, 0.00),
    0.00,
    case when coalesce(v_default_fee, 0.00) = 0 then 'Fully Paid' else 'Pending' end
  )
  on conflict (enrolment_id) do nothing
  returning id into v_fin_record_id;

  if v_fin_record_id is null then
    select id into v_fin_record_id from public.financial_records where enrolment_id = new.id;
  end if;

  insert into public.financial_clearances (enrolment_id, financial_record_id, campus_id, status, meets_requirement)
  values (
    new.id,
    v_fin_record_id,
    new.campus_id,
    case when coalesce(v_default_fee, 0.00) = 0 then 'Fully Paid' else 'Pending' end,
    (coalesce(v_default_fee, 0.00) = 0)
  )
  on conflict (enrolment_id) do nothing;

  return new;
end;
$$;

drop trigger if exists trg_init_enrolment_clearances on public.participant_enrolments;
create trigger trg_init_enrolment_clearances
  after insert on public.participant_enrolments
  for each row execute function public.init_enrolment_clearances();

-- ----------------------------------------------------------------------------
-- Recompute financial_records totals when payment_transactions change
-- ----------------------------------------------------------------------------
create or replace function public.recalculate_financial_record()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record_id uuid;
  v_total_paid numeric(12,2);
  v_total_fees numeric(12,2);
  v_campus_id uuid;
  v_min_pct numeric(5,2);
  v_payment_status text;
  v_meets boolean;
begin
  v_record_id := coalesce(new.financial_record_id, old.financial_record_id);

  select coalesce(sum(amount_paid), 0.00)
    into v_total_paid
    from public.payment_transactions
   where financial_record_id = v_record_id;

  select total_programme_fees, campus_id
    into v_total_fees, v_campus_id
    from public.financial_records
   where id = v_record_id;

  select coalesce(min_payment_percentage, 100.00)
    into v_min_pct
    from public.campuses
   where id = v_campus_id;

  if v_total_fees = 0 or v_total_paid >= v_total_fees then
    v_payment_status := 'Fully Paid';
  elsif v_total_paid > 0 then
    v_payment_status := 'Partially Paid';
  else
    v_payment_status := 'Pending';
  end if;

  v_meets := (v_total_fees = 0) or ((v_total_paid / nullif(v_total_fees, 0)) * 100.0 >= v_min_pct);

  update public.financial_records
     set total_amount_paid = v_total_paid,
         payment_status = v_payment_status
   where id = v_record_id;

  update public.financial_clearances
     set meets_requirement = v_meets,
         status = case
           when status in ('Approved', 'Rejected') then status
           else v_payment_status
         end
   where financial_record_id = v_record_id;

  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_recalculate_financial_record on public.payment_transactions;
create trigger trg_recalculate_financial_record
  after insert or update or delete on public.payment_transactions
  for each row execute function public.recalculate_financial_record();

-- Also recompute payment_status & meets_requirement when total_programme_fees updates
create or replace function public.sync_financial_record_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_min_pct numeric(5,2);
  v_meets boolean;
begin
  select coalesce(min_payment_percentage, 100.00)
    into v_min_pct
    from public.campuses
   where id = new.campus_id;

  if new.total_programme_fees = 0 or new.total_amount_paid >= new.total_programme_fees then
    new.payment_status := 'Fully Paid';
  elsif new.total_amount_paid > 0 then
    new.payment_status := 'Partially Paid';
  else
    new.payment_status := 'Pending';
  end if;

  v_meets := (new.total_programme_fees = 0)
             or ((new.total_amount_paid / nullif(new.total_programme_fees, 0)) * 100.0 >= v_min_pct);

  update public.financial_clearances
     set meets_requirement = v_meets,
         status = case
           when status in ('Approved', 'Rejected') then status
           else new.payment_status
         end
   where financial_record_id = new.id;

  return new;
end;
$$;

drop trigger if exists trg_sync_financial_record_status on public.financial_records;
create trigger trg_sync_financial_record_status
  before update of total_programme_fees, total_amount_paid on public.financial_records
  for each row execute function public.sync_financial_record_status();

-- ----------------------------------------------------------------------------
-- Enforce institutional payment threshold before approving financial clearance
-- ----------------------------------------------------------------------------
create or replace function public.enforce_financial_clearance_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fees numeric(12,2);
  v_paid numeric(12,2);
  v_min_pct numeric(5,2);
  v_meets boolean;
begin
  select fr.total_programme_fees, fr.total_amount_paid, coalesce(c.min_payment_percentage, 100.00)
    into v_fees, v_paid, v_min_pct
    from public.financial_records fr
    join public.campuses c on c.id = fr.campus_id
   where fr.id = new.financial_record_id;

  v_meets := (v_fees = 0) or ((v_paid / nullif(v_fees, 0)) * 100.0 >= v_min_pct);
  new.meets_requirement := v_meets;

  if new.status = 'Approved' and not v_meets then
    raise exception 'Financial clearance cannot be approved: participant has not met the institutional payment threshold (% percent required).', v_min_pct;
  end if;

  if new.status = 'Rejected' and (new.comments is null or length(trim(new.comments)) = 0) then
    raise exception 'Rejection comments are required when rejecting financial clearance.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_financial_clearance_rules on public.financial_clearances;
create trigger trg_enforce_financial_clearance_rules
  before insert or update on public.financial_clearances
  for each row execute function public.enforce_financial_clearance_rules();

-- Enforce academic rejection comments & approval checklist
create or replace function public.enforce_academic_clearance_rules()
returns trigger
language plpgsql
as $$
begin
  if new.status = 'Approved' and (not new.attended_training or not new.completed_course or not new.fulfilled_requirements) then
    raise exception 'Academic clearance cannot be approved unless attendance, course completion, and academic requirements are all confirmed.';
  end if;
  if new.status = 'Rejected' and (new.comments is null or length(trim(new.comments)) = 0) then
    raise exception 'Rejection comments are required when rejecting academic clearance.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_academic_clearance_rules on public.academic_clearances;
create trigger trg_enforce_academic_clearance_rules
  before insert or update on public.academic_clearances
  for each row execute function public.enforce_academic_clearance_rules();

-- ----------------------------------------------------------------------------
-- Centralized Workflow Status Computation
-- Maintains independent academic_status and financial_status!
-- ----------------------------------------------------------------------------
create or replace function public.compute_enrolment_workflow_status(p_enrolment_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acad text;
  v_fin text;
  v_cert_status text;
  v_next_status text;
begin
  select coalesce(status, 'Pending') into v_acad
    from public.academic_clearances where enrolment_id = p_enrolment_id;

  select coalesce(status, 'Pending') into v_fin
    from public.financial_clearances where enrolment_id = p_enrolment_id;

  select status into v_cert_status
    from public.certificates
   where enrolment_id = p_enrolment_id
   order by created_at desc
   limit 1;

  if v_cert_status is not null then
    v_next_status := v_cert_status;
  elsif v_acad = 'Rejected' then
    v_next_status := 'Academic Clearance Rejected';
  elsif v_fin = 'Rejected' then
    v_next_status := 'Financial Clearance Rejected';
  elsif v_acad = 'Approved' and v_fin = 'Approved' then
    v_next_status := 'Eligible for Certificate Generation';
  elsif v_acad = 'Approved' and v_fin <> 'Approved' then
    v_next_status := 'Awaiting Financial Clearance';
  elsif v_acad <> 'Approved' and v_fin = 'Approved' then
    v_next_status := 'Awaiting Academic Clearance';
  else
    v_next_status := 'Awaiting Academic Clearance';
  end if;

  update public.participant_enrolments
     set academic_status = coalesce(v_acad, 'Pending'),
         financial_status = coalesce(v_fin, 'Pending'),
         workflow_status = v_next_status
   where id = p_enrolment_id;
end;
$$;

create or replace function public.trg_sync_workflow_from_clearance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.compute_enrolment_workflow_status(new.enrolment_id);
  return new;
end;
$$;

drop trigger if exists trg_academic_sync_workflow on public.academic_clearances;
create trigger trg_academic_sync_workflow
  after insert or update of status on public.academic_clearances
  for each row execute function public.trg_sync_workflow_from_clearance();

drop trigger if exists trg_financial_sync_workflow on public.financial_clearances;
create trigger trg_financial_sync_workflow
  after insert or update of status on public.financial_clearances
  for each row execute function public.trg_sync_workflow_from_clearance();

drop trigger if exists trg_certificate_sync_workflow on public.certificates;
create trigger trg_certificate_sync_workflow
  after insert or update of status on public.certificates
  for each row execute function public.trg_sync_workflow_from_clearance();

-- ----------------------------------------------------------------------------
-- HARD DATABASE GUARDRAIL: Block certificate generation unless ALL 5 checks pass
-- ----------------------------------------------------------------------------
create or replace function public.enforce_certificate_eligibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acad text;
  v_fin text;
  v_full_name text;
  v_reg_no text;
  v_email text;
  v_existing_count integer;
begin
  select ac.status into v_acad
    from public.academic_clearances ac where ac.enrolment_id = new.enrolment_id;

  select fc.status into v_fin
    from public.financial_clearances fc where fc.enrolment_id = new.enrolment_id;

  select p.full_name, p.registration_number, p.email
    into v_full_name, v_reg_no, v_email
    from public.participants p where p.id = new.participant_id;

  if v_full_name is null or length(trim(v_full_name)) = 0
     or v_reg_no is null or length(trim(v_reg_no)) = 0
     or v_email is null or length(trim(v_email)) = 0 then
    raise exception 'Participant required information is incomplete; certificate generation blocked.';
  end if;

  if coalesce(v_acad, 'Pending') <> 'Approved' then
    raise exception 'Academic clearance is not approved (current status: %); certificate generation blocked.', coalesce(v_acad, 'Pending');
  end if;

  if coalesce(v_fin, 'Pending') <> 'Approved' then
    raise exception 'Financial clearance is not approved (current status: %); certificate generation blocked.', coalesce(v_fin, 'Pending');
  end if;

  select count(*) into v_existing_count
    from public.certificates
   where enrolment_id = new.enrolment_id
     and status <> 'Director Rejected';

  if v_existing_count > 0 and (not new.is_replacement or new.replacement_reason is null or length(trim(new.replacement_reason)) = 0) then
    raise exception 'Participant already has an active certificate for this programme. Authorize a replacement with a valid reason to reissue.';
  end if;

  -- ICT cannot directly insert pre-approved or signed certificates
  if new.status in ('Approved and Digitally Signed', 'Certificate Available for Download')
     and current_setting('role', true) <> 'service_role' then
    raise exception 'Certificates cannot be created as approved or digitally signed directly. Director approval workflow is mandatory.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_certificate_eligibility on public.certificates;
create trigger trg_enforce_certificate_eligibility
  before insert on public.certificates
  for each row execute function public.enforce_certificate_eligibility();

-- Protect finalized certificates from unauthorized tampering
create or replace function public.enforce_certificate_immutability()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Once digitally signed, core certificate content & cryptographic fields are immutable
  if old.status in ('Approved and Digitally Signed', 'Certificate Available for Download')
     and current_setting('role', true) <> 'service_role' then
    if new.recipient_name <> old.recipient_name
       or new.programme_title <> old.programme_title
       or new.serial_number <> old.serial_number
       or new.pdf_sha256_hash is distinct from old.pdf_sha256_hash
       or new.cryptographic_signature is distinct from old.cryptographic_signature
       or new.signed_at is distinct from old.signed_at then
      raise exception 'Signed certificates are immutable and cannot be modified.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_certificate_immutability on public.certificates;
create trigger trg_enforce_certificate_immutability
  before update on public.certificates
  for each row execute function public.enforce_certificate_immutability();

-- Prevent editing participant core details after an active certificate exists (for non-admin/non-ICT)
create or replace function public.check_participant_edit_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_has_cert boolean;
  v_is_admin boolean;
begin
  if new.full_name is distinct from old.full_name or new.registration_number is distinct from old.registration_number then
    select exists(
      select 1 from public.certificates c
      where c.participant_id = old.id
        and c.status in ('Approved and Digitally Signed', 'Certificate Available for Download')
    ) into v_has_cert;

    select exists(
      select 1 from public.user_roles ur
      join public.roles r on r.id = ur.role_id
      where ur.user_id = (select auth.uid()) and r.code = 'admin' and ur.is_active = true
    ) into v_is_admin;

    if v_has_cert and not coalesce(v_is_admin, false) and current_setting('role', true) <> 'service_role' then
      raise exception 'Participant identity details cannot be modified after a certificate has been approved and digitally signed.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_check_participant_edit_lock on public.participants;
create trigger trg_check_participant_edit_lock
  before update on public.participants
  for each row execute function public.check_participant_edit_lock();

-- ----------------------------------------------------------------------------
-- PUBLIC CERTIFICATE VERIFICATION RPC (Zero PII leakage)
-- ----------------------------------------------------------------------------
create or replace function public.verify_certificate_by_serial(
  p_serial text,
  p_via text default 'serial'
)
returns table (
  is_valid boolean,
  verification_status text,
  serial_number text,
  participant_name text,
  programme_name text,
  certificate_type text,
  campus_name text,
  completion_date date,
  training_duration text,
  issuing_institution text,
  director_approval_status text,
  director_name text,
  director_designation text,
  approved_at timestamptz,
  signing_algorithm text,
  signing_cert_fingerprint text,
  signing_cert_subject text,
  pdf_sha256_hash text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cert record;
  v_clean_serial text;
  v_result text;
begin
  v_clean_serial := upper(trim(coalesce(p_serial, '')));

  select
    c.*,
    camp.name as campus_display_name
  into v_cert
  from public.certificates c
  join public.campuses camp on camp.id = c.campus_id
  where upper(c.serial_number) = v_clean_serial
     or upper(c.verification_code) = v_clean_serial
  limit 1;

  if not found then
    v_result := 'not_found';
    insert into public.certificate_verifications (
      certificate_id, serial_number_queried, verification_result, verified_via
    ) values (
      null, v_clean_serial, v_result, case when p_via in ('serial', 'qr', 'pdf_hash') then p_via else 'serial' end
    );

    return query select
      false,
      'Certificate Not Found'::text,
      v_clean_serial,
      null::text, null::text, null::text, null::text, null::date, null::text,
      'Kenya School of Government'::text,
      'Not Found'::text,
      null::text, null::text, null::timestamptz, null::text, null::text, null::text, null::text;
    return;
  end if;

  if v_cert.status not in ('Approved and Digitally Signed', 'Certificate Available for Download')
     or v_cert.signed_at is null then
    v_result := 'not_approved';
    insert into public.certificate_verifications (
      certificate_id, serial_number_queried, verification_result, verified_via
    ) values (
      v_cert.id, v_clean_serial, v_result, case when p_via in ('serial', 'qr', 'pdf_hash') then p_via else 'serial' end
    );

    return query select
      false,
      'Certificate Not Officially Approved or Signed'::text,
      v_cert.serial_number,
      null::text, null::text, null::text, null::text, null::date, null::text,
      'Kenya School of Government'::text,
      'Pending Official Authorization'::text,
      null::text, null::text, null::timestamptz, null::text, null::text, null::text, null::text;
    return;
  end if;

  v_result := 'valid';
  insert into public.certificate_verifications (
    certificate_id, serial_number_queried, verification_result, verified_via
  ) values (
    v_cert.id, v_cert.serial_number, v_result, case when p_via in ('serial', 'qr', 'pdf_hash') then p_via else 'serial' end
  );

  return query select
    true,
    'Authentic & Digitally Signed'::text,
    v_cert.serial_number,
    v_cert.recipient_name,
    v_cert.programme_title,
    v_cert.certificate_type,
    v_cert.campus_display_name,
    v_cert.completion_date,
    v_cert.training_duration,
    'Kenya School of Government'::text,
    'Approved and Digitally Signed'::text,
    v_cert.director_name,
    v_cert.director_designation,
    v_cert.approved_at,
    v_cert.signing_algorithm,
    v_cert.signing_cert_fingerprint,
    v_cert.signing_cert_subject,
    v_cert.pdf_sha256_hash;
end;
$$;

grant execute on function public.verify_certificate_by_serial(text, text) to anon, authenticated;
