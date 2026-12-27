import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Download, Eye, Search, Send, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatDateTime } from '../lib/constants';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { CertificateRecord } from '../types';

export function CertificateHistoryPage() {
  const { hasRole } = useAuth();
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getCertificates({ search: search || undefined, status: statusFilter || undefined });
      setCerts(list);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSubmitToDirector(c: CertificateRecord) {
    try {
      await api.submitCertificateToDirector(c.id);
      setFeedback({ type: 'success', text: `Certificate ${c.serial_number} submitted to Director for approval.` });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Submission failed.' });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Certificate Tracking & History"
        badge="Complete Multi-Campus & HQ Lifecycle Ledger"
        subtitle="Track Draft, Campus Director Approval, Lower Kabete HQ Verification (LK Head → SDAA → Director General), Rejected, Dual-Signed, and Delivered certificates."
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by serial number, participant name, registration number, or programme..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Certificate Statuses</option>
          <option value="Certificate Draft">Certificate Draft</option>
          <option value="Awaiting Director Approval">Awaiting Director Approval</option>
          <option value="Director Rejected">Director Rejected</option>
          <option value="Awaiting Lower Kabete Verification">Awaiting Lower Kabete Verification</option>
          <option value="Lower Kabete Rejected">Lower Kabete Rejected</option>
          <option value="Awaiting Senior Director Academic Affairs">Awaiting Senior Director Academic Affairs</option>
          <option value="Senior Director Academic Rejected">Senior Director Academic Rejected</option>
          <option value="Awaiting Director General Approval">Awaiting Director General Approval</option>
          <option value="Director General Rejected">Director General Rejected</option>
          <option value="Approved and Digitally Signed">Approved and Digitally Signed</option>
          <option value="Certificate Available for Download">Certificate Available for Download</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading certificate history...</div>
        ) : certs.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No certificates match your filters.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Serial & Mode</th>
                  <th className="px-4 py-3 text-left">Participant</th>
                  <th className="px-4 py-3 text-left">Programme</th>
                  <th className="px-4 py-3 text-left">Status & Remarks</th>
                  <th className="px-4 py-3 text-left">Signing & Downloads</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {certs.map((c) => {
                  const isSigned = ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status) && Boolean(c.signed_at);
                  return (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3.5">
                        <p className="font-mono text-xs font-bold text-[#0E5528]">{c.serial_number}</p>
                        <p className="text-[11px] text-slate-500 capitalize">
                          {c.generation_mode} {c.is_replacement ? '• Replacement' : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-slate-900">{c.recipient_name}</p>
                        <p className="text-xs font-mono text-slate-500">{c.registration_number}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-medium text-slate-800">{c.programme_title}</p>
                        <p className="text-xs text-slate-500">{c.campus_name} • {formatDate(c.completion_date)}</p>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={c.status} />
                        {c.rejection_comments ? (
                          <p className="text-[11px] text-rose-700 mt-1 max-w-52">Director: {c.rejection_comments}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {isSigned ? (
                          <>
                            <p className="text-emerald-700 font-semibold flex items-center gap-1">
                              <ShieldCheck className="w-3.5 h-3.5" /> Signed {formatDateTime(c.signed_at)}
                            </p>
                            <p className="text-[11px] text-slate-500">Downloads: {c.download_count}</p>
                          </>
                        ) : (
                          <span className="text-slate-400">Not signed yet</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setPreviewCert(c)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="w-3.5 h-3.5" /> PDF
                        </button>
                        {hasRole('ict', 'admin') && ['Certificate Draft', 'Director Rejected', 'Lower Kabete Rejected', 'Senior Director Academic Rejected', 'Director General Rejected'].includes(c.status) ? (
                          <button
                            type="button"
                            onClick={() => handleSubmitToDirector(c)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-semibold"
                          >
                            <Send className="w-3.5 h-3.5" /> Submit
                          </button>
                        ) : null}
                        {isSigned ? (
                          <>
                            <a
                              href={api.getCertificateDownloadUrl(c.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </a>
                            <Link
                              to={`/verify/${c.serial_number}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-200 text-emerald-800 text-xs font-semibold hover:bg-emerald-50"
                            >
                              Verify
                            </Link>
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

      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="Certificate PDF Inspection"
        subtitle={previewCert ? `${previewCert.serial_number} • ${previewCert.recipient_name}` : ''}
      >
        {previewCert ? (
          <div className="space-y-4">
            <iframe
              title="Certificate PDF"
              src={api.getCertificatePreviewUrl(previewCert.id)}
              className="w-full h-[520px] rounded-xl border border-slate-200"
            />
            {previewCert.pdf_sha256_hash ? (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono space-y-1 text-slate-600 break-all">
                <p><strong>Signing Algorithm:</strong> {previewCert.signing_algorithm}</p>
                <p><strong>PDF SHA-256 Digest:</strong> {previewCert.pdf_sha256_hash}</p>
                <p><strong>X.509 Fingerprint:</strong> {previewCert.signing_cert_fingerprint}</p>
              </div>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
