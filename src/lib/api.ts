import { isSupabaseConfigured } from './supabaseConfig';
import type {
  AcademicClearanceItem,
  AuditLogItem,
  AuthUser,
  Campus,
  CertificateRecord,
  CertificateTemplate,
  DashboardSummary,
  DirectorApprovalLog,
  DirectorSignatureInfo,
  EligibilityItem,
  FinancialClearanceItem,
  LowerKabeteOverview,
  NotificationItem,
  ParticipantRecord,
  Programme,
  PublicVerificationResult,
  RoleCode,
  TrainingClass,
} from '../types';

// Lazy-load @supabase/supabase-js (~110 KB) and supabaseAdapter ONLY when Supabase Cloud is configured
let _supabaseClientPromise: Promise<import('@supabase/supabase-js').SupabaseClient | null> | null = null;
let _supabaseAdapterPromise: Promise<(typeof import('./supabaseAdapter'))['supabaseAdapter']> | null = null;

async function getSupabaseClient() {
  if (!isSupabaseConfigured) return null;
  if (!_supabaseClientPromise) {
    _supabaseClientPromise = import('./supabase').then((m) => m.supabase);
  }
  return _supabaseClientPromise;
}

async function getSupabaseAdapter() {
  if (!_supabaseAdapterPromise) {
    _supabaseAdapterPromise = import('./supabaseAdapter').then((m) => m.supabaseAdapter);
  }
  return _supabaseAdapterPromise;
}

const TOKEN_STORAGE_KEY = 'ksg_ocms_session_token_v1';

// Client-side GET cache & in-flight deduplication for instant (<5ms) portal switching
interface CacheEntry {
  data: unknown;
  expiresAt: number;
}
const getCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

export function clearApiCache() {
  getCache.clear();
  inFlightGets.clear();
}

function getCacheTtlMs(path: string): number {
  if (
    path.startsWith('/api/auth/me') ||
    path.startsWith('/api/security/integrity') ||
    path.startsWith('/api/participants/next-registration-number')
  ) {
    return 0;
  }
  if (
    path.startsWith('/api/campuses') ||
    path.startsWith('/api/programmes') ||
    path.startsWith('/api/public/') ||
    path.startsWith('/api/templates')
  ) {
    return 60_000;
  }
  return 15_000;
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_STORAGE_KEY, token);
    else localStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

async function localFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method || 'GET').toUpperCase();
  const token = getStoredToken();

  // Any state-changing mutation immediately invalidates cached GET responses so UI never shows stale data
  if (method !== 'GET') {
    clearApiCache();
  }

  const ttlMs = method === 'GET' ? getCacheTtlMs(path) : 0;
  const cacheKey = `${token || 'anon'}:${path}`;

  if (method === 'GET' && ttlMs > 0) {
    const cached = getCache.get(cacheKey);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data as T;
    }
    const existingFlight = inFlightGets.get(cacheKey);
    if (existingFlight) {
      return existingFlight as Promise<T>;
    }
  }

  const runRequest = async (): Promise<T> => {
    const headers: Record<string, string> = {
      ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers as Record<string, string> | undefined),
    };
    if (token) headers.Authorization = `Bearer ${token}`;

    const res = await fetch(path, { ...options, headers });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const text = await res.text();
    if (contentType.includes('text/html') || text.trimStart().startsWith('<!') || text.trimStart().startsWith('<html')) {
      throw new Error('Authentication API is temporarily unreachable. Please refresh the page or try again in a moment.');
    }
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`Unexpected response from server (${res.status}). Please try again.`);
    }
    if (!res.ok) {
      throw new Error((json.error as string) || `Request failed with status ${res.status}`);
    }
    if (method === 'GET' && ttlMs > 0) {
      getCache.set(cacheKey, { data: json, expiresAt: Date.now() + ttlMs });
    }
    return json as T;
  };

  if (method === 'GET' && ttlMs > 0) {
    const promise = runRequest().finally(() => {
      inFlightGets.delete(cacheKey);
    });
    inFlightGets.set(cacheKey, promise);
    return promise;
  }

  return runRequest();
}

/**
 * Helper to fetch authenticated user profile from Supabase tables when in Supabase Cloud mode
 */
async function fetchSupabaseAuthUser(): Promise<AuthUser | null> {
  const supabase = await getSupabaseClient();
  if (!supabase) return null;
  const { data: sessionData } = await supabase.auth.getSession();
  const authUser = sessionData.session?.user;
  if (!authUser) return null;

  const { data: profile } = await supabase
    .from('users')
    .select('*, campuses(name, code, min_payment_percentage)')
    .eq('id', authUser.id)
    .single();
  if (!profile) return null;

  const { data: roleRows } = await supabase
    .from('user_roles')
    .select('roles(code, name)')
    .eq('user_id', authUser.id)
    .eq('is_active', true);

  const roles = (roleRows || [])
    .map((r: { roles?: { code?: string } | Array<{ code?: string }> }) => {
      const rel = Array.isArray(r.roles) ? r.roles[0] : r.roles;
      return rel?.code;
    })
    .filter(Boolean) as AuthUser['roles'];

  const lecturerRows = roles.includes('lecturer')
    ? (await supabase.from('lecturers').select('programme_id').eq('user_id', authUser.id).eq('is_active', true)).data || []
    : [];

  const camp = Array.isArray(profile.campuses) ? profile.campuses[0] : profile.campuses;
  return {
    id: profile.id,
    email: profile.email,
    full_name: profile.full_name,
    phone: profile.phone,
    staff_number: profile.staff_number,
    campus_id: profile.campus_id,
    campus_name: camp?.name || 'KSG Embu Campus',
    campus_code: camp?.code || 'KSG-EMB',
    min_payment_percentage: camp?.min_payment_percentage ?? 100,
    designation: profile.designation,
    department: profile.department,
    role: roles[0] || 'participant',
    role_name: roles[0] || 'participant',
    roles,
    lecturer_programme_ids: lecturerRows.map((l: { programme_id: string }) => l.programme_id),
    token: sessionData.session?.access_token,
  };
}

export const api = {
  provider: isSupabaseConfigured ? 'supabase' : 'local',

  /** Warm key dashboard data in the background right after login so the destination page renders instantly */
  prefetchForRole(role: RoleCode) {
    if (isSupabaseConfigured) return;
    if (role === 'admin' || role === 'director' || role === 'ict' || role === 'finance' || role === 'program_assistant' || role === 'lecturer') {
      localFetch('/api/dashboard/summary').catch(() => {});
    }
    if (role === 'lk_certificate_head' || role === 'senior_director_academic' || role === 'director_general') {
      localFetch('/api/lower-kabete/overview').catch(() => {});
    }
    if (role === 'participant') {
      localFetch('/api/participants').catch(() => {});
      localFetch('/api/certificates').catch(() => {});
    }
  },

  // --- AUTH ---
  async login(identifier: string, password: string): Promise<{ token: string; user: AuthUser }> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      let emailToUse = identifier.trim();
      if (!emailToUse.includes('@')) {
        const { data: part } = await supabase
          .from('participants')
          .select('email')
          .ilike('registration_number', emailToUse)
          .maybeSingle();
        if (part?.email) emailToUse = part.email;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email: emailToUse, password });
      if (error || !data.session) throw new Error(error?.message || 'Sign in failed');
      const user = await fetchSupabaseAuthUser();
      if (!user) throw new Error('User profile not provisioned in KSG directory.');
      return { token: data.session.access_token, user };
    }
    setStoredToken(null);
    clearApiCache();
    const resp = await localFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: identifier.trim(), password }),
    });
    setStoredToken(resp.token);
    return resp;
  },

  async registerParticipant(payload: {
    registration_number?: string;
    email: string;
    password: string;
    full_name: string;
    phone?: string;
  }) {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.auth.signUp({
        email: payload.email,
        password: payload.password,
        options: { data: { full_name: payload.full_name } },
      });
      if (error || !data.user) throw new Error(error?.message || 'Registration failed');
      const user = await fetchSupabaseAuthUser();
      return { token: data.session?.access_token || '', user, linked_existing_record: false };
    }
    const resp = await localFetch<{ token: string; user: AuthUser; linked_existing_record: boolean }>(
      '/api/auth/register-participant',
      { method: 'POST', body: JSON.stringify(payload) }
    );
    setStoredToken(resp.token);
    return resp;
  },

  async me(): Promise<AuthUser | null> {
    if (isSupabaseConfigured) return fetchSupabaseAuthUser();
    if (!getStoredToken()) return null;
    try {
      const resp = await localFetch<{ user: AuthUser }>('/api/auth/me');
      return resp.user;
    } catch {
      setStoredToken(null);
      clearApiCache();
      return null;
    }
  },

  async logout(): Promise<void> {
    clearApiCache();
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut();
      return;
    }
    try {
      await localFetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setStoredToken(null);
    }
  },

  async forgotPassword(email: string): Promise<{ ok: boolean; message: string; pilot_reset_token?: string }> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/login`,
      });
      if (error) throw new Error(error.message);
      return { ok: true, message: 'Password reset link has been sent to your email.' };
    }
    return localFetch('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
  },

  async resetPassword(token: string, new_password: string) {
    return localFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, new_password }),
    });
  },

  // --- PUBLIC ---
  async getPublicCampuses(): Promise<Campus[]> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { data } = await supabase.from('campuses').select('*').order('is_pilot', { ascending: false });
      return (data || []) as Campus[];
    }
    const resp = await localFetch<{ campuses: Campus[] }>('/api/public/campuses');
    return resp.campuses;
  },

  async verifyCertificate(serial: string, via: 'serial' | 'qr' = 'serial'): Promise<PublicVerificationResult> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.rpc('verify_certificate_by_serial', {
        p_serial: serial,
        p_via: via,
      });
      if (error) throw new Error(error.message);
      return (Array.isArray(data) ? data[0] : data) as PublicVerificationResult;
    }
    return localFetch<PublicVerificationResult>(
      `/api/public/verify/${encodeURIComponent(serial.trim())}?via=${via}`
    );
  },

  async verifyCertificatePdf(serial_number: string, pdf_base64: string): Promise<PublicVerificationResult> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const raw = pdf_base64.includes(',') ? pdf_base64.split(',')[1] : pdf_base64;
      const bytes = Uint8Array.from(atob(raw), (c) => c.charCodeAt(0));
      const hashBuf = await crypto.subtle.digest('SHA-256', bytes);
      const hashHex = Array.from(new Uint8Array(hashBuf))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const { data, error } = await supabase.functions.invoke('verify-certificate', {
        body: { serial: serial_number, pdf_sha256_hash: hashHex, via: 'pdf_hash' },
      });
      if (error) throw new Error(error.message);
      return data as PublicVerificationResult;
    }
    return localFetch<PublicVerificationResult>('/api/public/verify-pdf', {
      method: 'POST',
      body: JSON.stringify({ serial_number, pdf_base64 }),
    });
  },

  // --- DASHBOARD & ANALYTICS ---
  async getDashboardSummary(campusId?: string): Promise<DashboardSummary> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getDashboardSummary(campusId);
    const q = campusId ? `?campus_id=${encodeURIComponent(campusId)}` : '';
    return localFetch<DashboardSummary>(`/api/dashboard/summary${q}`);
  },

  async getAnalyticsReport(params: { campus_id?: string; from?: string; to?: string } = {}) {
    const sp = new URLSearchParams();
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    if (params.from) sp.set('from', params.from);
    if (params.to) sp.set('to', params.to);
    return localFetch<{
      journeys: Array<Record<string, unknown>>;
      verification_stats: Array<{ verification_result: string; count: number }>;
    }>(`/api/reports/analytics?${sp.toString()}`);
  },

  getFinancialCsvUrl(campusId?: string): string {
    const token = getStoredToken() || '';
    const sp = new URLSearchParams({ token });
    if (campusId) sp.set('campus_id', campusId);
    return `/api/reports/financial-csv?${sp.toString()}`;
  },

  // --- PARTICIPANTS ---
  async getParticipants(params: { search?: string; status?: string; programme_id?: string; class_id?: string; campus_id?: string } = {}): Promise<ParticipantRecord[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getParticipants(params);
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.status) sp.set('status', params.status);
    if (params.programme_id) sp.set('programme_id', params.programme_id);
    if (params.class_id) sp.set('class_id', params.class_id);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    const resp = await localFetch<{ participants: ParticipantRecord[] }>(`/api/participants?${sp.toString()}`);
    return resp.participants;
  },

  async getNextRegistrationNumber(params: {
    class_id?: string;
    programme_id?: string;
    campus_id?: string;
  }): Promise<{
    registration_number: string;
    prefix: string;
    sequence: number;
    class_code: string | null;
    programme_code: string | null;
  }> {
    const sp = new URLSearchParams();
    if (params.class_id) sp.set('class_id', params.class_id);
    if (params.programme_id) sp.set('programme_id', params.programme_id);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    return localFetch(`/api/participants/next-registration-number?${sp.toString()}`);
  },

  async createParticipant(payload: Record<string, unknown>): Promise<{
    ok: boolean;
    participant_id: string;
    enrolment_id: string;
    registration_number?: string;
    portal_account?: {
      created: boolean;
      linked_existing: boolean;
      password_reset: boolean;
      user_id: string;
      email: string;
      registration_number: string;
      temporary_password: string | null;
    } | null;
  }> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).createParticipant(payload);
    return localFetch('/api/participants', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async provisionParticipantPortal(
    participantId: string,
    payload: { portal_password?: string; reset_password?: boolean } = {}
  ) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).provisionParticipantPortal(participantId, payload);
    return localFetch<{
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
    }>(`/api/participants/${participantId}/provision-portal`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async bulkUploadParticipants(
    rows: Array<Record<string, unknown>>,
    options: { create_portal_accounts?: boolean; default_portal_password?: string } = {}
  ) {
    return localFetch<{
      ok: boolean;
      imported_count: number;
      error_count: number;
      created: Array<{
        participant_id: string;
        registration_number: string;
        full_name: string;
        email: string;
        portal_status: string;
        temporary_password: string | null;
      }>;
      errors: Array<{ row: number; registration_number: string; error: string }>;
    }>('/api/participants/bulk', {
      method: 'POST',
      body: JSON.stringify({
        rows,
        create_portal_accounts: options.create_portal_accounts ?? true,
        default_portal_password: options.default_portal_password || '',
      }),
    });
  },

  async updateParticipant(id: string, payload: Record<string, unknown>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).updateParticipant(id, payload);
    return localFetch<{ ok: boolean }>(`/api/participants/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async verifyParticipant(id: string) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).verifyParticipant(id);
    return localFetch<{ ok: boolean }>(`/api/participants/${id}/verify`, { method: 'POST', body: '{}' });
  },

  async requestParticipantCorrection(id: string, notes: string) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).requestParticipantCorrection(id, notes);
    return localFetch<{ ok: boolean }>(`/api/participants/${id}/request-correction`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
  },

  // --- ACADEMIC CLEARANCE ---
  async getAcademicClearances(params: { status?: string; search?: string; class_id?: string; campus_id?: string } = {}): Promise<AcademicClearanceItem[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getAcademicClearances(params);
    const sp = new URLSearchParams();
    if (params.status) sp.set('status', params.status);
    if (params.search) sp.set('search', params.search);
    if (params.class_id) sp.set('class_id', params.class_id);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    const resp = await localFetch<{ clearances: AcademicClearanceItem[] }>(`/api/academic-clearances?${sp.toString()}`);
    return resp.clearances;
  },

  async decideAcademicClearance(
    enrolmentId: string,
    payload: {
      attended_training: boolean;
      completed_course: boolean;
      fulfilled_requirements: boolean;
      status: 'Approved' | 'Rejected' | 'Pending';
      comments?: string;
    }
  ) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).decideAcademicClearance(enrolmentId, payload);
    return localFetch<{ ok: boolean }>(`/api/academic-clearances/${enrolmentId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // --- FINANCIAL CLEARANCE ---
  async getFinancialClearances(params: { status?: string; search?: string; campus_id?: string } = {}): Promise<FinancialClearanceItem[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getFinancialClearances(params);
    const sp = new URLSearchParams();
    if (params.status) sp.set('status', params.status);
    if (params.search) sp.set('search', params.search);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    const resp = await localFetch<{ records: FinancialClearanceItem[] }>(`/api/financial-clearances?${sp.toString()}`);
    return resp.records;
  },

  async updateProgrammeFees(enrolmentId: string, total_programme_fees: number) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).updateProgrammeFees(enrolmentId, total_programme_fees);
    return localFetch<{ ok: boolean }>(`/api/financial-clearances/${enrolmentId}/fees`, {
      method: 'PATCH',
      body: JSON.stringify({ total_programme_fees }),
    });
  },

  async recordPayment(
    enrolmentId: string,
    payload: { payment_reference: string; payment_date: string; amount_paid: number; payment_method: string; remarks?: string }
  ) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).recordPayment(enrolmentId, payload);
    return localFetch<{ ok: boolean; transaction_id: string }>(`/api/financial-clearances/${enrolmentId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async decideFinancialClearance(enrolmentId: string, payload: { status: 'Approved' | 'Rejected'; comments?: string }) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).decideFinancialClearance(enrolmentId, payload);
    return localFetch<{ ok: boolean }>(`/api/financial-clearances/${enrolmentId}/decision`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // --- ICT ELIGIBILITY, TEMPLATES & CERTIFICATES ---
  async getEligibilityList(campusId?: string): Promise<EligibilityItem[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getEligibilityList(campusId);
    const q = campusId ? `?campus_id=${encodeURIComponent(campusId)}` : '';
    const resp = await localFetch<{ items: EligibilityItem[] }>(`/api/eligibility${q}`);
    return resp.items;
  },

  async getTemplates(campusId?: string): Promise<CertificateTemplate[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getTemplates(campusId);
    const q = campusId ? `?campus_id=${encodeURIComponent(campusId)}` : '';
    const resp = await localFetch<{ templates: CertificateTemplate[] }>(`/api/templates${q}`);
    return resp.templates;
  },

  async createTemplate(payload: Partial<CertificateTemplate>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).createTemplate(payload);
    return localFetch<{ ok: boolean; id: string }>('/api/templates', { method: 'POST', body: JSON.stringify(payload) });
  },

  async updateTemplate(id: string, payload: Partial<CertificateTemplate>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).updateTemplate(id, payload);
    return localFetch<{ ok: boolean }>(`/api/templates/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  async getCertificates(params: { status?: string; search?: string; campus_id?: string } = {}): Promise<CertificateRecord[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getCertificates(params);
    const sp = new URLSearchParams();
    if (params.status) sp.set('status', params.status);
    if (params.search) sp.set('search', params.search);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    const resp = await localFetch<{ certificates: CertificateRecord[] }>(`/api/certificates?${sp.toString()}`);
    return resp.certificates;
  },

  async generateCertificates(payload: Record<string, unknown>) {
    return localFetch<{
      ok: boolean;
      results: Array<{ enrolment_id: string; ok: boolean; certificate_id?: string; serial_number?: string; status?: string; error?: string }>;
    }>('/api/certificates/generate', { method: 'POST', body: JSON.stringify(payload) });
  },

  async submitCertificateToDirector(certId: string) {
    return localFetch<{ ok: boolean }>(`/api/certificates/${certId}/submit`, { method: 'POST', body: '{}' });
  },

  getCertificatePreviewUrl(certId: string, directorPlacement = false): string {
    const token = getStoredToken() || '';
    return `/api/certificates/${certId}/preview-pdf?token=${encodeURIComponent(token)}${directorPlacement ? '&placement=1' : ''}`;
  },

  getCertificateDownloadUrl(certId: string): string {
    const token = getStoredToken() || '';
    return `/api/certificates/${certId}/download-pdf?token=${encodeURIComponent(token)}`;
  },

  // --- DIRECTOR ---
  async getDirectorSignature(): Promise<{
    signature: DirectorSignatureInfo | null;
    x509_identity: {
      subject: string;
      fingerprint: string;
      algorithm: string;
      valid_from: string;
      valid_to: string;
      is_demo_certificate: boolean;
    };
  }> {
    return localFetch('/api/director/signature');
  },

  async uploadDirectorSignature(payload: { signatory_name: string; signatory_designation: string; image_data_url: string }) {
    return localFetch<{ ok: boolean; id: string; sha256_checksum: string }>('/api/director/signature', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getDirectorSignaturePreviewUrl(): string {
    const token = getStoredToken() || '';
    return `/api/director/signature/preview?token=${encodeURIComponent(token)}&t=${Date.now()}`;
  },

  async directorDecideCertificates(payload: {
    certificate_ids: string[];
    action: 'approve' | 'reject';
    comments?: string;
  }): Promise<{
    ok?: boolean;
    results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string; pdf_sha256_hash?: string }>;
  }> {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('sign-certificate', {
        body: { ...payload, public_app_url: window.location.origin },
      });
      if (error) throw new Error(error.message);
      return data as {
        ok?: boolean;
        results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string; pdf_sha256_hash?: string }>;
      };
    }
    return localFetch<{
      ok: boolean;
      results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string; pdf_sha256_hash?: string }>;
    }>('/api/director/decide', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getDirectorApprovals(campusId?: string, stage?: string): Promise<DirectorApprovalLog[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getDirectorApprovals();
    const sp = new URLSearchParams();
    if (campusId) sp.set('campus_id', campusId);
    if (stage) sp.set('stage', stage);
    const q = sp.toString() ? `?${sp.toString()}` : '';
    const resp = await localFetch<{ approvals: DirectorApprovalLog[] }>(`/api/director/approvals${q}`);
    return resp.approvals;
  },

  // --- LOWER KABETE NATIONAL HQ (3-STAGE FINAL APPROVAL & DUAL SIGNING) ---
  async getLowerKabeteOverview(params: { campus_id?: string; status?: string; search?: string } = {}): Promise<LowerKabeteOverview> {
    const sp = new URLSearchParams();
    if (params.campus_id && params.campus_id !== 'all') sp.set('campus_id', params.campus_id);
    if (params.status) sp.set('status', params.status);
    if (params.search) sp.set('search', params.search);
    const q = sp.toString() ? `?${sp.toString()}` : '';
    return localFetch<LowerKabeteOverview>(`/api/lower-kabete/overview${q}`);
  },

  async lkHeadDecide(payload: { certificate_ids: string[]; action: 'approve' | 'reject'; comments?: string }) {
    return localFetch<{
      ok: boolean;
      results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string }>;
    }>('/api/lower-kabete/head/decide', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getLowerKabeteSignature(): Promise<{
    signature: DirectorSignatureInfo | null;
    x509_identity: {
      subject: string;
      fingerprint: string;
      algorithm: string;
      valid_from: string;
      valid_to: string;
      is_demo_certificate: boolean;
    };
  }> {
    return localFetch('/api/lower-kabete/signature');
  },

  async uploadLowerKabeteSignature(payload: { signatory_name: string; signatory_designation: string; image_data_url: string }) {
    return localFetch<{ ok: boolean; id: string; sha256_checksum: string }>('/api/lower-kabete/signature', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getLowerKabeteSignaturePreviewUrl(of: 'self' | 'sdaa' = 'self'): string {
    const token = getStoredToken() || '';
    return `/api/lower-kabete/signature/preview?token=${encodeURIComponent(token)}&of=${of}&t=${Date.now()}`;
  },

  async sdaaDecide(payload: { certificate_ids: string[]; action: 'approve' | 'reject'; comments?: string }) {
    return localFetch<{
      ok: boolean;
      results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string }>;
    }>('/api/lower-kabete/sdaa/decide', { method: 'POST', body: JSON.stringify(payload) });
  },

  async dgDecide(payload: { certificate_ids: string[]; action: 'approve' | 'reject'; comments?: string }) {
    return localFetch<{
      ok: boolean;
      results: Array<{ id: string; serial_number?: string; ok: boolean; status?: string; error?: string; pdf_sha256_hash?: string }>;
    }>('/api/lower-kabete/dg/decide', { method: 'POST', body: JSON.stringify(payload) });
  },

  // --- NOTIFICATIONS ---
  async getNotifications(): Promise<NotificationItem[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getNotifications();
    const resp = await localFetch<{ notifications: NotificationItem[] }>('/api/notifications');
    return resp.notifications;
  },

  async markNotificationRead(id: string) {
    return localFetch<{ ok: boolean }>(`/api/notifications/${id}/read`, { method: 'PATCH', body: '{}' });
  },

  async markAllNotificationsRead() {
    return localFetch<{ ok: boolean }>('/api/notifications/mark-all-read', { method: 'POST', body: '{}' });
  },

  // --- ADMIN: CAMPUSES, PROGRAMMES, USERS, SETTINGS, AUDIT LOGS ---
  async getCampuses(): Promise<Campus[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getCampuses();
    const resp = await localFetch<{ campuses: Campus[] }>('/api/campuses');
    return resp.campuses;
  },

  async createCampus(payload: Partial<Campus>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).createCampus(payload);
    return localFetch<{ ok: boolean; id: string }>('/api/campuses', { method: 'POST', body: JSON.stringify(payload) });
  },

  async updateCampus(id: string, payload: Partial<Campus>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).updateCampus(id, payload);
    return localFetch<{ ok: boolean }>(`/api/campuses/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  async getProgrammes(campusId?: string): Promise<Programme[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getProgrammes(campusId);
    const q = campusId ? `?campus_id=${encodeURIComponent(campusId)}` : '';
    const resp = await localFetch<{ programmes: Programme[] }>(`/api/programmes${q}`);
    return resp.programmes;
  },

  async createProgramme(payload: Partial<Programme>) {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).createProgramme(payload);
    return localFetch<{ ok: boolean; id: string }>('/api/programmes', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getUsers(campusId?: string) {
    const q = campusId ? `?campus_id=${encodeURIComponent(campusId)}` : '';
    return localFetch<{
      users: Array<{
        id: string;
        email: string;
        full_name: string;
        phone?: string;
        staff_number?: string;
        campus_id: string;
        campus_name?: string;
        designation?: string;
        department?: string;
        is_active: number | boolean;
        role_code: string;
        role_name: string;
        assigned_programmes: Array<{ programme_id: string; programme_code: string; programme_title: string }>;
        assigned_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
        assigned_pa_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
      }>;
      roles: Array<{ id: string; code: string; name: string; description: string }>;
    }>(`/api/users${q}`);
  },

  // --- TRAINING CLASSES & LECTURER CLASS ASSIGNMENTS ---
  async getClasses(params: {
    campus_id?: string;
    programme_id?: string;
    active_only?: boolean;
    assigned_to_me?: boolean;
    search?: string;
  } = {}): Promise<TrainingClass[]> {
    const sp = new URLSearchParams();
    if (params.campus_id && params.campus_id !== 'all') sp.set('campus_id', params.campus_id);
    if (params.programme_id) sp.set('programme_id', params.programme_id);
    if (params.active_only) sp.set('active_only', '1');
    if (params.assigned_to_me) sp.set('assigned_to_me', '1');
    if (params.search) sp.set('search', params.search);
    const q = sp.toString() ? `?${sp.toString()}` : '';
    const resp = await localFetch<{ classes: TrainingClass[] }>(`/api/classes${q}`);
    return resp.classes;
  },

  async createClass(payload: {
    campus_id?: string;
    programme_id: string;
    code: string;
    name: string;
    room_or_venue?: string;
    training_start_date?: string;
    training_completion_date?: string;
    is_active?: boolean;
    lecturer_user_ids?: string[];
    pa_user_ids?: string[];
  }) {
    return localFetch<{ ok: boolean; id: string }>('/api/classes', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateClass(
    id: string,
    payload: {
      code?: string;
      name?: string;
      room_or_venue?: string;
      training_start_date?: string;
      training_completion_date?: string;
      is_active?: boolean;
      lecturer_user_ids?: string[];
      pa_user_ids?: string[];
    }
  ) {
    return localFetch<{ ok: boolean }>(`/api/classes/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async assignClassLecturers(classId: string, lecturer_user_ids: string[]) {
    return localFetch<{ ok: boolean; assigned_count: number }>(`/api/classes/${classId}/lecturers`, {
      method: 'PUT',
      body: JSON.stringify({ lecturer_user_ids }),
    });
  },

  async assignClassProgramAssistants(classId: string, pa_user_ids: string[]) {
    return localFetch<{ ok: boolean; assigned_count: number }>(`/api/classes/${classId}/program-assistants`, {
      method: 'PUT',
      body: JSON.stringify({ pa_user_ids }),
    });
  },

  async getClassParticipants(classId: string) {
    const resp = await localFetch<{
      participants: Array<{
        id: string;
        enrolment_id: string;
        full_name: string;
        registration_number: string;
        email: string;
        organization?: string | null;
        class_id?: string | null;
        academic_status: string;
        financial_status: string;
        workflow_status: string;
        training_start_date: string;
        training_completion_date: string;
      }>;
    }>(`/api/classes/${classId}/participants`);
    return resp.participants;
  },

  async assignEnrolmentClass(enrolmentId: string, class_id: string | null) {
    return localFetch<{ ok: boolean; class_id: string | null; class_name: string | null }>(
      `/api/enrolments/${enrolmentId}/class`,
      {
        method: 'PATCH',
        body: JSON.stringify({ class_id }),
      }
    );
  },

  async createUser(payload: Record<string, unknown>) {
    const supabase = await getSupabaseClient();
    if (isSupabaseConfigured && supabase) {
      const { data, error } = await supabase.functions.invoke('admin-manage-user', { body: payload });
      if (error) throw new Error(error.message);
      return data;
    }
    return localFetch<{ ok: boolean; id: string }>('/api/users', { method: 'POST', body: JSON.stringify(payload) });
  },

  async updateUser(id: string, payload: Record<string, unknown>) {
    return localFetch<{ ok: boolean }>(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) });
  },

  async getSettings() {
    return localFetch<{
      settings: Record<string, { setting_key: string; setting_value: Record<string, unknown>; description?: string }>;
      signing_identity: {
        subject: string;
        fingerprint: string;
        algorithm: string;
        validFrom: string;
        validTo: string;
        isDemoCertificate: boolean;
      };
    }>('/api/settings');
  },

  async updateSetting(setting_key: string, setting_value: Record<string, unknown>) {
    return localFetch<{ ok: boolean }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify({ setting_key, setting_value }),
    });
  },

  async getAuditLogs(params: { search?: string; entity_type?: string; campus_id?: string } = {}): Promise<AuditLogItem[]> {
    if (isSupabaseConfigured) return (await getSupabaseAdapter()).getAuditLogs(params);
    const sp = new URLSearchParams();
    if (params.search) sp.set('search', params.search);
    if (params.entity_type) sp.set('entity_type', params.entity_type);
    if (params.campus_id) sp.set('campus_id', params.campus_id);
    const resp = await localFetch<{ logs: AuditLogItem[] }>(`/api/audit-logs?${sp.toString()}`);
    return resp.logs;
  },

  // --- ADMIN SECURITY OPERATIONS CENTER (SOC) & SELF-DEFENSE ---
  async getSecurityStatus() {
    return localFetch<{
      defense_state: {
        lockdown_enabled: boolean;
        lockdown_reason: string | null;
        lockdown_triggered_at: string | null;
        lockdown_triggered_by: string | null;
        session_epoch: number;
        auto_lockdown_threshold: number;
        max_failed_logins: number;
        lockout_minutes: number;
      };
      blocked_ips: Array<{
        ip_address: string;
        reason: string;
        threat_score: number;
        blocked_at: string;
        expires_at: string | null;
        is_permanent: number | boolean;
        blocked_by: string;
      }>;
      locked_accounts: Array<{
        id: string;
        email: string;
        full_name: string;
        failed_login_attempts: number;
        locked_until: string | null;
        is_active: number | boolean;
      }>;
      recent_incidents: Array<{
        id: string;
        severity: string;
        category: string;
        client_ip: string | null;
        request_method: string | null;
        request_path: string | null;
        summary: string;
        auto_action_taken: string | null;
        created_at: string;
      }>;
      incident_summary_24h: Array<{ severity: string; count: number }>;
      audit_integrity: {
        checked_entries: number;
        chain_valid: boolean;
        broken_entries: number;
        first_broken_id: string | null;
        latest_hash: string | null;
      };
    }>('/api/security/status');
  },

  async runSecurityIntegrityAudit() {
    return localFetch<{
      audit_integrity: {
        checked_entries: number;
        chain_valid: boolean;
        broken_entries: number;
        first_broken_id: string | null;
        latest_hash: string | null;
      };
      certificates_integrity: {
        total_signed: number;
        verified: number;
        tampered_or_invalid: number;
        compromised_serials: string[];
      };
      checked_at: string;
    }>('/api/security/integrity');
  },

  async toggleSecurityLockdown(enabled: boolean, reason?: string) {
    return localFetch<{ ok: boolean; defense_state: Record<string, unknown> }>('/api/security/lockdown', {
      method: 'POST',
      body: JSON.stringify({ enabled, reason }),
    });
  },

  async revokeAllSessionsGlobally() {
    const resp = await localFetch<{ ok: boolean; session_epoch: number; fresh_admin_token?: string }>(
      '/api/security/revoke-all-sessions',
      { method: 'POST', body: '{}' }
    );
    if (resp.fresh_admin_token) {
      setStoredToken(resp.fresh_admin_token);
    }
    return resp;
  },

  async unblockSecurityIp(ip_address: string) {
    return localFetch<{ ok: boolean }>('/api/security/unblock-ip', {
      method: 'POST',
      body: JSON.stringify({ ip_address }),
    });
  },

  async unlockSecurityUser(user_id: string) {
    return localFetch<{ ok: boolean }>('/api/security/unlock-user', {
      method: 'POST',
      body: JSON.stringify({ user_id }),
    });
  },
};
