import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Eye, FileText, Lock, Send, Sparkles, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import { CertificateVisualPreview } from '../components/CertificateVisualPreview';
import type { CertificateRecord, CertificateTemplate, EligibilityItem } from '../types';

export function CertificateGenerationPage() {
  const [mode, setMode] = useState<'automatic' | 'manual'>('automatic');
  const [eligibility, setEligibility] = useState<EligibilityItem[]>([]);
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [drafts, setDrafts] = useState<CertificateRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [submitDirectly, setSubmitDirectly] = useState(false);

  // Manual generation state
  const [manualEnrolmentId, setManualEnrolmentId] = useState('');
  const [manualForm, setManualForm] = useState({
    recipient_name: '',
    programme_title: '',
    training_duration: '',
    completion_date: '',
    certificate_type: 'Certificate of Completion',
    is_replacement: false,
    replacement_reason: '',
  });

  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [elig, tpls, certs] = await Promise.all([
        api.getEligibilityList(),
        api.getTemplates(),
        api.getCertificates({ status: 'Certificate Draft' }),
      ]);
      setEligibility(elig);
      setTemplates(tpls);
      setDrafts(certs);
      if (tpls.length > 0 && !selectedTemplateId) {
        const def = tpls.find((t) => Boolean(t.is_default)) || tpls[0];
        setSelectedTemplateId(def.id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedTemplateId]);

  useEffect(() => {
    load();
  }, [load]);

  const eligibleOnly = eligibility.filter((e) => e.is_eligible);
  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);

  function toggleSelection(id: string) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function handleAutoGenerate() {
    if (selectedIds.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await api.generateCertificates({
        enrolment_ids: selectedIds,
        template_id: selectedTemplateId,
        generation_mode: 'automatic',
        submit_to_director: submitDirectly,
      });
      const okCount = resp.results.filter((r) => r.ok).length;
      const errMsgs = resp.results.filter((r) => !r.ok).map((r) => r.error).join('; ');
      setFeedback({
        type: okCount > 0 ? 'success' : 'error',
        text:
          okCount > 0
            ? `Generated ${okCount} certificate(s) ${submitDirectly ? 'and submitted to Director for approval' : 'as Drafts'}.${errMsgs ? ` Errors: ${errMsgs}` : ''}`
            : `Generation blocked: ${errMsgs}`,
      });
      setSelectedIds([]);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Generation failed.' });
    } finally {
      setBusy(false);
    }
  }

  function handleSelectManualParticipant(enrolId: string) {
    setManualEnrolmentId(enrolId);
    const item = eligibility.find((e) => e.enrolment_id === enrolId);
    if (item) {
      setManualForm({
        recipient_name: item.full_name,
        programme_title: item.programme_title,
        training_duration: `${item.training_start_date} to ${item.training_completion_date} (${item.duration_label})`,
        completion_date: item.training_completion_date,
        certificate_type: item.certificate_type,
        is_replacement: Boolean(item.existing_certificate),
        replacement_reason: '',
      });
    }
  }

  async function handleManualGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!manualEnrolmentId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const resp = await api.generateCertificates({
        enrolment_id: manualEnrolmentId,
        template_id: selectedTemplateId,
        generation_mode: 'manual',
        submit_to_director: submitDirectly,
        ...manualForm,
      });
      const first = resp.results[0];
      if (!first?.ok) throw new Error(first?.error || 'Generation blocked.');
      setFeedback({
        type: 'success',
        text: `Certificate ${first.serial_number} created (${first.status}).`,
      });
      setManualEnrolmentId('');
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Manual generation failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDraft(cert: CertificateRecord) {
    setBusy(true);
    setFeedback(null);
    try {
      await api.submitCertificateToDirector(cert.id);
      setFeedback({
        type: 'success',
        text: `Certificate ${cert.serial_number} submitted to Director for approval and digital signing.`,
      });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Submission failed.' });
    } finally {
      setBusy(false);
    }
  }

  const manualItem = eligibility.find((e) => e.enrolment_id === manualEnrolmentId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="ICT Certificate Eligibility & Generation"
        badge="Steps 4 & 5 • ICT Portal"
        subtitle="Automatically enforces Academic + Financial clearances before generating unique serial-numbered certificates with QR verification codes."
        actions={
          <Link
            to="/certificates/templates"
            className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Manage Templates
          </Link>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* Mode Switch + Template Selector */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="inline-flex rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => setMode('automatic')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
              mode === 'automatic' ? 'bg-[#0E5528] text-white' : 'text-slate-600'
            }`}
          >
            Automatic & Bulk Generation
          </button>
          <button
            type="button"
            onClick={() => setMode('manual')}
            className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${
              mode === 'manual' ? 'bg-[#0E5528] text-white' : 'text-slate-600'
            }`}
          >
            Manual Individual Generation
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedTemplateId}
            onChange={(e) => setSelectedTemplateId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {t.name} {t.is_default ? '(Default)' : ''}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={submitDirectly}
              onChange={(e) => setSubmitDirectly(e.target.checked)}
              className="w-4 h-4 accent-[#0E5528]"
            />
            Submit immediately to Director
          </label>
        </div>
      </div>

      {mode === 'automatic' ? (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0E5528]">
                Certificate Eligibility Verification Matrix ({eligibleOnly.length} Eligible Now)
              </h2>
              <p className="text-xs text-slate-500">
                Generation is automatically blocked if Academic Clearance or Financial Clearance is pending or rejected.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {eligibleOnly.length > 0 ? (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedIds(selectedIds.length === eligibleOnly.length ? [] : eligibleOnly.map((e) => e.enrolment_id))
                  }
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {selectedIds.length === eligibleOnly.length ? 'Clear Selection' : `Select All Eligible (${eligibleOnly.length})`}
                </button>
              ) : null}
              <button
                type="button"
                disabled={busy || selectedIds.length === 0}
                onClick={handleAutoGenerate}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36] disabled:opacity-50"
              >
                <Sparkles className="w-4 h-4" /> Generate Selected ({selectedIds.length})
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500">Evaluating eligibility rules...</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-3 text-left w-10">Pick</th>
                    <th className="px-4 py-3 text-left">Participant</th>
                    <th className="px-4 py-3 text-left">Programme</th>
                    <th className="px-4 py-3 text-left">5-Point Eligibility Checks</th>
                    <th className="px-4 py-3 text-left">Eligibility Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {eligibility.map((e) => (
                    <tr key={e.enrolment_id} className={e.is_eligible ? 'bg-emerald-50/20 hover:bg-emerald-50/40' : 'opacity-80'}>
                      <td className="px-4 py-3.5">
                        {e.is_eligible ? (
                          <input
                            type="checkbox"
                            checked={selectedIds.includes(e.enrolment_id)}
                            onChange={() => toggleSelection(e.enrolment_id)}
                            className="w-4 h-4 accent-[#0E5528]"
                          />
                        ) : (
                          <span title="Generation blocked by eligibility rules" className="inline-flex">
                            <Lock className="w-4 h-4 text-slate-400" />
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-slate-900">{e.full_name}</p>
                        <p className="text-xs font-mono text-[#0E5528]">{e.registration_number}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{e.programme_title}</p>
                        <p className="text-xs text-slate-500">{e.department}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <Pill ok={e.checks.registration_exists} label="Registered" />
                          <Pill ok={e.checks.academic_approved} label={`Acad: ${e.academic_status}`} />
                          <Pill ok={e.checks.financial_approved} label={`Fin: ${e.financial_status}`} />
                          <Pill ok={e.checks.info_complete} label="Info Complete" />
                          <Pill ok={e.checks.no_duplicate_certificate} label={e.existing_certificate ? 'Already Issued' : 'No Duplicate'} />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {e.is_eligible ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Eligible
                          </span>
                        ) : (
                          <div>
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800">
                              <XCircle className="w-3.5 h-3.5" /> Blocked
                            </span>
                            <p className="text-[11px] text-rose-700 mt-1">{e.blocking_reasons[0]}</p>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* Manual Individual Generation + Live Preview */
        <div className="grid lg:grid-cols-12 gap-6">
          <form onSubmit={handleManualGenerate} className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
            <h2 className="text-base font-bold text-[#0E5528]">Manual Individual Certificate Generation</h2>
            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Select Cleared Participant *
              </label>
              <select
                required
                value={manualEnrolmentId}
                onChange={(e) => handleSelectManualParticipant(e.target.value)}
                className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm bg-white"
              >
                <option value="">-- Choose Participant --</option>
                {eligibility
                  .filter((e) => e.checks.academic_approved && e.checks.financial_approved)
                  .map((e) => (
                    <option key={e.enrolment_id} value={e.enrolment_id}>
                      {e.full_name} ({e.registration_number}) — {e.programme_code} {e.existing_certificate ? '[Reissue/Replace]' : '[Eligible]'}
                    </option>
                  ))}
              </select>
            </div>

            {manualItem ? (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Recipient Full Name</label>
                  <input
                    type="text"
                    required
                    value={manualForm.recipient_name}
                    onChange={(e) => setManualForm({ ...manualForm, recipient_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Programme Title</label>
                  <input
                    type="text"
                    required
                    value={manualForm.programme_title}
                    onChange={(e) => setManualForm({ ...manualForm, programme_title: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Certificate Type</label>
                    <input
                      type="text"
                      required
                      value={manualForm.certificate_type}
                      onChange={(e) => setManualForm({ ...manualForm, certificate_type: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Completion Date</label>
                    <input
                      type="date"
                      required
                      value={manualForm.completion_date}
                      onChange={(e) => setManualForm({ ...manualForm, completion_date: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Training Duration Label</label>
                  <input
                    type="text"
                    required
                    value={manualForm.training_duration}
                    onChange={(e) => setManualForm({ ...manualForm, training_duration: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>

                {manualItem.existing_certificate ? (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 space-y-2 text-xs">
                    <p className="font-bold text-amber-900">
                      Existing certificate found ({manualItem.existing_certificate.serial_number}). Authorized replacement reason required:
                    </p>
                    <input
                      type="text"
                      required
                      value={manualForm.replacement_reason}
                      onChange={(e) => setManualForm({ ...manualForm, is_replacement: true, replacement_reason: e.target.value })}
                      placeholder="e.g. Authorized name correction / lost original replacement"
                      className="w-full px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs"
                    />
                  </div>
                ) : null}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36] disabled:opacity-50"
                >
                  {busy ? 'Generating...' : submitDirectly ? 'Generate & Submit to Director' : 'Generate Certificate Draft'}
                </button>
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Only participants who have BOTH Academic Clearance and Financial Clearance approved appear in this list.
              </p>
            )}
          </form>

          <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5">
            <h3 className="text-sm font-bold text-[#0E5528] mb-3">Live Official Layout Preview (Draft — Unsigned)</h3>
            <CertificateVisualPreview
              recipientName={manualForm.recipient_name || 'PARTICIPANT FULL NAME'}
              programmeTitle={manualForm.programme_title || 'Strategic Leadership Development Programme'}
              trainingDuration={manualForm.training_duration || '6 Weeks (180 Contact Hours)'}
              completionDate={manualForm.completion_date || '2026-10-30'}
              serialNumber="KSG-EMB-PREVIEW-DRAFT"
              certificateType={manualForm.certificate_type}
              headerTitle={selectedTemplate?.header_title}
              subtitle={selectedTemplate?.subtitle}
              primaryColor={selectedTemplate?.primary_color}
              accentColor={selectedTemplate?.accent_color}
              showQrCode={Boolean(selectedTemplate?.show_qr_code ?? true)}
              isSigned={false}
            />
          </div>
        </div>
      )}

      {/* Draft Certificates Queue Ready to Preview & Submit to Director */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
              <FileText className="w-4 h-4" /> Generated Draft Certificates ({drafts.length})
            </h2>
            <p className="text-xs text-slate-500">Preview PDF and submit to the Director's approval dashboard. ICT cannot sign certificates.</p>
          </div>
        </div>
        {drafts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No draft certificates pending submission.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {drafts.map((c) => (
              <div key={c.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-bold text-slate-900">{c.recipient_name}</p>
                  <p className="text-xs text-slate-500">
                    <span className="font-mono text-[#0E5528] font-semibold">{c.serial_number}</span> • {c.programme_title}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={c.status} />
                  <button
                    type="button"
                    onClick={() => setPreviewCert(c)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="w-3.5 h-3.5" /> PDF Preview
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSubmitDraft(c)}
                    className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-semibold hover:bg-[#156E36]"
                  >
                    <Send className="w-3.5 h-3.5" /> Submit to Director
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Draft PDF Preview Modal */}
      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="Certificate PDF Preview (Draft — Unsigned)"
        subtitle={previewCert ? `${previewCert.serial_number} • ${previewCert.recipient_name}` : ''}
      >
        {previewCert ? (
          <div className="space-y-4">
            <iframe
              title="Draft Certificate PDF Preview"
              src={api.getCertificatePreviewUrl(previewCert.id)}
              className="w-full h-[520px] rounded-xl border border-slate-200 bg-slate-100"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPreviewCert(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleSubmitDraft(previewCert);
                  setPreviewCert(null);
                }}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-semibold"
              >
                <Send className="w-4 h-4" /> Submit to Director for Approval
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function Pill({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border font-medium ${
        ok ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
      }`}
    >
      {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />} {label}
    </span>
  );
}
