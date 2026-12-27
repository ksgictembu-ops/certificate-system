import React, { useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  KeyRound,
  Sparkles,
  Upload,
  UserPlus,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { AlertBanner, PageHeader } from '../components/ui';
import type { Campus, Programme, TrainingClass } from '../types';

interface ParsedRow {
  full_name: string;
  registration_number: string;
  national_id: string;
  email: string;
  phone: string;
  programme_code: string;
  class_code?: string;
  organization: string;
  gender: string;
  training_start_date: string;
  training_completion_date: string;
  portal_password?: string;
}

interface ProvisionedPortalCard {
  full_name: string;
  email: string;
  registration_number: string;
  temporary_password: string | null;
  created: boolean;
  linked_existing: boolean;
}

function parseCsvText(csv: string): ParsedRow[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, '').toLowerCase());
  const rows: ParsedRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] || '';
    });
    rows.push({
      full_name: obj.full_name || obj.name || '',
      registration_number: obj.registration_number || obj.reg_no || '',
      national_id: obj.national_id || obj.id_number || '',
      email: obj.email || '',
      phone: obj.phone || '',
      programme_code: obj.programme_code || obj.programme || obj.course || '',
      class_code: obj.class_code || obj.class || '',
      organization: obj.organization || '',
      gender: obj.gender || '',
      training_start_date: obj.training_start_date || obj.start_date || '',
      training_completion_date: obj.training_completion_date || obj.completion_date || '',
      portal_password: obj.portal_password || '',
    });
  }
  return rows;
}

export function ParticipantRegistrationPage() {
  const { user, hasRole } = useAuth();
  const isPaOnly = hasRole('program_assistant') && !hasRole('admin', 'ict');
  const [searchParams] = useSearchParams();
  const preselectedClassId = searchParams.get('class_id') || '';
  const [tab, setTab] = useState<'single' | 'bulk'>(searchParams.get('tab') === 'bulk' ? 'bulk' : 'single');

  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [classes, setClasses] = useState<TrainingClass[]>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);

  // Single registration form state (10 required fields + Assigned Class + Student Portal provisioning)
  const [form, setForm] = useState({
    full_name: '',
    registration_number: '',
    national_id: '',
    email: '',
    phone: '',
    programme_id: '',
    class_id: '',
    department: '',
    organization: '',
    gender: 'Female',
    training_start_date: '2026-11-02',
    training_completion_date: '2026-11-27',
    cohort: '',
    campus_id: user?.campus_id || '',
    create_portal_account: true,
    portal_password: '',
  });
  const [showPortalPass, setShowPortalPass] = useState(false);
  const [autoRegMode, setAutoRegMode] = useState(true);
  const [autoRegPreview, setAutoRegPreview] = useState('');
  const [loadingAutoReg, setLoadingAutoReg] = useState(false);
  const [lastProvisioned, setLastProvisioned] = useState<ProvisionedPortalCard | null>(null);
  const [copied, setCopied] = useState(false);

  // Bulk upload state
  const [parsedRows, setParsedRows] = useState<ParsedRow[]>([]);
  const [bulkCreatePortals, setBulkCreatePortals] = useState(true);
  const [bulkDefaultPassword, setBulkDefaultPassword] = useState('');
  const [bulkResult, setBulkResult] = useState<{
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
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    Promise.all([
      api.getProgrammes(),
      api.getCampuses(),
      api.getClasses({ active_only: true, assigned_to_me: isPaOnly }),
    ]).then(([progs, camps, clsList]) => {
      setProgrammes(progs);
      setCampuses(camps);
      setClasses(clsList);
      const preferredClass =
        (preselectedClassId ? clsList.find((c) => c.id === preselectedClassId) : null) || clsList[0] || null;
      const initialProg =
        (preferredClass ? progs.find((p) => p.id === preferredClass.programme_id) : null) || progs[0] || null;
      if (initialProg) {
        setForm((prev) => ({
          ...prev,
          programme_id: preferredClass?.programme_id || prev.programme_id || initialProg.id,
          class_id: preferredClass?.id || prev.class_id || '',
          department: initialProg.department || prev.department,
          cohort: preferredClass?.name || prev.cohort || '',
          training_start_date: preferredClass?.training_start_date || prev.training_start_date,
          training_completion_date: preferredClass?.training_completion_date || prev.training_completion_date,
          campus_id: prev.campus_id || user?.campus_id || camps[0]?.id || '',
        }));
      }
    });
  }, [user?.campus_id, isPaOnly, preselectedClassId]);

  function handleProgrammeChange(progId: string) {
    const found = programmes.find((p) => p.id === progId);
    const matchingClass = classes.find((c) => c.programme_id === progId);
    setForm((prev) => ({
      ...prev,
      programme_id: progId,
      class_id: matchingClass?.id || '',
      department: found?.department || prev.department,
      cohort: matchingClass?.name || '',
      training_start_date: matchingClass?.training_start_date || prev.training_start_date,
      training_completion_date: matchingClass?.training_completion_date || prev.training_completion_date,
    }));
  }

  function handleClassChange(classId: string) {
    const chosen = classes.find((c) => c.id === classId);
    setForm((prev) => ({
      ...prev,
      class_id: classId,
      cohort: chosen?.name || prev.cohort,
      training_start_date: chosen?.training_start_date || prev.training_start_date,
      training_completion_date: chosen?.training_completion_date || prev.training_completion_date,
    }));
  }

  const refreshNextRegistrationNumber = React.useCallback(
    async (classId: string, programmeId: string, campusId: string) => {
      if (!classId && !programmeId) return;
      setLoadingAutoReg(true);
      try {
        const res = await api.getNextRegistrationNumber({
          class_id: classId || undefined,
          programme_id: programmeId || undefined,
          campus_id: campusId || undefined,
        });
        setAutoRegPreview(res.registration_number);
        setForm((prev) => ({ ...prev, registration_number: res.registration_number }));
      } catch {
        // ignore preview fetch errors
      } finally {
        setLoadingAutoReg(false);
      }
    },
    []
  );

  useEffect(() => {
    if (autoRegMode && (form.class_id || form.programme_id)) {
      refreshNextRegistrationNumber(form.class_id, form.programme_id, form.campus_id);
    }
  }, [autoRegMode, form.class_id, form.programme_id, form.campus_id, refreshNextRegistrationNumber]);

  async function handleSingleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    setLastProvisioned(null);
    setCopied(false);
    try {
      const payload = {
        ...form,
        registration_number: autoRegMode ? '' : form.registration_number,
        auto_generate_registration_number: autoRegMode,
      };
      const resp = await api.createParticipant(payload);
      const registeredName = form.full_name.trim();
      const registeredReg = (
        resp.registration_number ||
        resp.portal_account?.registration_number ||
        form.registration_number
      )
        .trim()
        .toUpperCase();

      if (resp.portal_account) {
        setLastProvisioned({
          full_name: registeredName,
          email: resp.portal_account.email,
          registration_number: resp.portal_account.registration_number,
          temporary_password: resp.portal_account.temporary_password,
          created: resp.portal_account.created,
          linked_existing: resp.portal_account.linked_existing,
        });
      }

      setFeedback({
        type: 'success',
        text: resp.portal_account
          ? `Participant ${registeredName} assigned Registration No. ${registeredReg} AND provisioned for Student Portal login! Routed for Academic & Financial clearance.`
          : `Participant ${registeredName} assigned Registration No. ${registeredReg} successfully and routed for Academic & Financial clearance.`,
      });
      setForm((prev) => ({
        ...prev,
        full_name: '',
        registration_number: autoRegMode ? prev.registration_number : '',
        national_id: '',
        email: '',
        phone: '',
        organization: '',
        portal_password: '',
      }));
      if (autoRegMode) {
        await refreshNextRegistrationNumber(form.class_id, form.programme_id, form.campus_id);
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Registration failed.' });
    } finally {
      setSubmitting(false);
    }
  }

  function copySingleCredentials() {
    if (!lastProvisioned) return;
    const text = [
      `KSG Embu Campus — Student Portal Login Credentials`,
      `Participant: ${lastProvisioned.full_name}`,
      `Portal URL: ${window.location.origin}/login`,
      `Email Login: ${lastProvisioned.email}`,
      `Registration No. Login: ${lastProvisioned.registration_number}`,
      lastProvisioned.temporary_password ? `Password: ${lastProvisioned.temporary_password}` : `Password: (Existing participant portal password remains active)`,
    ].join('\n');
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFeedback(null);
    setBulkResult(null);

    try {
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const { default: readXlsxFile } = await import('read-excel-file');
        const matrix = await readXlsxFile(file);
        if (matrix.length < 2) throw new Error('Excel file contains no data rows.');
        const headers = matrix[0].map((h) => String(h || '').trim().toLowerCase());
        const rows: ParsedRow[] = matrix.slice(1).map((r) => {
          const obj: Record<string, string> = {};
          headers.forEach((h, i) => {
            const val = r[i];
            obj[h] = val instanceof Date ? val.toISOString().slice(0, 10) : String(val ?? '').trim();
          });
          return {
            full_name: obj.full_name || obj.name || '',
            registration_number: obj.registration_number || obj.reg_no || '',
            national_id: obj.national_id || '',
            email: obj.email || '',
            phone: obj.phone || '',
            programme_code: obj.programme_code || obj.programme || '',
            class_code: obj.class_code || obj.class || '',
            organization: obj.organization || '',
            gender: obj.gender || '',
            training_start_date: obj.training_start_date || '',
            training_completion_date: obj.training_completion_date || '',
            portal_password: obj.portal_password || '',
          };
        });
        setParsedRows(rows.filter((r) => r.full_name || r.registration_number));
      } else {
        const text = await file.text();
        setParsedRows(parseCsvText(text));
      }
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to parse spreadsheet.' });
    } finally {
      e.target.value = '';
    }
  }

  async function handleBulkImport() {
    if (parsedRows.length === 0) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const resp = await api.bulkUploadParticipants(
        parsedRows as unknown as Array<Record<string, unknown>>,
        {
          create_portal_accounts: bulkCreatePortals,
          default_portal_password: bulkDefaultPassword,
        }
      );
      setBulkResult(resp);
      setFeedback({
        type: resp.imported_count > 0 ? 'success' : 'error',
        text: `Bulk import completed: ${resp.imported_count} registered${bulkCreatePortals ? ' with Student Portal accounts' : ''}, ${resp.error_count} skipped/errors.`,
      });
      if (resp.error_count === 0) setParsedRows([]);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Bulk import failed.' });
    } finally {
      setSubmitting(false);
    }
  }

  function downloadBulkCredentialsCsv() {
    if (!bulkResult || bulkResult.created.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      'Registration No,Full Name,Email,Portal Login URL,Temporary Password,Portal Status',
      ...bulkResult.created.map((c) =>
        [
          c.registration_number,
          c.full_name,
          c.email,
          `${window.location.origin}/login`,
          c.temporary_password || '(Existing account password)',
          c.portal_status,
        ]
          .map(esc)
          .join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KSG-Embu-Student-Portal-Credentials-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function downloadCsvTemplate() {
    const sample1 = classes[0];
    const sample2 = classes[1] || classes[0];
    const csv = [
      'full_name,registration_number,national_id,email,phone,programme_code,class_code,organization,gender,training_start_date,training_completion_date,portal_password',
      `Jane Wanjiru Kamau [DEMO],,DEMO-34112233,jane.kamau.demo@participants.ksg.ac.ke,+254722100021,${sample1?.programme_code || 'SLDP-2026'},${sample1?.code || 'SLDP-2026-A'},Embu County Government,Female,${sample1?.training_start_date || '2026-11-02'},${sample1?.training_completion_date || '2026-12-11'},`,
      `Moses Kiprop Ruto [DEMO],,DEMO-35112244,moses.ruto.demo@participants.ksg.ac.ke,+254722100022,${sample2?.programme_code || 'PFM-2026'},${sample2?.code || 'PFM-2026-A'},National Treasury,Male,${sample2?.training_start_date || '2026-11-09'},${sample2?.training_completion_date || '2026-11-20'},`,
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'KSG-Embu-Participants-Bulk-Template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Participant Registration & Student Portal Enrollment"
        badge="Step 1 of Workflow"
        subtitle="Register participants individually or in bulk (Excel/CSV) and automatically create their Student Portal login accounts so they can sign in immediately."
        actions={
          <Link
            to="/participants"
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            View All Submitted Participants
          </Link>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* Program Assistant Assigned-Classes Scope Banner */}
      {isPaOnly ? (
        classes.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">No Classes Assigned Yet</p>
              <p className="mt-0.5">
                System Admin must assign you to at least one Training Class before you can register participants.
              </p>
            </div>
          </div>
        ) : (
          <div className="p-3.5 rounded-xl bg-[#E6F4EC] border border-[#CBE7D6] text-xs text-[#0B4320] flex flex-wrap items-center gap-2">
            <span className="font-bold text-[#0E5528]">Your Assigned Classes ({classes.length}):</span>
            {classes.map((c) => (
              <span key={c.id} className="px-2 py-0.5 rounded bg-white border border-[#CBE7D6] font-mono font-bold text-[#0E5528]">
                {c.code} — {c.name}
              </span>
            ))}
          </div>
        )
      ) : null}

      {/* Issued Student Portal Login Credentials Card */}
      {lastProvisioned ? (
        <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-5 space-y-3 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-emerald-900">
              <div className="p-2 rounded-lg bg-emerald-700 text-white">
                <KeyRound className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold">
                  Student Portal Login {lastProvisioned.created ? 'Created' : 'Linked'} for {lastProvisioned.full_name}
                </h2>
                <p className="text-xs text-emerald-800">
                  The participant can now sign in at <strong>/login</strong> using either their Email or Registration Number.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={copySingleCredentials}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shrink-0"
            >
              <Copy className="w-3.5 h-3.5" /> {copied ? 'Copied!' : 'Copy Login Credentials'}
            </button>
          </div>
          <div className="grid sm:grid-cols-3 gap-3 bg-white rounded-xl border border-emerald-200 p-3.5 text-xs">
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500">Email Login</p>
              <p className="font-mono font-bold text-slate-900 mt-0.5 break-all">{lastProvisioned.email}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500">Registration No. Login</p>
              <p className="font-mono font-bold text-[#0E5528] mt-0.5">{lastProvisioned.registration_number}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-slate-500">Initial Portal Password</p>
              <p className="font-mono font-extrabold text-emerald-800 mt-0.5">
                {lastProvisioned.temporary_password || '(Existing account password retained)'}
              </p>
            </div>
          </div>
        </div>
      ) : null}

      {/* Tabs */}
      <div className="inline-flex rounded-xl bg-slate-200/70 p-1">
        <button
          type="button"
          onClick={() => setTab('single')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            tab === 'single' ? 'bg-white text-[#0E5528] shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <UserPlus className="w-4 h-4" /> Individual Registration
        </button>
        <button
          type="button"
          onClick={() => setTab('bulk')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            tab === 'bulk' ? 'bg-white text-[#0E5528] shadow-xs' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" /> Bulk Excel / CSV Upload
        </button>
      </div>

      {tab === 'single' ? (
        <form onSubmit={handleSingleSubmit} className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Full Name (Exactly as it should appear on Certificate) *
              </label>
              <input
                type="text"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                placeholder="e.g. Grace Wanjiku Mwangi"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="text-xs font-semibold uppercase text-slate-700 flex items-center gap-1.5">
                  <span>Registration / Admission No. *</span>
                  {autoRegMode ? (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] text-[10px] font-bold normal-case">
                      <Sparkles className="w-3 h-3" /> Auto by Class
                    </span>
                  ) : null}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const nextAuto = !autoRegMode;
                    setAutoRegMode(nextAuto);
                    if (nextAuto) {
                      setForm((prev) => ({ ...prev, registration_number: autoRegPreview }));
                    }
                  }}
                  className="text-[11px] font-semibold text-[#0E5528] hover:underline"
                >
                  {autoRegMode ? 'Manual override' : 'Use Auto by Class'}
                </button>
              </div>
              <input
                type="text"
                required={!autoRegMode}
                readOnly={autoRegMode}
                value={autoRegMode ? (loadingAutoReg ? 'Generating...' : autoRegPreview || form.registration_number) : form.registration_number}
                onChange={(e) => {
                  if (!autoRegMode) setForm({ ...form, registration_number: e.target.value.toUpperCase() });
                }}
                placeholder="Auto-generated per selected class"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-sm font-mono uppercase ${
                  autoRegMode
                    ? 'border-[#CBE7D6] bg-[#E6F4EC]/50 text-[#0E5528] font-bold cursor-not-allowed'
                    : 'border-slate-300 bg-white text-slate-900'
                }`}
              />
              {autoRegMode ? (
                <p className="mt-1 text-[11px] text-slate-500">
                  Generated automatically from the selected class code (updates live when you switch classes).
                </p>
              ) : null}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                National ID / Approved ID Ref
              </label>
              <input
                type="text"
                value={form.national_id}
                onChange={(e) => setForm({ ...form, national_id: e.target.value })}
                placeholder="ID / Passport Reference"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Email Address *</label>
              <input
                type="email"
                required
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="participant@county.go.ke"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Phone Number *</label>
              <input
                type="text"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+2547XXXXXXXX"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Course / Programme Name *
              </label>
              <select
                required
                value={form.programme_id}
                onChange={(e) => handleProgrammeChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {(isPaOnly
                  ? programmes.filter((p) => classes.some((c) => c.programme_id === p.id))
                  : programmes
                ).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Training Department</label>
              <input
                type="text"
                readOnly
                value={form.department}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                {isPaOnly
                  ? 'Assigned Training Class * (Required — Scoped to Your Assigned Classes)'
                  : 'Training Class / Cohort (Determines Approving Lecturer)'}
              </label>
              <select
                required={isPaOnly}
                value={form.class_id}
                onChange={(e) => handleClassChange(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                {!isPaOnly ? <option value="">— No specific class selected (programme default) —</option> : null}
                {classes
                  .filter((c) => c.programme_id === form.programme_id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                      {c.assigned_lecturers.length > 0
                        ? ` (Lecturer: ${c.assigned_lecturers.map((l) => l.full_name).join(', ')})`
                        : ' (No Lecturer assigned yet)'}
                    </option>
                  ))}
              </select>
              {(() => {
                const chosen = classes.find((c) => c.id === form.class_id);
                if (!chosen) return null;
                return (
                  <p className="mt-1 text-xs text-[#0E5528] font-medium">
                    {chosen.assigned_lecturers.length > 0
                      ? `Assigned Approving Lecturer(s): ${chosen.assigned_lecturers.map((l) => l.full_name).join(', ')}`
                      : 'Note: System Admin has not yet assigned a Lecturer to this class.'}
                  </p>
                );
              })()}
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Training Start Date *</label>
              <input
                type="date"
                required
                value={form.training_start_date}
                onChange={(e) => setForm({ ...form, training_start_date: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Training Completion Date *
              </label>
              <input
                type="date"
                required
                value={form.training_completion_date}
                onChange={(e) => setForm({ ...form, training_completion_date: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Campus *</label>
              <select
                disabled={!hasRole('admin')}
                value={form.campus_id}
                onChange={(e) => setForm({ ...form, campus_id: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Sponsoring Organization</label>
              <input
                type="text"
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                placeholder="Ministry / County / Agency"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Gender</label>
              <select
                value={form.gender}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">Cohort Reference</label>
              <input
                type="text"
                value={form.cohort}
                onChange={(e) => setForm({ ...form, cohort: e.target.value })}
                placeholder="e.g. SLDP Cohort 44/2026"
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Student Portal Login Provisioning Section */}
          <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.create_portal_account}
                  onChange={(e) => setForm({ ...form, create_portal_account: e.target.checked })}
                  className="w-4 h-4 mt-0.5 accent-[#0E5528]"
                />
                <div>
                  <span className="text-sm font-bold text-[#0E5528] flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4" /> Register Participant to Student Portal (Immediate Login Access)
                  </span>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Automatically creates a Student/Participant Portal account linked to this registration so the
                    participant can log in using their Email or Registration Number.
                  </p>
                </div>
              </label>
            </div>

            {form.create_portal_account ? (
              <div className="grid sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Initial Student Portal Password (Optional — leave blank to auto-generate)
                  </label>
                  <div className="relative">
                    <input
                      type={showPortalPass ? 'text' : 'password'}
                      minLength={form.portal_password ? 8 : undefined}
                      value={form.portal_password}
                      onChange={(e) => setForm({ ...form, portal_password: e.target.value })}
                      placeholder="Auto-generates secure password if blank (min 8 chars)"
                      className="w-full pl-3.5 pr-10 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPortalPass((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                    >
                      {showPortalPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="flex items-end">
                  <p className="text-xs text-sky-900 bg-white/80 border border-sky-200 rounded-lg px-3 py-2">
                    Participant can log in immediately at <strong>/login</strong> using either{' '}
                    <strong>{form.email || 'their email'}</strong> or{' '}
                    <strong>{form.registration_number.toUpperCase() || 'their registration number'}</strong>.
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              Registration automatically initializes Academic Clearance, Financial Ledger, and Student Portal Access.
            </p>
            <button
              type="submit"
              disabled={submitting || (isPaOnly && !form.class_id)}
              className="px-6 py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36] disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />{' '}
              {submitting ? 'Registering...' : 'Register Participant & Create Portal Login'}
            </button>
          </div>
        </form>
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h2 className="text-base font-bold text-[#0E5528]">Bulk Upload Participants (Excel .xlsx or CSV)</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Required columns: full_name, email, phone, programme_code, class_code, training_start_date, training_completion_date. Leave <strong>registration_number</strong> blank to auto-generate sequentially per class!
              </p>
            </div>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
            >
              <Download className="w-4 h-4" /> Download Sample CSV Template
            </button>
          </div>

          {/* Bulk Student Portal Provisioning Options */}
          <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-bold text-[#0E5528] cursor-pointer">
              <input
                type="checkbox"
                checked={bulkCreatePortals}
                onChange={(e) => setBulkCreatePortals(e.target.checked)}
                className="w-4 h-4 accent-[#0E5528]"
              />
              Automatically register every uploaded participant into the Student Portal
            </label>
            {bulkCreatePortals ? (
              <div className="max-w-md">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Optional Batch Default Password (leave blank to auto-generate unique password per participant)
                </label>
                <input
                  type="text"
                  value={bulkDefaultPassword}
                  onChange={(e) => setBulkDefaultPassword(e.target.value)}
                  placeholder="Optional (min 8 chars) — overrides blank portal_password cells"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
            ) : null}
          </div>

          <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-300 rounded-xl p-8 bg-slate-50 hover:bg-slate-100/70 cursor-pointer transition-colors">
            <Upload className="w-8 h-8 text-[#0E5528] mb-2" />
            <span className="text-sm font-bold text-[#0E5528]">Click to choose .CSV or .XLSX spreadsheet</span>
            <span className="text-xs text-slate-500 mt-1">Duplicates by registration number are automatically detected and rejected</span>
            <input type="file" accept=".csv,.xlsx" onChange={handleFileSelect} className="hidden" />
          </label>

          {parsedRows.length > 0 ? (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Preview ({parsedRows.length} rows ready for import)</h3>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleBulkImport}
                  className="px-5 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 disabled:opacity-60"
                >
                  {submitting ? 'Importing & Creating Accounts...' : `Import ${parsedRows.length} Participants`}
                </button>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Reg No</th>
                      <th className="px-3 py-2 text-left">Full Name</th>
                      <th className="px-3 py-2 text-left">Email</th>
                      <th className="px-3 py-2 text-left">Programme</th>
                      <th className="px-3 py-2 text-left">Dates</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsedRows.slice(0, 20).map((r, i) => (
                      <tr key={i}>
                        <td className="px-3 py-2 font-mono">
                          {r.registration_number || <span className="text-[#0E5528] font-semibold">Auto ({r.class_code || r.programme_code})</span>}
                        </td>
                        <td className="px-3 py-2 font-medium">{r.full_name}</td>
                        <td className="px-3 py-2">{r.email}</td>
                        <td className="px-3 py-2">{r.programme_code}</td>
                        <td className="px-3 py-2">{r.training_start_date} → {r.training_completion_date}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {/* Bulk Provisioned Student Portal Credentials Summary */}
          {bulkResult && bulkResult.created.length > 0 ? (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-emerald-900 flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4" /> Newly Registered Student Portal Accounts ({bulkResult.created.length})
                </h3>
                <button
                  type="button"
                  onClick={downloadBulkCredentialsCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                >
                  <Download className="w-3.5 h-3.5" /> Download Student Portal Credentials CSV
                </button>
              </div>
              <div className="overflow-x-auto bg-white rounded-lg border border-emerald-200">
                <table className="w-full text-xs">
                  <thead className="bg-emerald-50/70 text-emerald-900 uppercase border-b border-emerald-200">
                    <tr>
                      <th className="px-3 py-2 text-left">Reg No</th>
                      <th className="px-3 py-2 text-left">Full Name</th>
                      <th className="px-3 py-2 text-left">Email Login</th>
                      <th className="px-3 py-2 text-left">Temporary Password</th>
                      <th className="px-3 py-2 text-left">Portal Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bulkResult.created.map((c) => (
                      <tr key={c.participant_id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#0E5528]">{c.registration_number}</td>
                        <td className="px-3 py-2 font-medium">{c.full_name}</td>
                        <td className="px-3 py-2 font-mono">{c.email}</td>
                        <td className="px-3 py-2 font-mono font-bold text-emerald-800">{c.temporary_password || '—'}</td>
                        <td className="px-3 py-2">{c.portal_status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {bulkResult && bulkResult.errors.length > 0 ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-1.5 text-xs text-rose-900">
              <p className="font-bold flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4" /> Rows skipped due to validation or duplicate rules:
              </p>
              {bulkResult.errors.map((e, idx) => (
                <p key={idx}>
                  Row {e.row} ({e.registration_number || 'N/A'}): {e.error}
                </p>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
