import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  Lock,
  QrCode,
  ShieldCheck,
  User,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatKes } from '../lib/constants';
import { PageHeader, StatusBadge } from '../components/ui';
import type { CertificateRecord, ParticipantRecord } from '../types';

const JOURNEY_MILESTONES = [
  'Registered',
  'Academic Cleared',
  'Finance Cleared',
  'Campus Approved',
  'Lower Kabete HQ',
  'SDAA Signed',
  'DG Signed & Ready',
];

function computeStageIndex(p: ParticipantRecord, cert?: CertificateRecord): number {
  if (cert && ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && cert.signed_at) {
    return 6;
  }
  if (cert && cert.status === 'Awaiting Director General Approval') return 5;
  if (cert && ['Awaiting Lower Kabete Verification', 'Awaiting Senior Director Academic Affairs'].includes(cert.status)) return 4;
  if (cert && cert.status === 'Awaiting Director Approval') return 3;
  if (cert) return 2;
  if (p.academic_status === 'Approved' && p.financial_status === 'Approved') return 2;
  if (p.academic_status === 'Approved') return 1;
  return 0;
}

export function ParticipantDashboardPage() {
  const { user, notifications } = useAuth();
  const [enrolments, setEnrolments] = useState<ParticipantRecord[]>([]);
  const [certs, setCerts] = useState<CertificateRecord[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.getParticipants(), api.getCertificates()])
      .then(([p, c]) => {
        setEnrolments(p);
        setCerts(c);
      })
      .finally(() => setLoading(false));
  }, []);

  const downloadableCerts = certs.filter(
    (c) => ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(c.status) && Boolean(c.signed_at)
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Participant Certificate Portal"
        badge={user?.staff_number || 'KSG Participant'}
        subtitle="Track your academic & financial clearances, monitor certificate processing, and download Director-approved signed certificates."
        actions={
          <Link
            to="/certificates/download"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
          >
            <Download className="w-4 h-4" /> My Certificates ({downloadableCerts.length})
          </Link>
        }
      />

      {/* Profile Summary Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-[#0E5528] text-[#F5D03B] flex items-center justify-center shrink-0">
            <User className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#0E5528]">{user?.full_name}</h2>
            <p className="text-xs text-slate-500">
              {user?.email} • {user?.campus_name || 'KSG Embu Campus'} • {user?.department || 'Public Service Participant'}
            </p>
          </div>
        </div>
        <Link
          to="/verify"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
        >
          <QrCode className="w-4 h-4 text-emerald-700" /> Verify Certificate Serial
        </Link>
      </div>

      {/* Registered Courses & Live Progress */}
      {loading ? (
        <div className="p-8 text-center text-sm text-slate-500 bg-white rounded-xl border border-slate-200">Loading your training records...</div>
      ) : enrolments.length === 0 ? (
        <div className="p-8 text-center bg-white rounded-xl border border-slate-200">
          <Award className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="font-semibold text-slate-800">No training enrolments linked to your account yet.</p>
          <p className="text-xs text-slate-500 mt-1">
            Ensure your KSG Program Assistant registered you using the same email address ({user?.email}).
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {enrolments.map((enrol) => {
            const cert = certs.find((c) => c.enrolment_id === enrol.enrolment_id);
            const isDownloadable = Boolean(
              cert && ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(cert.status) && cert.signed_at
            );
            const stageIdx = computeStageIndex(enrol, cert);

            return (
              <div key={enrol.enrolment_id} className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-mono font-bold text-[#0E5528] bg-white px-2 py-0.5 rounded border border-slate-200">
                        {enrol.registration_number}
                      </span>
                      <span className="text-xs text-slate-500">{enrol.campus_name}</span>
                    </div>
                    <h3 className="text-base font-bold text-[#0E5528] mt-1">{enrol.programme_title}</h3>
                    <p className="text-xs text-slate-500">
                      {enrol.department} • {formatDate(enrol.training_start_date)} to {formatDate(enrol.training_completion_date)}
                    </p>
                  </div>
                  <StatusBadge status={enrol.workflow_status} />
                </div>

                <div className="p-6 space-y-5">
                  {/* Independent Clearance Cards */}
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <ClipboardCheck className="w-5 h-5 text-[#0E5528]" />
                        <div>
                          <p className="text-xs font-bold uppercase text-slate-500">Academic Clearance</p>
                          <p className="text-xs text-slate-600 mt-0.5">Lecturer verification</p>
                        </div>
                      </div>
                      <StatusBadge status={enrol.academic_status} />
                    </div>

                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <CreditCard className="w-5 h-5 text-[#0E5528]" />
                        <div>
                          <p className="text-xs font-bold uppercase text-slate-500">Financial Clearance</p>
                          <p className="text-xs text-slate-600 mt-0.5">
                            Balance: <strong>{formatKes(enrol.outstanding_balance ?? 0)}</strong>
                          </p>
                        </div>
                      </div>
                      <StatusBadge status={enrol.financial_status} />
                    </div>
                  </div>

                  {/* Step Progress Bar */}
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                      Certificate Processing Journey
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                      {JOURNEY_MILESTONES.map((step, i) => {
                        const done = i <= stageIdx;
                        return (
                          <div
                            key={step}
                            className={`p-2.5 rounded-lg border text-center text-[11px] font-semibold ${
                              done
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                                : 'bg-slate-50 border-slate-200 text-slate-400'
                            }`}
                          >
                            <div className="flex justify-center mb-1">
                              <CheckCircle2 className={`w-4 h-4 ${done ? 'text-emerald-600' : 'text-slate-300'}`} />
                            </div>
                            {step}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Download / Lock Strip */}
                  <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    {isDownloadable && cert ? (
                      <>
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2 text-xs text-emerald-800 font-semibold">
                            <ShieldCheck className="w-4 h-4 text-emerald-600" />
                            Dual-Signed Certificate Ready: <span className="font-mono">{cert.serial_number}</span>
                          </div>
                          {(cert.sdaa_name || cert.dg_name) ? (
                            <p className="text-[11px] text-slate-600 pl-6">
                              Signed by <strong>{cert.sdaa_name || 'Senior Director, Academic Affairs'}</strong> (SDAA) &amp;{' '}
                              <strong>{cert.dg_name || cert.director_name}</strong> (Director General)
                            </p>
                          ) : null}
                        </div>
                        <div className="flex items-center gap-2">
                          <Link
                            to={`/verify/${cert.serial_number}`}
                            className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Verify QR / Serial
                          </Link>
                          <a
                            href={api.getCertificateDownloadUrl(cert.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800"
                          >
                            <Download className="w-4 h-4" /> Download Signed PDF
                          </a>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                        Download locked until Campus Clearances, Lower Kabete HQ Verification, Senior Director Academic Affairs Signature, and Director General Final Approval are complete.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Recent Notifications */}
      {notifications.length > 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#0E5528] mb-3">Recent Notifications</h2>
          <div className="divide-y divide-slate-100">
            {notifications.slice(0, 5).map((n) => (
              <div key={n.id} className="py-3 text-xs">
                <p className="font-bold text-slate-900">{n.title}</p>
                <p className="text-slate-600 mt-0.5">{n.message}</p>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
