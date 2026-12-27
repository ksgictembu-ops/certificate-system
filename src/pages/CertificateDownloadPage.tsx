import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Download, Eye, Lock, QrCode, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import { EmptyState, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { CertificateRecord } from '../types';

export function CertificateDownloadPage() {
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewCert, setPreviewCert] = useState<CertificateRecord | null>(null);

  useEffect(() => {
    api
      .getCertificates()
      .then(setCerts)
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Certificate Download Center"
        badge="Step 9 • Verified Delivery"
        subtitle="Download your officially approved and dual-signed KSG PDF certificates (bearing both Senior Director Academic Affairs & Director General signatures). Unapproved or in-progress certificates remain locked."
      />

      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white rounded-xl border border-slate-200">Loading certificates...</div>
      ) : certs.length === 0 ? (
        <EmptyState
          icon={<Award className="w-8 h-8" />}
          title="No Certificates Issued Yet"
          description="Once your academic and financial clearances are approved and the Campus Director digitally signs your certificate, it will appear here for instant download."
        />
      ) : (
        <div className="grid md:grid-cols-2 gap-5">
          {certs.map((c) => {
            const canDownload =
              ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status) && Boolean(c.signed_at);

            return (
              <div key={c.id} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="px-5 py-4 bg-[#0E5528] text-white flex items-start justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-mono text-[#F5D03B] font-bold">{c.serial_number}</p>
                      <h3 className="text-base font-bold mt-0.5">{c.programme_title}</h3>
                      <p className="text-xs text-slate-300 mt-0.5">{c.campus_name} • {c.certificate_type}</p>
                    </div>
                    <Award className="w-6 h-6 text-[#D4A534] shrink-0" />
                  </div>

                  <div className="p-5 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Recipient Name:</span>
                      <span className="font-bold text-slate-900">{c.recipient_name}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Completion Date:</span>
                      <span className="font-semibold text-slate-800">{formatDate(c.completion_date)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500">Official Status:</span>
                      <StatusBadge status={c.status} />
                    </div>
                    {canDownload ? (
                      <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 space-y-1">
                        <p className="font-bold text-emerald-900 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-700" /> Dual-Signed at Lower Kabete HQ
                        </p>
                        {c.sdaa_name ? (
                          <p className="text-emerald-800">
                            <strong>SDAA:</strong> {c.sdaa_name} ({c.sdaa_designation || 'Senior Director, Academic Affairs'})
                          </p>
                        ) : null}
                        <p className="text-emerald-800">
                          <strong>Director General:</strong> {c.dg_name || c.director_name} ({c.dg_designation || c.director_designation})
                        </p>
                        <p className="text-emerald-700">Finalized At: {formatDateTime(c.dg_approved_at || c.signed_at)}</p>
                        <p className="font-mono text-[10px] text-emerald-700 truncate">SHA-256: {c.pdf_sha256_hash}</p>
                      </div>
                    ) : (
                      <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 flex items-start gap-2">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>
                          Download restricted: Only certificates finalized and dual-signed by the Senior Director, Academic Affairs and the Director General at Lower Kabete HQ may be downloaded
                          (Current status: <strong>{c.status}</strong>).
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  {canDownload ? (
                    <>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewCert(c)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Eye className="w-3.5 h-3.5" /> View PDF
                        </button>
                        <Link
                          to={`/verify/${c.serial_number}`}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <QrCode className="w-3.5 h-3.5" /> Verify
                        </Link>
                      </div>
                      <a
                        href={api.getCertificateDownloadUrl(c.id)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                      >
                        <Download className="w-4 h-4" /> Download Signed PDF
                      </a>
                    </>
                  ) : (
                    <span className="text-xs text-slate-400 font-medium inline-flex items-center gap-1">
                      <Lock className="w-3.5 h-3.5" /> Locked until Lower Kabete HQ dual signing completes
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(previewCert)}
        onClose={() => setPreviewCert(null)}
        maxWidth="max-w-4xl"
        title="Official Signed Certificate PDF"
        subtitle={previewCert ? `${previewCert.serial_number} • ${previewCert.recipient_name}` : ''}
      >
        {previewCert ? (
          <div className="space-y-4">
            <iframe
              title="Signed Certificate PDF"
              src={api.getCertificatePreviewUrl(previewCert.id)}
              className="w-full h-[540px] rounded-xl border border-slate-200"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPreviewCert(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                Close
              </button>
              <a
                href={api.getCertificateDownloadUrl(previewCert.id)}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white text-sm font-bold"
              >
                <Download className="w-4 h-4" /> Download Official PDF
              </a>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
