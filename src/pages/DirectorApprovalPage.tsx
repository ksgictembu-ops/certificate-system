import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileCheck2,
  KeyRound,
  Lock,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import { CertificateVisualPreview } from '../components/CertificateVisualPreview';
import type { CertificateRecord, DirectorApprovalLog, DirectorSignatureInfo } from '../types';

export function DirectorApprovalPage() {
  const [tab, setTab] = useState<'pending' | 'all' | 'signature' | 'history'>('pending');
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [approvals, setApprovals] = useState<DirectorApprovalLog[]>([]);
  const [sigInfo, setSigInfo] = useState<DirectorSignatureInfo | null>(null);
  const [x509, setX509] = useState<{
    subject: string;
    fingerprint: string;
    algorithm: string;
    valid_to: string;
    is_demo_certificate: boolean;
  } | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [previewMode, setPreviewMode] = useState<'visual' | 'pdf'>('visual');
  const [rejectTarget, setRejectTarget] = useState<CertificateRecord | null>(null);
  const [rejectComment, setRejectComment] = useState('');

  // Signature Upload form
  const [sigName, setSigName] = useState('');
  const [sigDesig, setSigDesig] = useState('');
  const [sigDataUrl, setSigDataUrl] = useState('');
  const [sigCacheBust, setSigCacheBust] = useState(0);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, a, s] = await Promise.all([
        api.getCertificates(),
        api.getDirectorApprovals(),
        api.getDirectorSignature(),
      ]);
      setCerts(c);
      setApprovals(a);
      setSigInfo(s.signature);
      setX509(s.x509_identity);
      if (s.signature) {
        setSigName(s.signature.signatory_name);
        setSigDesig(s.signature.signatory_designation);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const pendingCerts = certs.filter((c) => c.status === 'Awaiting Director Approval');

  function togglePick(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleApproveAndSign(ids: string[]) {
    if (ids.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await api.directorDecideCertificates({
        certificate_ids: ids,
        action: 'approve',
        comments: 'Approved at campus level and forwarded to Lower Kabete HQ for national verification and dual signing.',
      });
      const ok = resp.results.filter((r) => r.ok).length;
      const fails = resp.results.filter((r) => !r.ok).map((r) => r.error).join('; ');
      setFeedback({
        type: ok > 0 ? 'success' : 'error',
        text:
          ok > 0
            ? `Approved ${ok} certificate(s) and forwarded to Lower Kabete HQ (Head of Certificate Production) for national verification and dual signing.${fails ? ` Skipped: ${fails}` : ''}`
            : `Approval failed: ${fails}`,
      });
      setSelectedIds([]);
      setPreviewCert(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Digital signing failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRejectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget || !rejectComment.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.directorDecideCertificates({
        certificate_ids: [rejectTarget.id],
        action: 'reject',
        comments: rejectComment,
      });
      setFeedback({
        type: 'success',
        text: `Certificate ${rejectTarget.serial_number} rejected and ICT notified with your comments.`,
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
      await api.uploadDirectorSignature({
        signatory_name: sigName,
        signatory_designation: sigDesig,
        image_data_url: sigDataUrl,
      });
      setFeedback({
        type: 'success',
        text: 'Authorized Director signature securely stored in private vault and bound to institutional X.509 signing workflow.',
      });
      setSigDataUrl('');
      setSigCacheBust((n) => n + 1);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Signature upload failed.' });
    } finally {
      setBusy(false);
    }
  }

  const sigPreviewSrc = sigInfo ? `${api.getDirectorSignaturePreviewUrl()}&v=${sigCacheBust}` : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus Director Certificate Approvals"
        badge="Step 6 • Campus Approving Authority"
        subtitle="Preview ICT-submitted certificates from your campus, approve individually or in bulk to forward to Lower Kabete HQ for dual digital signing (SDAA + Director General), or reject with comments."
        actions={
          selectedIds.length > 0 ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleApproveAndSign(selectedIds)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800 shadow-sm"
            >
              <FileCheck2 className="w-4 h-4" /> Approve & Forward to Lower Kabete ({selectedIds.length})
            </button>
          ) : null
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'pending', label: `Pending Approval (${pendingCerts.length})` },
          { id: 'all', label: `All Certificates (${certs.length})` },
          { id: 'signature', label: 'Authorized Digital Signature Vault' },
          { id: 'history', label: `Approval History (${approvals.length})` },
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

      {/* PENDING APPROVAL QUEUE */}
      {tab === 'pending' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0E5528]">Submitted Certificates Awaiting Campus Director Approval</h2>
              <p className="text-xs text-slate-500">
                Approving forwards the verified campus certificate to Lower Kabete HQ (Head of Certificate Production → Senior Director, Academic Affairs → Director General) for final dual digital signing and participant delivery.
              </p>
            </div>
            {pendingCerts.length > 0 ? (
              <button
                type="button"
                onClick={() =>
                  setSelectedIds(selectedIds.length === pendingCerts.length ? [] : pendingCerts.map((c) => c.id))
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                {selectedIds.length === pendingCerts.length ? 'Unselect All' : `Select All (${pendingCerts.length})`}
              </button>
            ) : null}
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Loading submitted certificates...</div>
          ) : pendingCerts.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              No certificates are currently awaiting Director approval.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-left w-10">Pick</th>
                    <th className="px-4 py-3 text-left">Participant Details</th>
                    <th className="px-4 py-3 text-left">Programme & Training</th>
                    <th className="px-4 py-3 text-left">Serial & Campus</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pendingCerts.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(c.id)}
                          onChange={() => togglePick(c.id)}
                          className="w-4 h-4 accent-[#0E5528]"
                        />
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900">{c.recipient_name}</p>
                        <p className="text-xs font-mono text-[#0E5528]">{c.registration_number}</p>
                        <p className="text-xs text-slate-500">{c.organization || c.participant_email}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-800">{c.programme_title}</p>
                        <p className="text-xs text-slate-500">{c.department} • {c.certificate_type}</p>
                        <p className="text-[11px] text-slate-400">{c.training_duration}</p>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <p className="font-mono font-bold text-[#0E5528]">{c.serial_number}</p>
                        <p className="text-slate-500">{c.campus_name}</p>
                        <p className="text-slate-400">Submitted: {formatDate(c.submitted_to_director_at)}</p>
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewCert(c);
                            setPreviewMode('visual');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> Preview
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleApproveAndSign([c.id])}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Forward
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setRejectTarget(c);
                            setRejectComment('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100"
                        >
                          <XCircle className="w-3.5 h-3.5" /> Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : null}

      {/* ALL CERTIFICATES OVERVIEW */}
      {tab === 'all' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left">Serial Number</th>
                <th className="px-4 py-3 text-left">Participant</th>
                <th className="px-4 py-3 text-left">Programme</th>
                <th className="px-4 py-3 text-left">Status</th>
                <th className="px-4 py-3 text-left">Signed At</th>
                <th className="px-4 py-3 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {certs.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-[#0E5528]">{c.serial_number}</td>
                  <td className="px-4 py-3 font-medium">{c.recipient_name}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{c.programme_title}</td>
                  <td className="px-4 py-3"><StatusBadge status={c.status} /></td>
                  <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(c.signed_at)}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewCert(c);
                        setPreviewMode('pdf');
                      }}
                      className="text-xs font-bold text-[#0E5528] hover:underline"
                    >
                      Inspect PDF
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* PRIVATE DIGITAL SIGNATURE VAULT */}
      {tab === 'signature' ? (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0E5528]">
              <Lock className="w-5 h-5" />
              <h2 className="text-base font-bold">Active Private Director Signature</h2>
            </div>
            <p className="text-xs text-slate-600">
              Your handwritten signature image is stored in a restricted private vault (never publicly accessible) and is
              combined with an X.509 PKCS#7 cryptographic digital signature exclusively when you authorize approval.
            </p>

            {sigInfo && sigPreviewSrc ? (
              <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="h-24 bg-white rounded-lg border border-slate-200 flex items-center justify-center p-3">
                  <img src={sigPreviewSrc} alt="Director private signature" className="max-h-20 object-contain" />
                </div>
                <div className="text-xs space-y-1 text-slate-700">
                  <p><strong>Signatory Name:</strong> {sigInfo.signatory_name}</p>
                  <p><strong>Official Designation:</strong> {sigInfo.signatory_designation}</p>
                  <p className="font-mono text-[11px] break-all">
                    <strong>Signature File SHA-256:</strong> {sigInfo.sha256_checksum}
                  </p>
                  <p className="text-slate-500">Uploaded: {formatDateTime(sigInfo.uploaded_at)}</p>
                </div>
              </div>
            ) : (
              <div className="p-6 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                No Director signature uploaded yet. Upload a transparent PNG signature on the right.
              </div>
            )}

            {x509 ? (
              <div className="p-4 rounded-xl bg-[#0E5528] text-white text-xs space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#F5D03B] font-bold">
                  <ShieldCheck className="w-4 h-4" /> Cryptographic X.509 Signing Certificate
                </div>
                <p><strong>Subject:</strong> {x509.subject}</p>
                <p><strong>Algorithm:</strong> {x509.algorithm}</p>
                <p className="font-mono text-[11px] break-all"><strong>SHA-256 Fingerprint:</strong> {x509.fingerprint}</p>
                <p className="text-slate-300">
                  Mode: {x509.is_demo_certificate ? 'Embu Pilot Demo X.509 Keypair (replace with Institutional CA cert for production)' : 'Production Institutional CA Certificate'}
                </p>
              </div>
            ) : null}
          </div>

          <form onSubmit={handleSaveSignature} className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
              <KeyRound className="w-5 h-5" /> Upload / Replace Authorized Signature
            </h2>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Director Official Full Name *</label>
              <input
                type="text"
                required
                value={sigName}
                onChange={(e) => setSigName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Designation *</label>
              <input
                type="text"
                required
                value={sigDesig}
                onChange={(e) => setSigDesig(e.target.value)}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Signature Image (Transparent PNG / JPEG, max 2MB) *</label>
              <label className="flex flex-col items-center justify-center p-6 border-2 border-dashed border-slate-300 rounded-xl bg-slate-50 cursor-pointer hover:bg-slate-100">
                <Upload className="w-6 h-6 text-[#0E5528] mb-1.5" />
                <span className="text-xs font-bold text-[#0E5528]">Select Signature Image File</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleSignatureFileSelect} className="hidden" />
              </label>
              {sigDataUrl ? (
                <div className="mt-3 p-3 rounded-lg border border-emerald-200 bg-emerald-50/40 text-center">
                  <img src={sigDataUrl} alt="New signature preview" className="max-h-16 mx-auto object-contain" />
                </div>
              ) : null}
            </div>
            <button
              type="submit"
              disabled={busy || !sigDataUrl}
              className="w-full py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36] disabled:opacity-50"
            >
              {busy ? 'Encrypting & Storing...' : 'Authorize & Store Signature Securely'}
            </button>
          </form>
        </div>
      ) : null}

      {/* APPROVAL HISTORY */}
      {tab === 'history' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-x-auto shadow-xs">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
              <tr>
                <th className="px-4 py-3 text-left">Date & Time</th>
                <th className="px-4 py-3 text-left">Certificate Serial</th>
                <th className="px-4 py-3 text-left">Participant & Programme</th>
                <th className="px-4 py-3 text-left">Decision</th>
                <th className="px-4 py-3 text-left">Comments / SHA-256 Digest</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {approvals.map((a) => (
                <tr key={a.id}>
                  <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap">{formatDateTime(a.acted_at)}</td>
                  <td className="px-4 py-3 font-mono text-xs font-bold text-[#0E5528]">{a.serial_number}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900">{a.recipient_name}</p>
                    <p className="text-xs text-slate-500">{a.programme_title}</p>
                  </td>
                  <td className="px-4 py-3"><StatusBadge status={a.action === 'approved' ? 'Approved' : 'Rejected'} /></td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <p>{a.comments || '—'}</p>
                    {a.pdf_sha256_hash ? (
                      <p className="font-mono text-[10px] text-slate-400 mt-0.5">SHA-256: {a.pdf_sha256_hash.slice(0, 28)}...</p>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {/* CERTIFICATE PREVIEW + SIGNATURE PLACEMENT MODAL */}
      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="Certificate Preview & Signature Placement Verification"
        subtitle={previewCert ? `${previewCert.serial_number} • ${previewCert.recipient_name} (${previewCert.registration_number})` : ''}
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
                  Actual Rendered PDF Preview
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
                directorName={sigInfo?.signatory_name || previewCert.director_name || 'Director, KSG Embu Campus'}
                directorDesignation={sigInfo?.signatory_designation || previewCert.director_designation || 'Director, Embu Campus'}
                approvedAt={previewCert.approved_at || new Date().toISOString()}
                isSigned={Boolean(previewCert.signed_at)}
                signaturePreviewUrl={sigPreviewSrc}
              />
            ) : (
              <iframe
                title="Director Certificate PDF Preview"
                src={api.getCertificatePreviewUrl(previewCert.id, true)}
                className="w-full h-[500px] rounded-xl border border-slate-200 bg-slate-100"
              />
            )}

            {previewCert.status === 'Awaiting Director Approval' ? (
              <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setRejectTarget(previewCert);
                    setRejectComment('');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800"
                >
                  <XCircle className="w-4 h-4" /> Reject with Comment
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleApproveAndSign([previewCert.id])}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white text-sm font-bold hover:bg-emerald-800"
                >
                  <FileCheck2 className="w-4 h-4" /> {busy ? 'Forwarding...' : 'Approve & Forward to Lower Kabete HQ'}
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* REJECTION COMMENTS MODAL */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Certificate Submission"
        subtitle={rejectTarget ? `${rejectTarget.serial_number} • ${rejectTarget.recipient_name}` : ''}
      >
        <form onSubmit={handleRejectSubmit} className="space-y-4">
          <p className="text-xs text-slate-600">
            Provide clear comments explaining why this certificate is rejected. ICT will be notified immediately and the
            certificate will remain locked from participant download.
          </p>
          <textarea
            required
            rows={4}
            value={rejectComment}
            onChange={(e) => setRejectComment(e.target.value)}
            placeholder="e.g. Incorrect programme completion date or participant name mismatch..."
            className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRejectTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-5 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold">
              Confirm Rejection
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
