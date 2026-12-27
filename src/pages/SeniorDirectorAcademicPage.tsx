import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  FileCheck2,
  GraduationCap,
  KeyRound,
  Lock,
  Send,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatDateTime } from '../lib/constants';
import { AlertBanner, KpiCard, Modal, PageHeader, StatusBadge } from '../components/ui';
import { CertificateVisualPreview } from '../components/CertificateVisualPreview';
import type { CertificateRecord, DirectorApprovalLog, DirectorSignatureInfo, LowerKabeteOverview } from '../types';

export function SeniorDirectorAcademicPage() {
  const { hasRole } = useAuth();
  const canAct = hasRole('senior_director_academic');

  const [tab, setTab] = useState<'pending' | 'signed' | 'signature' | 'history'>('pending');
  const [overview, setOverview] = useState<LowerKabeteOverview | null>(null);
  const [approvals, setApprovals] = useState<DirectorApprovalLog[]>([]);
  const [sigInfo, setSigInfo] = useState<DirectorSignatureInfo | null>(null);
  const [x509, setX509] = useState<{ subject: string; fingerprint: string; algorithm: string; is_demo_certificate: boolean } | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [previewMode, setPreviewMode] = useState<'visual' | 'pdf'>('visual');
  const [rejectTarget, setRejectTarget] = useState<CertificateRecord | null>(null);
  const [rejectComment, setRejectComment] = useState('');

  // Signature upload form
  const [sigName, setSigName] = useState('');
  const [sigDesig, setSigDesig] = useState('Senior Director, Academic Affairs');
  const [sigDataUrl, setSigDataUrl] = useState('');
  const [sigBust, setSigBust] = useState(0);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, app, sig] = await Promise.all([
        api.getLowerKabeteOverview(),
        api.getDirectorApprovals(undefined, 'senior_director_academic'),
        api.getLowerKabeteSignature().catch(() => ({ signature: null, x509_identity: null })),
      ]);
      setOverview(ov);
      setApprovals(app);
      setSigInfo(sig.signature);
      setX509(sig.x509_identity);
      if (sig.signature) {
        setSigName(sig.signature.signatory_name);
        setSigDesig(sig.signature.signatory_designation);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const allCerts = overview?.certificates || [];
  const pendingCerts = allCerts.filter((c) => c.status === 'Awaiting Senior Director Academic Affairs');
  const signedBySdaa = allCerts.filter((c) => Boolean(c.sdaa_approved_at));

  function togglePick(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleApproveAndSignSdaa(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await api.sdaaDecide({
        certificate_ids: ids,
        action: 'approve',
        comments: 'Academic standards approved & SDAA digital signature applied. Forwarded to Director General.',
      });
      const ok = resp.results.filter((r) => r.ok).length;
      const fails = resp.results.filter((r) => !r.ok).map((r) => r.error).join('; ');
      setFeedback({
        type: ok > 0 ? 'success' : 'error',
        text:
          ok > 0
            ? `Approved & applied Senior Director Academic Affairs signature to ${ok} certificate(s)! Forwarded to the Director General for final approval.${fails ? ` Skipped: ${fails}` : ''}`
            : `Approval failed: ${fails}`,
      });
      setSelectedIds([]);
      setPreviewCert(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Approval failed.' });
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
      await api.sdaaDecide({
        certificate_ids: [rejectTarget.id],
        action: 'reject',
        comments: rejectComment,
      });
      setFeedback({
        type: 'success',
        text: `Certificate ${rejectTarget.serial_number} rejected and returned to Lower Kabete Certificate Production Head.`,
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

  async function handleSignatureFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    setSigDataUrl(dataUrl);
  }

  async function handleSaveSignature(e: React.FormEvent) {
    e.preventDefault();
    if (!sigDataUrl || !sigName.trim() || !sigDesig.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.uploadLowerKabeteSignature({
        signatory_name: sigName,
        signatory_designation: sigDesig,
        image_data_url: sigDataUrl,
      });
      setFeedback({ type: 'success', text: 'Senior Director Academic Affairs signature securely stored in private vault.' });
      setSigDataUrl('');
      setSigBust((n) => n + 1);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Signature upload failed.' });
    } finally {
      setBusy(false);
    }
  }

  const sdaaSigPreviewUrl = canAct && sigInfo ? `${api.getLowerKabeteSignaturePreviewUrl('self')}&v=${sigBust}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lower Kabete — Senior Director, Academic Affairs"
        badge="Lower Kabete HQ • Stage 2 (Signature #1)"
        subtitle="Check certificates verified by the Lower Kabete Head of Certificate Production, approve academic compliance, automatically apply your authorized SDAA signature, and forward to the Director General."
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
                onClick={() => handleApproveAndSignSdaa(selectedIds)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4A1C6B] text-white text-xs font-bold hover:bg-[#3B1557] shadow-xs"
              >
                <FileCheck2 className="w-4 h-4" /> Approve, Add SDAA Signature & Send to DG ({selectedIds.length})
              </button>
            ) : null}
          </>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Awaiting SDAA Approval" value={pendingCerts.length} subtext="Forwarded by LK Certificate Head" icon={<Clock className="w-5 h-5" />} tone="amber" />
        <KpiCard label="Signed & Sent to DG" value={overview?.counts.awaiting_dg ?? 0} subtext="Awaiting Director General final sign-off" icon={<Send className="w-5 h-5" />} tone="sky" />
        <KpiCard label="Dual-Signed & Released" value={overview?.counts.dual_signed_released ?? 0} subtext="Delivered to Participant Portal" icon={<CheckCircle2 className="w-5 h-5" />} tone="navy" />
        <KpiCard label="SDAA Signature Vault" value={sigInfo ? 'Active' : 'Setup Needed'} subtext={sigInfo ? 'Private vault ready for embedding' : 'Upload signature PNG'} icon={<GraduationCap className="w-5 h-5" />} tone={sigInfo ? 'green' : 'rose'} />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'pending', label: `Pending SDAA Approval (${pendingCerts.length})` },
          { id: 'signed', label: `SDAA Signed Certificates (${signedBySdaa.length})` },
          { id: 'signature', label: 'SDAA Private Signature Vault' },
          { id: 'history', label: `SDAA Approval History (${approvals.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as typeof tab)}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
              tab === t.id ? 'bg-[#0E5528] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* PENDING SDAA QUEUE */}
      {tab === 'pending' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0B4320]">Certificates Awaiting Senior Director, Academic Affairs Approval</h2>
              <p className="text-xs text-slate-500">
                Approving automatically attaches your authorized SDAA signature and forwards the certificate to the Director General for final approval.
              </p>
            </div>
            {canAct && pendingCerts.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelectedIds(selectedIds.length === pendingCerts.length ? [] : pendingCerts.map((c) => c.id))}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {selectedIds.length === pendingCerts.length ? 'Unselect All' : `Select All (${pendingCerts.length})`}
              </button>
            ) : null}
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading SDAA approval queue...</div>
          ) : pendingCerts.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">No certificates currently awaiting Senior Director, Academic Affairs approval.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    {canAct ? <th className="px-4 py-3 text-left w-10">Pick</th> : null}
                    <th className="px-4 py-3 text-left">Origin Campus & LK Head Check</th>
                    <th className="px-4 py-3 text-left">Participant & Serial</th>
                    <th className="px-4 py-3 text-left">Programme</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingCerts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      {canAct ? (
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
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-[#0E5528] bg-[#E6F4EC] border border-[#CBE7D6] px-2.5 py-0.5 rounded-full">
                          <Building2 className="w-3.5 h-3.5" /> {c.campus_name}
                        </span>
                        <p className="text-xs text-slate-600 mt-1">Verified by: <strong>{c.lk_head_name || 'LK Cert Head'}</strong></p>
                        <p className="text-[11px] text-slate-400">{formatDateTime(c.lk_head_verified_at)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900">{c.recipient_name}</p>
                        <p className="text-xs font-mono text-[#0E5528] font-semibold">{c.serial_number}</p>
                        <p className="text-[11px] text-slate-500">{c.registration_number}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{c.programme_title}</p>
                        <p className="text-xs text-slate-500">{c.department} • Completed {formatDate(c.completion_date)}</p>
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
                          <Eye className="w-3.5 h-3.5" /> Preview
                        </button>
                        {canAct ? (
                          <>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleApproveAndSignSdaa([c.id])}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#4A1C6B] text-white text-xs font-bold hover:bg-[#3B1557]"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Sign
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
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* SIGNED BY SDAA */}
      {tab === 'signed' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left">Serial Number</th>
                <th className="px-4 py-3 text-left">Campus</th>
                <th className="px-4 py-3 text-left">Participant & Programme</th>
                <th className="px-4 py-3 text-left">SDAA Signed At</th>
                <th className="px-4 py-3 text-left">Current Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {signedBySdaa.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-[#0E5528]">{c.serial_number}</td>
                  <td className="px-4 py-3 text-xs font-semibold text-slate-700">{c.campus_name}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{c.recipient_name}</p>
                    <p className="text-xs text-slate-500">{c.programme_title}</p>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{formatDateTime(c.sdaa_approved_at)}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* SDAA PRIVATE SIGNATURE VAULT */}
      {tab === 'signature' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0B4320]">
              <Lock className="w-5 h-5" />
              <h2 className="text-base font-bold">Active Private SDAA Signature</h2>
            </div>
            {sigInfo && sdaaSigPreviewUrl ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="h-24 bg-white rounded-lg border border-slate-200 flex items-center justify-center p-3">
                  <img src={sdaaSigPreviewUrl} alt="SDAA Signature" className="max-h-20 object-contain" />
                </div>
                <div className="text-xs space-y-1 text-slate-700">
                  <p><strong>Signatory Name:</strong> {sigInfo.signatory_name}</p>
                  <p><strong>Designation:</strong> {sigInfo.signatory_designation}</p>
                  <p className="font-mono text-[11px] break-all"><strong>SHA-256:</strong> {sigInfo.sha256_checksum}</p>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {canAct ? 'Upload your transparent PNG signature on the right.' : 'Signature image preview is restricted exclusively to the authenticated Senior Director, Academic Affairs.'}
              </div>
            )}
            {x509 ? (
              <div className="p-4 rounded-xl bg-[#0A4320] text-white text-xs space-y-1">
                <p className="font-bold text-[#F5D03B] flex items-center gap-1.5"><ShieldCheck className="w-4 h-4" /> X.509 Signing Identity</p>
                <p>{x509.algorithm}</p>
                <p className="font-mono text-[11px] break-all">FP: {x509.fingerprint}</p>
              </div>
            ) : null}
          </div>

          {canAct ? (
            <form onSubmit={handleSaveSignature} className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0B4320] flex items-center gap-2">
                <KeyRound className="w-5 h-5" /> Upload / Replace SDAA Signature
              </h2>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Full Name *</label>
                <input type="text" required value={sigName} onChange={(e) => setSigName(e.target.value)} className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Designation *</label>
                <input type="text" required value={sigDesig} onChange={(e) => setSigDesig(e.target.value)} className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Signature Image (PNG / JPEG) *</label>
                <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 cursor-pointer hover:bg-slate-100">
                  <Upload className="w-6 h-6 text-[#0E5528] mb-1" />
                  <span className="text-xs font-bold text-[#0E5528]">Select Signature Image File</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleSignatureFileSelect} className="hidden" />
                </label>
                {sigDataUrl ? <img src={sigDataUrl} alt="New signature preview" className="max-h-16 mx-auto mt-3 object-contain" /> : null}
              </div>
              <button type="submit" disabled={busy || !sigDataUrl} className="w-full py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-bold disabled:opacity-50">
                {busy ? 'Storing...' : 'Store Authorized SDAA Signature'}
              </button>
            </form>
          ) : null}
        </div>
      ) : null}

      {/* APPROVAL HISTORY */}
      {tab === 'history' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left">Date</th>
                <th className="px-4 py-3 text-left">Serial & Campus</th>
                <th className="px-4 py-3 text-left">Participant</th>
                <th className="px-4 py-3 text-left">Decision</th>
                <th className="px-4 py-3 text-left">Remarks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {approvals.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{formatDateTime(a.acted_at)}</td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-mono font-bold text-[#0E5528]">{a.serial_number}</p>
                    <p className="text-slate-500">{a.campus_name}</p>
                  </td>
                  <td className="px-4 py-3 font-semibold">{a.recipient_name}</td>
                  <td className="px-4 py-3"><StatusBadge status={a.action === 'approved' ? 'Approved' : 'Rejected'} /></td>
                  <td className="px-4 py-3 text-xs text-slate-600">{a.comments || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* PREVIEW MODAL WITH SDAA SIGNATURE PLACEMENT */}
      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="SDAA Certificate Preview & Signature Placement"
        subtitle={previewCert ? `${previewCert.serial_number} • ${previewCert.campus_name}` : ''}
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
                  Interactive Placement Preview
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMode('pdf')}
                  className={`px-3 py-1 rounded-md text-xs font-bold ${previewMode === 'pdf' ? 'bg-white text-[#0E5528] shadow-xs' : 'text-slate-600'}`}
                >
                  Rendered PDF Preview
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
                sdaaName={sigInfo?.signatory_name || previewCert.sdaa_name}
                sdaaDesignation={sigInfo?.signatory_designation || previewCert.sdaa_designation}
                sdaaApprovedAt={previewCert.sdaa_approved_at || new Date().toISOString()}
                sdaaSignaturePreviewUrl={sdaaSigPreviewUrl}
                dgName={previewCert.dg_name}
                dgDesignation={previewCert.dg_designation}
                isSigned={false}
              />
            ) : (
              <iframe
                title="SDAA PDF Preview"
                src={api.getCertificatePreviewUrl(previewCert.id, true)}
                className="w-full h-[500px] rounded-xl border border-slate-200"
              />
            )}

            {canAct && previewCert.status === 'Awaiting Senior Director Academic Affairs' ? (
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(previewCert);
                    setRejectComment('');
                  }}
                  className="px-4 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApproveAndSignSdaa([previewCert.id])}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#4A1C6B] text-white text-sm font-bold hover:bg-[#3B1557]"
                >
                  <FileCheck2 className="w-4 h-4" /> Approve, Apply SDAA Signature & Forward to Director General
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* REJECT MODAL */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Certificate (Senior Director, Academic Affairs)"
        subtitle={rejectTarget ? `${rejectTarget.serial_number} • ${rejectTarget.recipient_name}` : ''}
      >
        <form onSubmit={handleReject} className="space-y-4">
          <textarea
            required
            rows={4}
            value={rejectComment}
            onChange={(e) => setRejectComment(e.target.value)}
            placeholder="State academic/compliance reason for rejecting..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" disabled={busy} className="px-5 py-2 rounded-lg bg-rose-700 text-white text-sm font-bold">Confirm Rejection</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
