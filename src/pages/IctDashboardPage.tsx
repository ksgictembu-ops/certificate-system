import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, FileBadge2, FileText, Send, Sparkles, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { CertificateRecord, EligibilityItem } from '../types';

export function IctDashboardPage() {
  const [eligibility, setEligibility] = useState<EligibilityItem[]>([]);
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.getEligibilityList(), api.getCertificates()])
      .then(([e, c]) => {
        setEligibility(e);
        setCerts(c);
      })
      .finally(() => setLoading(false));
  }, []);

  const eligibleNow = eligibility.filter((e) => e.is_eligible);
  const drafts = certs.filter((c) => c.status === 'Certificate Draft');
  const awaitingDir = certs.filter((c) => c.status === 'Awaiting Director Approval');
  const rejected = certs.filter((c) => c.status === 'Director Rejected');
  const signedDelivered = certs.filter((c) => ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status));

  return (
    <div className="space-y-6">
      <PageHeader
        title="ICT Certificate Operations Dashboard"
        badge="Certificate Issuance"
        subtitle="Verify participant data & dual clearances, manage official templates, generate certificates, and submit to the Director."
        actions={
          <>
            <Link
              to="/certificates/templates"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50"
            >
              <FileBadge2 className="w-4 h-4" /> Manage Templates
            </Link>
            <Link
              to="/certificates/generate"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <Sparkles className="w-4 h-4" /> Generate Certificates ({eligibleNow.length} Eligible)
            </Link>
          </>
        }
      />

      {/* 6 Tracking Cards required in ICT Portal */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <KpiCard label="Eligible for Generation" value={eligibleNow.length} subtext="Passed Academic & Financial checks" icon={<Sparkles className="w-5 h-5" />} tone="green" />
        <KpiCard label="Draft Certificates" value={drafts.length} subtext="Ready for review & Director submission" icon={<FileText className="w-5 h-5" />} tone="sky" />
        <KpiCard label="Awaiting Director Approval" value={awaitingDir.length} subtext="In Director's signing queue" icon={<Send className="w-5 h-5" />} tone="gold" />
        <KpiCard label="Director Rejected" value={rejected.length} subtext="Needs correction & resubmission" icon={<XCircle className="w-5 h-5" />} tone="rose" />
        <KpiCard label="Approved & Signed" value={signedDelivered.length} subtext="Cryptographically finalized PDFs" icon={<CheckCircle2 className="w-5 h-5" />} tone="green" />
        <KpiCard label="Delivered / Downloaded" value={signedDelivered.reduce((s, c) => s + Number(c.download_count || 0), 0)} subtext="Total verified participant downloads" icon={<Clock className="w-5 h-5" />} tone="navy" />
      </div>

      {/* Quick Action Queues */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-[#0E5528]">Eligible Participants Ready to Generate</h2>
            <Link to="/certificates/generate" className="text-xs font-bold text-[#0E5528] hover:underline">Open Generator →</Link>
          </div>
          {loading ? (
            <p className="text-sm text-slate-500 py-6 text-center">Loading...</p>
          ) : eligibleNow.length === 0 ? (
            <p className="text-sm text-slate-500 py-6 text-center">No pending eligible participants awaiting generation.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {eligibleNow.map((item) => (
                <div key={item.enrolment_id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{item.full_name}</p>
                    <p className="text-xs text-slate-500">{item.registration_number} • {item.programme_title}</p>
                  </div>
                  <Link
                    to="/certificates/generate"
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 shrink-0"
                  >
                    Generate
                  </Link>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-bold text-[#0E5528]">Recent Certificate Tracking</h2>
            <Link to="/certificates/history" className="text-xs font-bold text-[#0E5528] hover:underline">Full History →</Link>
          </div>
          <div className="divide-y divide-slate-100">
            {certs.slice(0, 6).map((c) => (
              <div key={c.id} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{c.recipient_name}</p>
                  <p className="text-xs font-mono text-slate-500">{c.serial_number}</p>
                </div>
                <StatusBadge status={c.status} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
