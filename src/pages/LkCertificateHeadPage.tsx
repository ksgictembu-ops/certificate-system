import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileBadge2,
  Search,
  Send,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatDateTime } from '../lib/constants';
import { AlertBanner, KpiCard, Modal, PageHeader, StatusBadge } from '../components/ui';
import { CertificateVisualPreview } from '../components/CertificateVisualPreview';
import type { Campus, CertificateRecord, LowerKabeteOverview } from '../types';

export function LkCertificateHeadPage() {
  const { hasRole } = useAuth();
  const [overview, setOverview] = useState<LowerKabeteOverview | null>(null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [campusFilter, setCampusFilter] = useState('all');
  const [tab, setTab] = useState<'queue' | 'forwarded' | 'all'>('queue');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [previewMode, setPreviewMode] = useState<'visual' | 'pdf'>('visual');
  const [rejectTarget, setRejectTarget] = useState<CertificateRecord | null>(null);
  const [rejectComment, setRejectComment] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const canAct = hasRole('lk_certificate_head');

  useEffect(() => {
    api.getCampuses().then(setCampuses).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.getLowerKabeteOverview({
        campus_id: campusFilter,
        search: search || undefined,
      });
      setOverview(data);
    } finally {
      setLoading(false);
    }
  }, [campusFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const allCerts = overview?.certificates || [];
  const queueCerts = allCerts.filter((c) =>
    ['Awaiting Lower Kabete Verification', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(c.status)
  );
  const forwardedCerts = allCerts.filter((c) =>
    ['Awaiting Senior Director Academic Affairs', 'Awaiting Director General Approval', 'Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status)
  );
  const displayCerts = tab === 'queue' ? queueCerts : tab === 'forwarded' ? forwardedCerts : allCerts;

  function togglePick(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleForwardToSdaa(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await api.lkHeadDecide({
        certificate_ids: ids,
        action: 'approve',
        comments: 'Checked campus director submission and verified for Senior Director Academic Affairs approval.',
      });
      const okCount = resp.results.filter((r) => r.ok).length;
      const errMsgs = resp.results.filter((r) => !r.ok).map((r) => r.error).join('; ');
      setFeedback({
        type: okCount > 0 ? 'success' : 'error',
        text:
          okCount > 0
            ? `Verified ${okCount} certificate(s) and forwarded to the Senior Director, Academic Affairs.${errMsgs ? ` Skipped: ${errMsgs}` : ''}`
            : `Action failed: ${errMsgs}`,
      });
      setSelectedIds([]);
      setPreviewCert(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Forwarding failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget || !rejectComment.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.lkHeadDecide({
        certificate_ids: [rejectTarget.id],
        action: 'reject',
        comments: rejectComment,
      });
      setFeedback({
        type: 'success',
        text: `Returned certificate ${rejectTarget.serial_number} to ${rejectTarget.campus_name} with comments.`,
      });
      setRejectTarget(null);
      setRejectComment('');
      setPreviewCert(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Rejection failed.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lower Kabete — Head of Certificate Production"
        badge="Lower Kabete HQ • Stage 1"
        subtitle="Inspect certificates approved by Campus Directors from all KSG campuses, verify formatting & accuracy, and forward verified certificates to the Senior Director, Academic Affairs."
        actions={
          <>
            <Link
              to="/lower-kabete"
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              Lower Kabete Hub
            </Link>
            {canAct && selectedIds.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleForwardToSdaa(selectedIds)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#059678] text-white text-xs font-bold hover:bg-[#047C63] shadow-xs"
              >
                <Send className="w-4 h-4" /> Verify & Send Selected to SDAA ({selectedIds.length})
              </button>
            ) : null}
          </>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* HQ Pipeline KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Awaiting Your Verification"
          value={overview?.counts.awaiting_lk_head ?? 0}
          subtext="Approved by Campus Directors"
          icon={<Clock className="w-5 h-5" />}
          tone="green"
        />
        <KpiCard
          label="At Senior Dir. Academic Affairs"
          value={overview?.counts.awaiting_sdaa ?? 0}
          subtext="Forwarded for SDAA signature"
          icon={<FileBadge2 className="w-5 h-5" />}
          tone="sky"
        />
        <KpiCard
          label="At Director General"
          value={overview?.counts.awaiting_dg ?? 0}
          subtext="SDAA signed, pending final DG"
          icon={<Send className="w-5 h-5" />}
          tone="gold"
        />
        <KpiCard
          label="Dual-Signed & Released"
          value={overview?.counts.dual_signed_released ?? 0}
          subtext="Delivered to Participant Portal"
          icon={<CheckCircle2 className="w-5 h-5" />}
          tone="navy"
        />
      </div>

      {/* Filter & Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {[
            { id: 'queue', label: `Pending Check (${queueCerts.length})` },
            { id: 'forwarded', label: `Forwarded / Signed (${forwardedCerts.length})` },
            { id: 'all', label: `All Campuses (${allCerts.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                tab === t.id ? 'bg-[#0E5528] text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search serial, participant, campus..."
              className="pl-9 pr-3 py-2 rounded-lg border border-slate-300 text-xs w-60"
            />
          </div>
          <select
            value={campusFilter}
            onChange={(e) => setCampusFilter(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
          >
            <option value="all">All KSG Campuses</option>
            {campuses.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Certificates Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3">
          <p className="text-sm font-bold text-[#0B4320]">
            Certificates Received from Campus Directors ({displayCerts.length})
          </p>
          {canAct && tab === 'queue' && queueCerts.length > 0 ? (
            <button
              type="button"
              onClick={() =>
                setSelectedIds(selectedIds.length === queueCerts.length ? [] : queueCerts.map((c) => c.id))
              }
              className="text-xs font-bold text-[#0E5528] hover:underline"
            >
              {selectedIds.length === queueCerts.length ? 'Clear Selection' : `Select All (${queueCerts.length})`}
            </button>
          ) : null}
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading cross-campus submissions...</div>
        ) : displayCerts.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">No certificates in this view.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  {canAct && tab === 'queue' ? <th className="px-4 py-3 text-left w-10">Pick</th> : null}
                  <th className="px-4 py-3 text-left">Origin Campus & Director</th>
                  <th className="px-4 py-3 text-left">Participant & Serial</th>
                  <th className="px-4 py-3 text-left">Programme</th>
                  <th className="px-4 py-3 text-left">HQ Pipeline Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayCerts.map((c) => {
                  const actionable =
                    canAct &&
                    ['Awaiting Lower Kabete Verification', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(
                      c.status
                    );
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      {canAct && tab === 'queue' ? (
                        <td className="px-4 py-3.5">
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(c.id)}
                            onChange={() => togglePick(c.id)}
                            className="w-4 h-4 accent-[#0E5528]"
                          />
                        </td>
                      ) : null}
                      <td className="px-4 py-3.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E5528] bg-[#E6F4EC] border border-[#CBE7D6] px-2.5 py-0.5 rounded-full">
                          <Building2 className="w-3.5 h-3.5" /> {c.campus_name}
                        </span>
                        <p className="text-xs text-slate-600 mt-1">
                          Campus Dir: <strong>{c.campus_director_name || 'Campus Director'}</strong>
                        </p>
                        <p className="text-[11px] text-slate-400">{formatDateTime(c.campus_director_approved_at)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900">{c.recipient_name}</p>
                        <p className="text-xs font-mono text-[#0E5528] font-semibold">{c.serial_number}</p>
                        <p className="text-[11px] text-slate-500">{c.registration_number}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{c.programme_title}</p>
                        <p className="text-xs text-slate-500">
                          {c.certificate_type} • Completed {formatDate(c.completion_date)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={c.status} />
                        {c.rejection_comments ? (
                          <p className="text-[11px] text-rose-700 mt-1 max-w-52">{c.rejection_comments}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewCert(c);
                            setPreviewMode('visual');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> Inspect
                        </button>
                        {actionable ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleForwardToSdaa([c.id])}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#059678] text-white text-xs font-bold hover:bg-[#047C63]"
                            >
                              <Send className="w-3.5 h-3.5" /> Send to SDAA
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setRejectTarget(c);
                                setRejectComment('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Return
                            </button>
                          </>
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

      {/* Inspect Modal */}
      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="Lower Kabete HQ Certificate Quality Check"
        subtitle={previewCert ? `${previewCert.serial_number} • Origin: ${previewCert.campus_name}` : ''}
      >
        {previewCert ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="inline-flex rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setPreviewMode('visual')}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${previewMode === 'visual' ? 'bg-white text-[#0E5528] shadow-xs' : 'text-slate-600'}`}
                >
                  Certificate Layout Check
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('pdf')}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${previewMode === 'pdf' ? 'bg-white text-[#0E5528] shadow-xs' : 'text-slate-600'}`}
                >
                  Rendered PDF Check
                </button>
              </div>
              <StatusBadge status={previewCert.status} />
            </div>

            {previewMode === 'visual' ? (
              <CertificateVisualPreview
                recipientName={previewCert.recipient_name}
                programmeTitle={previewCert.programme_title}
                trainingDuration={previewCert.training_duration}
                completionDate={previewCert.completion_date}
                serialNumber={previewCert.serial_number}
                campusName={previewCert.campus_name}
                certificateType={previewCert.certificate_type}
                primaryColor={previewCert.primary_color}
                accentColor={previewCert.accent_color}
                sdaaName={previewCert.sdaa_name}
                sdaaDesignation={previewCert.sdaa_designation}
                sdaaApprovedAt={previewCert.sdaa_approved_at}
                dgName={previewCert.dg_name}
                dgDesignation={previewCert.dg_designation}
                dgApprovedAt={previewCert.dg_approved_at}
                isSigned={Boolean(previewCert.signed_at)}
              />
            ) : (
              <iframe
                title="Certificate PDF Check"
                src={api.getCertificatePreviewUrl(previewCert.id)}
                className="w-full h-[500px] rounded-xl border border-slate-200"
              />
            )}

            {canAct &&
            ['Awaiting Lower Kabete Verification', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(
              previewCert.status
            ) ? (
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(previewCert);
                    setRejectComment('');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold"
                >
                  Return to Campus
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleForwardToSdaa([previewCert.id])}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#059678] text-white text-sm font-bold hover:bg-[#047C63]"
                >
                  <Send className="w-4 h-4" /> Verify & Forward to Senior Director Academic Affairs
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* Return to Campus Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Return Certificate to Originating Campus"
        subtitle={rejectTarget ? `${rejectTarget.serial_number} • ${rejectTarget.campus_name}` : ''}
      >
        <form onSubmit={handleReject} className="space-y-4">
          <textarea
            required
            rows={4}
            value={rejectComment}
            onChange={(e) => setRejectComment(e.target.value)}
            placeholder="Specify corrections needed before re-submission to Lower Kabete HQ..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-5 py-2 rounded-lg bg-rose-700 text-white text-sm font-bold">
              Confirm Return
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
