import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Clock, FileCheck2, KeyRound, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { CertificateRecord, DirectorApprovalLog, DirectorSignatureInfo } from '../types';

export function DirectorDashboardPage() {
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [approvals, setApprovals] = useState<DirectorApprovalLog[]>([]);
  const [sigInfo, setSigInfo] = useState<DirectorSignatureInfo | null>(null);
  const [x509, setX509] = useState<{ subject: string; fingerprint: string; algorithm: string; is_demo_certificate: boolean } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.getCertificates(), api.getDirectorApprovals(), api.getDirectorSignature()])
      .then(([c, a, s]) => {
        setCerts(c);
        setApprovals(a);
        setSigInfo(s.signature);
        setX509(s.x509_identity);
      })
      .finally(() => setLoading(false));
  }, []);

  const awaiting = certs.filter((c) => c.status === 'Awaiting Director Approval');
  const inLowerKabete = certs.filter((c) =>
    [
      'Awaiting Lower Kabete Verification',
      'Awaiting Senior Director Academic Affairs',
      'Awaiting Director General Approval',
    ].includes(c.status)
  );
  const approved = certs.filter((c) => ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status));
  const rejected = certs.filter((c) => c.status === 'Director Rejected');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus Director Dashboard"
        badge="Campus Approving Authority"
        subtitle="Review ICT-submitted campus certificates and approve them to forward to Lower Kabete HQ for Senior Director Academic Affairs & Director General dual signing."
        actions={
          <Link
            to="/director/approvals"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
          >
            <FileCheck2 className="w-4 h-4" /> Review Pending ({awaiting.length})
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Awaiting Campus Approval" value={awaiting.length} subtext="Submitted by campus ICT" icon={<Clock className="w-5 h-5" />} tone="gold" />
        <KpiCard label="At Lower Kabete HQ" value={inLowerKabete.length} subtext="LK Head → SDAA → Director General" icon={<KeyRound className="w-5 h-5" />} tone="navy" />
        <KpiCard label="Dual-Signed & Released" value={approved.length} subtext="Available in Participant Portal" icon={<CheckCircle2 className="w-5 h-5" />} tone="green" />
        <KpiCard label="Campus Rejected" value={rejected.length} subtext="Returned to ICT with comments" icon={<XCircle className="w-5 h-5" />} tone="rose" />
      </div>

      {/* Lower Kabete National HQ Pipeline Banner */}
      <div className="bg-gradient-to-r from-[#0E5528] to-[#156E36] text-white rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[#F5D03B] text-xs font-bold uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" /> Multi-Campus → Lower Kabete National HQ Dual-Signature Pipeline
          </div>
          <p className="text-sm font-semibold">
            {sigInfo
              ? `Campus Approver: ${sigInfo.signatory_name} — ${sigInfo.signatory_designation}`
              : 'Approving a certificate forwards it automatically to Lower Kabete HQ.'}
          </p>
          <p className="text-xs text-emerald-100/90">
            Campus Director Approval → Lower Kabete Certificate Head → Senior Director, Academic Affairs (Signature 1) → Director General (Final Approval & Signature 2) → Participant Portal.
          </p>
          {x509 ? (
            <p className="text-[11px] text-slate-300 font-mono">
              {x509.algorithm} • FP: {x509.fingerprint.slice(0, 24)}... {x509.is_demo_certificate ? '[PILOT DEMO X.509]' : '[INSTITUTIONAL CA]'}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Link
            to="/lower-kabete"
            className="px-4 py-2 rounded-lg bg-white/15 border border-white/30 text-white text-xs font-bold hover:bg-white/25 text-center"
          >
            Lower Kabete HQ Hub
          </Link>
          <Link
            to="/director/approvals"
            className="px-4 py-2 rounded-lg bg-[#C89B2B] text-[#073116] text-xs font-bold hover:bg-[#D4A534] text-center"
          >
            Open Approval Queue →
          </Link>
        </div>
      </div>

      {/* Pending Queue Preview */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#0E5528]">Certificates Awaiting Director Approval</h2>
            <p className="text-xs text-slate-500">Verified by Academic Lecturer, Finance Department, and ICT</p>
          </div>
          <Link to="/director/approvals" className="text-xs font-bold text-[#0E5528] inline-flex items-center gap-1 hover:underline">
            Open Approval Console <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading pending certificates...</div>
        ) : awaiting.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">All submitted certificates have been reviewed.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-left">Participant & Reg No.</th>
                  <th className="px-5 py-3 text-left">Programme</th>
                  <th className="px-5 py-3 text-left">Serial Number</th>
                  <th className="px-5 py-3 text-left">Completion Date</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {awaiting.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <p className="font-semibold text-slate-900">{c.recipient_name}</p>
                      <p className="text-xs text-slate-500 font-mono">{c.registration_number}</p>
                    </td>
                    <td className="px-5 py-3.5">
                      <p className="font-medium text-slate-800">{c.programme_title}</p>
                      <p className="text-xs text-slate-500">{c.department} • {c.certificate_type}</p>
                    </td>
                    <td className="px-5 py-3.5 font-mono text-xs text-[#0E5528] font-semibold">{c.serial_number}</td>
                    <td className="px-5 py-3.5 text-xs text-slate-600">{formatDate(c.completion_date)}</td>
                    <td className="px-5 py-3.5 text-right">
                      <Link
                        to="/director/approvals"
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-semibold hover:bg-[#156E36]"
                      >
                        Preview & Approve
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Approval History */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#0E5528] mb-3">Complete Director Approval History</h2>
        {approvals.length === 0 ? (
          <p className="text-sm text-slate-500">No historical decisions recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {approvals.slice(0, 8).map((a) => (
              <div key={a.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-slate-900">{a.recipient_name}</span>{' '}
                  <span className="font-mono text-slate-500">({a.serial_number})</span> — {a.programme_title}
                  {a.comments ? <p className="text-slate-600 mt-0.5 italic">"{a.comments}"</p> : null}
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <StatusBadge status={a.action === 'approved' ? 'Approved' : 'Rejected'} />
                  <span className="text-slate-400">{formatDateTime(a.acted_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
