// ============================================================================
// SUPABASE CLOUD ADAPTER (PostgREST + RLS + Storage + Edge Functions)
// Automatically used whenever VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set
// ============================================================================

import { supabase } from './supabase';
import type {
  AcademicClearanceItem,
  AuditLogItem,
  Campus,
  CertificateRecord,
  CertificateTemplate,
  DashboardSummary,
  DirectorApprovalLog,
  EligibilityItem,
  FinancialClearanceItem,
  NotificationItem,
  ParticipantRecord,
  Programme,
} from '../types';

function db() {
  if (!supabase) throw new Error('Supabase client is not configured.');
  return supabase;
}

export const supabaseAdapter = {
  async getCampuses(): Promise<Campus[]> {
    const { data, error } = await db().from('campuses').select('*').order('is_pilot', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []) as Campus[];
  },

  async createCampus(payload: Partial<Campus>) {
    const { data, error } = await db().from('campuses').insert(payload).select('id').single();
    if (error) throw new Error(error.message);
    return { ok: true, id: data.id };
  },

  async updateCampus(id: string, payload: Partial<Campus>) {
    const { error } = await db().from('campuses').update(payload).eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getProgrammes(campusId?: string): Promise<Programme[]> {
    let q = db().from('programmes').select('*').order('title');
    if (campusId && campusId !== 'all') q = q.eq('campus_id', campusId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []) as Programme[];
  },

  async createProgramme(payload: Partial<Programme>) {
    const { data, error } = await db().from('programmes').insert(payload).select('id').single();
    if (error) throw new Error(error.message);
    return { ok: true, id: data.id };
  },

  async getParticipants(params: { search?: string; status?: string; programme_id?: string; campus_id?: string }): Promise<ParticipantRecord[]> {
    let q = db()
      .from('participant_enrolments')
      .select(`
        id, programme_id, campus_id, training_start_date, training_completion_date, cohort,
        workflow_status, academic_status, financial_status, created_at,
        participants!inner(*),
        programmes!inner(code, title, department, certificate_type, duration_label),
        campuses!inner(name),
        certificates(id, serial_number, status),
        financial_records(total_programme_fees, total_amount_paid, outstanding_balance)
      `)
      .order('created_at', { ascending: false });

    if (params.campus_id && params.campus_id !== 'all') q = q.eq('campus_id', params.campus_id);
    if (params.status) q = q.eq('workflow_status', params.status);
    if (params.programme_id) q = q.eq('programme_id', params.programme_id);

    const { data, error } = await q;
    if (error) throw new Error(error.message);

    const search = (params.search || '').trim().toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data || []).map((row: any) => {
      const p = row.participants;
      const pr = row.programmes;
      const c = row.campuses;
      const cert = Array.isArray(row.certificates) ? row.certificates[0] : row.certificates;
      const fr = Array.isArray(row.financial_records) ? row.financial_records[0] : row.financial_records;
      return {
        ...p,
        enrolment_id: row.id,
        programme_id: row.programme_id,
        programme_code: pr.code,
        programme_title: pr.title,
        department: pr.department,
        certificate_type: pr.certificate_type,
        duration_label: pr.duration_label,
        campus_name: c.name,
        training_start_date: row.training_start_date,
        training_completion_date: row.training_completion_date,
        cohort: row.cohort,
        workflow_status: row.workflow_status,
        academic_status: row.academic_status,
        financial_status: row.financial_status,
        certificate_id: cert?.id || null,
        serial_number: cert?.serial_number || null,
        certificate_status: cert?.status || null,
        total_programme_fees: fr?.total_programme_fees,
        total_amount_paid: fr?.total_amount_paid,
        outstanding_balance: fr?.outstanding_balance,
      } as ParticipantRecord;
    }).filter((r) =>
      !search ||
      r.full_name.toLowerCase().includes(search) ||
      r.registration_number.toLowerCase().includes(search) ||
      r.programme_title.toLowerCase().includes(search)
    );
  },

  async createParticipant(payload: Record<string, unknown>) {
    const { data: userRes } = await db().auth.getUser();
    const { data: profile } = await db().from('users').select('campus_id').eq('id', userRes.user!.id).single();
    const campusId = (payload.campus_id as string) || profile?.campus_id;

    const { data: part, error: pErr } = await db()
      .from('participants')
      .insert({
        campus_id: campusId,
        registration_number: String(payload.registration_number).trim().toUpperCase(),
        full_name: String(payload.full_name).trim(),
        national_id: payload.national_id || null,
        email: String(payload.email).trim().toLowerCase(),
        phone: String(payload.phone).trim(),
        organization: payload.organization || null,
        gender: payload.gender || null,
        created_by: userRes.user!.id,
      })
      .select('id')
      .single();
    if (pErr) throw new Error(pErr.message);

    const { data: enrol, error: eErr } = await db()
      .from('participant_enrolments')
      .insert({
        participant_id: part.id,
        programme_id: payload.programme_id,
        campus_id: campusId,
        training_start_date: payload.training_start_date,
        training_completion_date: payload.training_completion_date,
        cohort: payload.cohort || null,
        workflow_status: 'Awaiting Academic Clearance',
        registered_by: userRes.user!.id,
      })
      .select('id')
      .single();
    if (eErr) throw new Error(eErr.message);

    let portalAccount = null;
    if (payload.create_portal_account !== false) {
      const { data: provData, error: provErr } = await db().functions.invoke('provision-participant-portal', {
        body: {
          participant_id: part.id,
          portal_password: payload.portal_password || undefined,
        },
      });
      if (provErr) throw new Error(provErr.message);
      portalAccount = provData?.portal_account || null;
    }

    return { ok: true, participant_id: part.id, enrolment_id: enrol.id, portal_account: portalAccount };
  },

  async provisionParticipantPortal(
    participantId: string,
    payload: { portal_password?: string; reset_password?: boolean } = {}
  ) {
    const { data, error } = await db().functions.invoke('provision-participant-portal', {
      body: { participant_id: participantId, ...payload },
    });
    if (error) throw new Error(error.message);
    return data as {
      ok: boolean;
      portal_account: {
        created: boolean;
        linked_existing: boolean;
        password_reset: boolean;
        user_id: string;
        email: string;
        registration_number: string;
        temporary_password: string | null;
      };
    };
  },

  async updateParticipant(id: string, payload: Record<string, unknown>) {
    const update: Record<string, unknown> = {
      full_name: payload.full_name,
      national_id: payload.national_id,
      email: payload.email,
      phone: payload.phone,
      organization: payload.organization,
      gender: payload.gender,
    };
    if (payload.resolve_correction) {
      update.correction_requested = false;
      update.correction_notes = null;
    }
    const { error } = await db().from('participants').update(update).eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async verifyParticipant(id: string) {
    const { error } = await db().from('participants').update({ is_verified: true, correction_requested: false, correction_notes: null }).eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async requestParticipantCorrection(id: string, notes: string) {
    const { error } = await db().from('participants').update({ is_verified: false, correction_requested: true, correction_notes: notes }).eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getAcademicClearances(params: { status?: string; search?: string }): Promise<AcademicClearanceItem[]> {
    let q = db()
      .from('academic_clearances')
      .select(`
        *,
        participant_enrolments!inner(
          programme_id, training_start_date, training_completion_date, cohort, workflow_status, financial_status,
          participants!inner(id, full_name, registration_number, email, organization),
          programmes!inner(code, title, department)
        ),
        users(full_name)
      `)
      .order('updated_at', { ascending: false });
    if (params.status) q = q.eq('status', params.status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const search = (params.search || '').trim().toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data || []).map((row: any) => ({
      ...row,
      participant_id: row.participant_enrolments.participants.id,
      full_name: row.participant_enrolments.participants.full_name,
      registration_number: row.participant_enrolments.participants.registration_number,
      email: row.participant_enrolments.participants.email,
      organization: row.participant_enrolments.participants.organization,
      programme_id: row.participant_enrolments.programme_id,
      programme_code: row.participant_enrolments.programmes.code,
      programme_title: row.participant_enrolments.programmes.title,
      department: row.participant_enrolments.programmes.department,
      training_start_date: row.participant_enrolments.training_start_date,
      training_completion_date: row.participant_enrolments.training_completion_date,
      cohort: row.participant_enrolments.cohort,
      workflow_status: row.participant_enrolments.workflow_status,
      financial_status: row.participant_enrolments.financial_status,
      lecturer_name: row.users?.full_name || null,
    })).filter((r) =>
      !search ||
      r.full_name.toLowerCase().includes(search) ||
      r.registration_number.toLowerCase().includes(search) ||
      r.programme_title.toLowerCase().includes(search)
    );
  },

  async decideAcademicClearance(enrolmentId: string, payload: Record<string, unknown>) {
    const { data: userRes } = await db().auth.getUser();
    const { error } = await db()
      .from('academic_clearances')
      .update({
        ...payload,
        lecturer_user_id: userRes.user?.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('enrolment_id', enrolmentId);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getFinancialClearances(params: { status?: string; search?: string }): Promise<FinancialClearanceItem[]> {
    let q = db()
      .from('financial_clearances')
      .select(`
        id, enrolment_id, campus_id, status, meets_requirement, comments, reviewed_at,
        financial_records!inner(id, total_programme_fees, total_amount_paid, outstanding_balance, payment_status),
        participant_enrolments!inner(
          academic_status, workflow_status, training_start_date, training_completion_date,
          participants!inner(id, full_name, registration_number, email, phone, organization),
          programmes!inner(code, title),
          campuses!inner(min_payment_percentage),
          payment_transactions(*)
        ),
        users(full_name)
      `)
      .order('updated_at', { ascending: false });
    if (params.status) q = q.eq('status', params.status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const search = (params.search || '').trim().toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data || []).map((row: any) => ({
      financial_clearance_id: row.id,
      financial_record_id: row.financial_records.id,
      enrolment_id: row.enrolment_id,
      campus_id: row.campus_id,
      participant_id: row.participant_enrolments.participants.id,
      full_name: row.participant_enrolments.participants.full_name,
      registration_number: row.participant_enrolments.participants.registration_number,
      email: row.participant_enrolments.participants.email,
      phone: row.participant_enrolments.participants.phone,
      organization: row.participant_enrolments.participants.organization,
      programme_code: row.participant_enrolments.programmes.code,
      programme_title: row.participant_enrolments.programmes.title,
      training_start_date: row.participant_enrolments.training_start_date,
      training_completion_date: row.participant_enrolments.training_completion_date,
      academic_status: row.participant_enrolments.academic_status,
      workflow_status: row.participant_enrolments.workflow_status,
      total_programme_fees: Number(row.financial_records.total_programme_fees),
      total_amount_paid: Number(row.financial_records.total_amount_paid),
      outstanding_balance: Number(row.financial_records.outstanding_balance),
      payment_status: row.financial_records.payment_status,
      clearance_status: row.status,
      meets_requirement: row.meets_requirement,
      min_payment_percentage: Number(row.participant_enrolments.campuses.min_payment_percentage),
      comments: row.comments,
      reviewed_at: row.reviewed_at,
      finance_officer_name: row.users?.full_name || null,
      transactions: row.participant_enrolments.payment_transactions || [],
    })).filter((r) =>
      !search ||
      r.full_name.toLowerCase().includes(search) ||
      r.registration_number.toLowerCase().includes(search) ||
      r.programme_title.toLowerCase().includes(search)
    );
  },

  async updateProgrammeFees(enrolmentId: string, total_programme_fees: number) {
    const { error } = await db().from('financial_records').update({ total_programme_fees }).eq('enrolment_id', enrolmentId);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async recordPayment(enrolmentId: string, payload: Record<string, unknown>) {
    const { data: userRes } = await db().auth.getUser();
    const { data: fr, error: frErr } = await db().from('financial_records').select('id, campus_id').eq('enrolment_id', enrolmentId).single();
    if (frErr || !fr) throw new Error('Financial record not found.');
    const { data, error } = await db()
      .from('payment_transactions')
      .insert({
        financial_record_id: fr.id,
        enrolment_id: enrolmentId,
        campus_id: fr.campus_id,
        ...payload,
        recorded_by: userRes.user?.id,
      })
      .select('id')
      .single();
    if (error) throw new Error(error.message);
    return { ok: true, transaction_id: data.id };
  },

  async decideFinancialClearance(enrolmentId: string, payload: { status: string; comments?: string }) {
    const { data: userRes } = await db().auth.getUser();
    const { error } = await db()
      .from('financial_clearances')
      .update({
        status: payload.status,
        comments: payload.comments || null,
        finance_user_id: userRes.user?.id,
        reviewed_at: new Date().toISOString(),
      })
      .eq('enrolment_id', enrolmentId);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getTemplates(campusId?: string): Promise<CertificateTemplate[]> {
    let q = db().from('certificate_templates').select('*').order('is_default', { ascending: false });
    if (campusId && campusId !== 'all') q = q.eq('campus_id', campusId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []) as CertificateTemplate[];
  },

  async createTemplate(payload: Partial<CertificateTemplate>) {
    const { data, error } = await db().from('certificate_templates').insert(payload).select('id').single();
    if (error) throw new Error(error.message);
    return { ok: true, id: data.id };
  },

  async updateTemplate(id: string, payload: Partial<CertificateTemplate>) {
    const { error } = await db().from('certificate_templates').update(payload).eq('id', id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getCertificates(params: { status?: string; search?: string; campus_id?: string }): Promise<CertificateRecord[]> {
    let q = db()
      .from('certificates')
      .select('*, participants(registration_number, email, organization), programmes(code, department), campuses(name, location), certificate_templates(name, primary_color, accent_color)')
      .order('created_at', { ascending: false });
    if (params.campus_id && params.campus_id !== 'all') q = q.eq('campus_id', params.campus_id);
    if (params.status) q = q.eq('status', params.status);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    const search = (params.search || '').trim().toLowerCase();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data || []).map((c: any) => ({
      ...c,
      registration_number: c.participants?.registration_number || '',
      participant_email: c.participants?.email,
      organization: c.participants?.organization,
      programme_code: c.programmes?.code || '',
      department: c.programmes?.department || '',
      campus_name: c.campuses?.name || 'KSG Embu Campus',
      campus_location: c.campuses?.location,
      template_name: c.certificate_templates?.name,
      primary_color: c.certificate_templates?.primary_color,
      accent_color: c.certificate_templates?.accent_color,
    })).filter((c) =>
      !search ||
      c.recipient_name.toLowerCase().includes(search) ||
      c.serial_number.toLowerCase().includes(search) ||
      c.programme_title.toLowerCase().includes(search)
    );
  },

  async getEligibilityList(campusId?: string): Promise<EligibilityItem[]> {
    const participants = await this.getParticipants({ campus_id: campusId });
    return participants.map((p) => {
      const checks = {
        registration_exists: Boolean(p.id && p.registration_number),
        academic_approved: p.academic_status === 'Approved',
        financial_approved: p.financial_status === 'Approved',
        info_complete: Boolean(p.full_name && p.registration_number && p.email && p.phone && !p.correction_requested),
        no_duplicate_certificate: !p.certificate_id || p.certificate_status === 'Director Rejected',
      };
      const blocking_reasons: string[] = [];
      if (!checks.academic_approved) blocking_reasons.push(`Academic clearance is ${p.academic_status}`);
      if (!checks.financial_approved) blocking_reasons.push(`Financial clearance is ${p.financial_status}`);
      if (!checks.info_complete) blocking_reasons.push('Participant information incomplete or correction pending');
      if (!checks.no_duplicate_certificate) blocking_reasons.push(`Active certificate already exists (${p.serial_number})`);
      return {
        enrolment_id: p.enrolment_id,
        participant_id: p.id,
        programme_id: p.programme_id,
        campus_id: p.campus_id,
        campus_name: p.campus_name,
        campus_code: 'KSG-EMB',
        full_name: p.full_name,
        registration_number: p.registration_number,
        email: p.email,
        phone: p.phone,
        organization: p.organization,
        programme_code: p.programme_code,
        programme_title: p.programme_title,
        department: p.department,
        certificate_type: p.certificate_type,
        duration_label: p.duration_label,
        training_start_date: p.training_start_date,
        training_completion_date: p.training_completion_date,
        workflow_status: p.workflow_status,
        academic_status: p.academic_status,
        financial_status: p.financial_status,
        existing_certificate: p.certificate_id ? { id: p.certificate_id, serial_number: p.serial_number || '', status: p.certificate_status || '' } : null,
        checks,
        is_eligible: Object.values(checks).every(Boolean),
        blocking_reasons,
      };
    });
  },

  async getNotifications(): Promise<NotificationItem[]> {
    const { data, error } = await db().from('notifications').select('*').order('created_at', { ascending: false }).limit(50);
    if (error) throw new Error(error.message);
    return (data || []) as NotificationItem[];
  },

  async getAuditLogs(params: { search?: string; entity_type?: string }): Promise<AuditLogItem[]> {
    let q = db().from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
    if (params.entity_type) q = q.eq('entity_type', params.entity_type);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data || []) as AuditLogItem[];
  },

  async getDirectorApprovals(): Promise<DirectorApprovalLog[]> {
    const { data, error } = await db()
      .from('director_approvals')
      .select('*, certificates(serial_number, recipient_name, programme_title, status), users(full_name)')
      .order('acted_at', { ascending: false });
    if (error) throw new Error(error.message);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return (data || []).map((a: any) => ({
      ...a,
      serial_number: a.certificates?.serial_number || '',
      recipient_name: a.certificates?.recipient_name || '',
      programme_title: a.certificates?.programme_title || '',
      certificate_status: a.certificates?.status || '',
      director_name: a.users?.full_name || '',
    }));
  },

  async getDashboardSummary(campusId?: string): Promise<DashboardSummary> {
    const [participants, programmes, certs, campuses, logs] = await Promise.all([
      this.getParticipants({ campus_id: campusId }),
      this.getProgrammes(campusId),
      this.getCertificates({ campus_id: campusId }),
      this.getCampuses(),
      this.getAuditLogs({}).catch(() => []),
    ]);

    const statusMap = new Map<string, number>();
    for (const p of participants) {
      statusMap.set(p.workflow_status, (statusMap.get(p.workflow_status) || 0) + 1);
    }

    return {
      kpis: {
        total_participants: participants.length,
        total_programmes: programmes.length,
        pending_academic_approvals: participants.filter((p) => p.academic_status === 'Pending').length,
        pending_financial_approvals: participants.filter((p) => !['Approved', 'Rejected'].includes(p.financial_status)).length,
        eligible_for_certificates: participants.filter((p) => p.workflow_status === 'Eligible for Certificate Generation').length,
        certificates_generated: certs.length,
        certificates_draft: certs.filter((c) => c.status === 'Certificate Draft').length,
        certificates_awaiting_director: certs.filter((c) => c.status === 'Awaiting Director Approval').length,
        certificates_approved: certs.filter((c) => ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status)).length,
        certificates_rejected: certs.filter((c) => c.status === 'Director Rejected').length,
        certificates_downloaded: certs.reduce((sum, c) => sum + Number(c.download_count || 0), 0),
      },
      financial_summary: null,
      status_breakdown: Array.from(statusMap.entries()).map(([status, count]) => ({ status, count })),
      programme_stats: programmes.map((pr) => {
        const list = participants.filter((p) => p.programme_id === pr.id);
        return {
          id: pr.id,
          code: pr.code,
          title: pr.title,
          department: pr.department,
          enrolled: list.length,
          academic_approved: list.filter((x) => x.academic_status === 'Approved').length,
          financial_approved: list.filter((x) => x.financial_status === 'Approved').length,
          certificates_signed: certs.filter((c) => c.programme_id === pr.id && Boolean(c.signed_at)).length,
        };
      }),
      campus_stats: campuses.map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        location: c.location,
        is_active: c.is_active,
        is_pilot: c.is_pilot,
        participants: participants.filter((p) => p.campus_id === c.id).length,
        programmes: programmes.filter((p) => p.campus_id === c.id).length,
        certificates_total: certs.filter((x) => x.campus_id === c.id).length,
        certificates_signed: certs.filter((x) => x.campus_id === c.id && Boolean(x.signed_at)).length,
      })),
      recent_activity: logs.slice(0, 12),
      recent_approvals: [],
    };
  },
};
