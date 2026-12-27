import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Copy, Edit3, KeyRound, Search, ShieldCheck, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { WORKFLOW_STATUSES, formatDate } from '../lib/constants';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { ParticipantRecord, TrainingClass } from '../types';

export function ParticipantManagementPage() {
  const { hasRole } = useAuth();
  const [participants, setParticipants] = useState<ParticipantRecord[]>([]);
  const [classes, setClasses] = useState<TrainingClass[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Edit modal
  const [editing, setEditing] = useState<ParticipantRecord | null>(null);
  const [editForm, setEditForm] = useState({ full_name: '', national_id: '', email: '', phone: '', organization: '', class_id: '' });

  // Correction request modal (ICT)
  const [correctionTarget, setCorrectionTarget] = useState<ParticipantRecord | null>(null);
  const [correctionNotes, setCorrectionNotes] = useState('');

  // Student Portal Account provisioning modal (PA / ICT / Admin)
  const [portalTarget, setPortalTarget] = useState<ParticipantRecord | null>(null);
  const [portalPassword, setPortalPassword] = useState('');
  const [portalResult, setPortalResult] = useState<{
    email: string;
    registration_number: string;
    temporary_password: string | null;
    created: boolean;
    password_reset: boolean;
  } | null>(null);
  const [provisioning, setProvisioning] = useState(false);

  const isPaOnly = hasRole('program_assistant') && !hasRole('admin', 'ict');
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, clsList] = await Promise.all([
        api.getParticipants({ search: search || undefined, status: statusFilter || undefined }),
        api.getClasses({ active_only: true, assigned_to_me: isPaOnly }).catch(() => [] as TrainingClass[]),
      ]);
      setParticipants(list);
      setClasses(clsList);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, isPaOnly]);

  useEffect(() => {
    load();
  }, [load]);

  function openEdit(p: ParticipantRecord) {
    setEditing(p);
    setEditForm({
      full_name: p.full_name,
      national_id: p.national_id || '',
      email: p.email,
      phone: p.phone,
      organization: p.organization || '',
      class_id: p.class_id || '',
    });
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    try {
      await api.updateParticipant(editing.id, {
        ...editForm,
        enrolment_id: editing.enrolment_id,
        class_id: editForm.class_id || null,
        resolve_correction: Boolean(editing.correction_requested),
      });
      setFeedback({
        type: 'success',
        text: editing.correction_requested
          ? `Correction submitted for ${editForm.full_name} and ICT notified.`
          : `Participant details updated for ${editForm.full_name}.`,
      });
      setEditing(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    }
  }

  async function handleIctVerify(p: ParticipantRecord) {
    try {
      await api.verifyParticipant(p.id);
      setFeedback({ type: 'success', text: `Verified participant record for ${p.full_name}.` });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Verification failed.' });
    }
  }

  async function submitCorrectionRequest(e: React.FormEvent) {
    e.preventDefault();
    if (!correctionTarget || !correctionNotes.trim()) return;
    try {
      await api.requestParticipantCorrection(correctionTarget.id, correctionNotes);
      setFeedback({ type: 'success', text: `Returned ${correctionTarget.full_name} to Program Assistant for correction.` });
      setCorrectionTarget(null);
      setCorrectionNotes('');
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to request correction.' });
    }
  }

  async function handleProvisionPortal(e: React.FormEvent) {
    e.preventDefault();
    if (!portalTarget) return;
    setProvisioning(true);
    setFeedback(null);
    try {
      const resp = await api.provisionParticipantPortal(portalTarget.id, {
        portal_password: portalPassword.trim() || undefined,
        reset_password: Boolean(portalTarget.user_id),
      });
      setPortalResult(resp.portal_account);
      setFeedback({
        type: 'success',
        text: resp.portal_account.created
          ? `Student Portal login created for ${portalTarget.full_name} (${portalTarget.registration_number}).`
          : `Student Portal login updated for ${portalTarget.full_name} (${portalTarget.registration_number}).`,
      });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Portal provisioning failed.' });
    } finally {
      setProvisioning(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Participant Management"
        badge="Embu Campus Registry"
        subtitle="Verify participant details, edit records prior to certificate generation, track clearances, and handle correction requests."
        actions={
          hasRole('admin', 'program_assistant', 'ict') ? (
            <Link
              to="/participants/register"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <UserPlus className="w-4 h-4" /> Register Participants
            </Link>
          ) : null
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by full name, registration number, email, or programme..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Workflow Statuses</option>
          {WORKFLOW_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading participants...</div>
        ) : participants.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No participants match your current filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Participant & Contact</th>
                  <th className="px-4 py-3 text-left">Programme & Dates</th>
                  <th className="px-4 py-3 text-left">Data Check</th>
                  <th className="px-4 py-3 text-left">Clearances</th>
                  <th className="px-4 py-3 text-left">Workflow Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {participants.map((p) => {
                  const hasActiveCert = Boolean(p.certificate_id && p.certificate_status !== 'Director Rejected');
                  const canPaEdit = hasRole('admin', 'ict') || (hasRole('program_assistant') && (!hasActiveCert || Boolean(p.correction_requested)));

                  return (
                    <tr key={p.enrolment_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900">{p.full_name}</p>
                        <p className="text-xs font-mono text-[#0E5528]">{p.registration_number}</p>
                        <p className="text-xs text-slate-500">{p.email} • {p.phone}</p>
                        {p.correction_requested ? (
                          <p className="mt-1 text-xs text-rose-700 font-medium flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Correction: {p.correction_notes}
                          </p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800">{p.programme_title}</p>
                        {p.class_code ? (
                          <span className="inline-block mt-1 px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[11px] font-bold">
                            Class: {p.class_code} — {p.class_name}
                          </span>
                        ) : null}
                        <p className="text-xs text-slate-500 mt-0.5">
                          {p.department} • {formatDate(p.training_start_date)} – {formatDate(p.training_completion_date)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 space-y-1">
                        {p.correction_requested ? (
                          <StatusBadge status="Rejected" />
                        ) : p.is_verified ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <ShieldCheck className="w-4 h-4" /> ICT Verified
                          </span>
                        ) : (
                          <span className="text-xs text-amber-700 font-medium">Unverified</span>
                        )}
                        <div>
                          {p.user_id ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-emerald-800">
                              <KeyRound className="w-3 h-3" /> Portal Active
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-[11px] font-semibold text-amber-800">
                              No Portal Login
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 space-y-1">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="text-slate-500 w-10">Acad:</span>
                          <StatusBadge status={p.academic_status} />
                        </div>
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="text-slate-500 w-10">Fin:</span>
                          <StatusBadge status={p.financial_status} />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={p.workflow_status} />
                        {p.serial_number ? (
                          <p className="text-[11px] font-mono text-slate-500 mt-1">{p.serial_number}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        {hasRole('admin', 'program_assistant', 'ict') ? (
                          <button
                            type="button"
                            onClick={() => {
                              setPortalTarget(p);
                              setPortalPassword('');
                              setPortalResult(null);
                            }}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold ${
                              p.user_id
                                ? 'border border-sky-200 text-sky-800 hover:bg-sky-50'
                                : 'bg-sky-700 text-white hover:bg-sky-800'
                            }`}
                          >
                            <KeyRound className="w-3.5 h-3.5" /> {p.user_id ? 'Portal Reset' : 'Create Portal Login'}
                          </button>
                        ) : null}
                        {canPaEdit ? (
                          <button
                            type="button"
                            onClick={() => openEdit(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                          >
                            <Edit3 className="w-3.5 h-3.5" /> {p.correction_requested ? 'Fix & Submit' : 'Edit'}
                          </button>
                        ) : null}
                        {hasRole('ict', 'admin') && !p.is_verified ? (
                          <button
                            type="button"
                            onClick={() => handleIctVerify(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Verify
                          </button>
                        ) : null}
                        {hasRole('ict', 'admin') ? (
                          <button
                            type="button"
                            onClick={() => {
                              setCorrectionTarget(p);
                              setCorrectionNotes(p.correction_notes || '');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-50"
                          >
                            Return
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Edit Modal */}
      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing?.correction_requested ? 'Submit Requested Participant Correction' : 'Edit Participant Details'}
        subtitle={editing ? `${editing.registration_number} • ${editing.programme_title}` : ''}
      >
        <form onSubmit={saveEdit} className="space-y-4">
          {editing?.correction_requested ? (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
              <strong>ICT Correction Note:</strong> {editing.correction_notes}
            </div>
          ) : null}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name (Certificate Display)</label>
            <input
              type="text"
              required
              value={editForm.full_name}
              onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">National ID</label>
              <input
                type="text"
                value={editForm.national_id}
                onChange={(e) => setEditForm({ ...editForm, national_id: e.target.value })}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input
                type="text"
                required
                value={editForm.phone}
                onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address</label>
            <input
              type="email"
              required
              value={editForm.email}
              onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Organization</label>
            <input
              type="text"
              value={editForm.organization}
              onChange={(e) => setEditForm({ ...editForm, organization: e.target.value })}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Registered Training Class</label>
            <select
              value={editForm.class_id}
              onChange={(e) => setEditForm({ ...editForm, class_id: e.target.value })}
              className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
            >
              <option value="">— No specific class assigned —</option>
              {classes
                .filter((c) => !editing || c.campus_id === editing.campus_id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name} ({c.programme_code})
                  </option>
                ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setEditing(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-semibold">
              {editing?.correction_requested ? 'Save & Submit Correction to ICT' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ICT Return for Correction Modal */}
      <Modal
        open={Boolean(correctionTarget)}
        onClose={() => setCorrectionTarget(null)}
        title="Return Participant Record for Correction"
        subtitle={correctionTarget ? `${correctionTarget.full_name} (${correctionTarget.registration_number})` : ''}
      >
        <form onSubmit={submitCorrectionRequest} className="space-y-4">
          <p className="text-xs text-slate-600">
            Specify the missing or incorrect fields. The Program Assistant will be notified immediately and certificate
            generation will remain blocked until resolved.
          </p>
          <textarea
            required
            rows={4}
            value={correctionNotes}
            onChange={(e) => setCorrectionNotes(e.target.value)}
            placeholder="e.g. National ID missing or surname spelling discrepancy..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCorrectionTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800">
              Send Correction Request
            </button>
          </div>
        </form>
      </Modal>

      {/* Provision / Reset Student Portal Account Modal */}
      <Modal
        open={Boolean(portalTarget)}
        onClose={() => {
          setPortalTarget(null);
          setPortalResult(null);
        }}
        title={portalTarget?.user_id ? 'Reset Student Portal Login Password' : 'Register Participant to Student Portal'}
        subtitle={portalTarget ? `${portalTarget.full_name} (${portalTarget.registration_number})` : ''}
      >
        {portalTarget ? (
          portalResult ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs text-emerald-900">
                <p className="font-bold text-sm">Student Portal Access Ready</p>
                <p><strong>Portal Sign-In Page:</strong> {window.location.origin}/login</p>
                <p><strong>Email Login:</strong> <span className="font-mono">{portalResult.email}</span></p>
                <p><strong>Registration Number Login:</strong> <span className="font-mono">{portalResult.registration_number}</span></p>
                <p>
                  <strong>Password:</strong>{' '}
                  <span className="font-mono font-extrabold text-emerald-800">
                    {portalResult.temporary_password || '(Unchanged)'}
                  </span>
                </p>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const txt = `KSG Student Portal Login\nURL: ${window.location.origin}/login\nEmail: ${portalResult.email}\nReg No: ${portalResult.registration_number}\nPassword: ${portalResult.temporary_password || ''}`;
                    navigator.clipboard?.writeText(txt);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy Credentials
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPortalTarget(null);
                    setPortalResult(null);
                  }}
                  className="px-5 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-bold"
                >
                  Done
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleProvisionPortal} className="space-y-4">
              <p className="text-xs text-slate-600">
                {portalTarget.user_id
                  ? `Reset the Student Portal password for ${portalTarget.full_name}. They will sign in at /login with ${portalTarget.email} or ${portalTarget.registration_number}.`
                  : `Create a Student Portal login account for ${portalTarget.full_name} so they can immediately sign in at /login using ${portalTarget.email} or ${portalTarget.registration_number}.`}
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Portal Password (Optional — leave blank to auto-generate a secure temporary password)
                </label>
                <input
                  type="text"
                  minLength={portalPassword ? 8 : undefined}
                  value={portalPassword}
                  onChange={(e) => setPortalPassword(e.target.value)}
                  placeholder="Min 8 characters, or leave blank to auto-generate"
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setPortalTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={provisioning}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36] disabled:opacity-60"
                >
                  <KeyRound className="w-4 h-4" />{' '}
                  {provisioning ? 'Provisioning...' : portalTarget.user_id ? 'Reset Portal Password' : 'Create Student Portal Account'}
                </button>
              </div>
            </form>
          )
        ) : null}
      </Modal>
    </div>
  );
}
