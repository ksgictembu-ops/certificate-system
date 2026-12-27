import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, BookOpen, CheckCircle2, Clock, FileUp, GraduationCap, MapPin, UserPlus, Users } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate } from '../lib/constants';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { ParticipantRecord, TrainingClass } from '../types';

export function ProgramAssistantDashboardPage() {
  const [participants, setParticipants] = useState<ParticipantRecord[]>([]);
  const [assignedClasses, setAssignedClasses] = useState<TrainingClass[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.getParticipants(), api.getClasses({ active_only: true, assigned_to_me: true })])
      .then(([partList, clsList]) => {
        setParticipants(partList);
        setAssignedClasses(clsList);
      })
      .finally(() => setLoading(false));
  }, []);

  const corrections = participants.filter((p) => Boolean(p.correction_requested));
  const awaitingClearance = participants.filter((p) => p.academic_status !== 'Approved' || p.financial_status !== 'Approved');
  const signed = participants.filter((p) => ['Approved and Digitally Signed', 'Certificate Available for Download'].includes(p.workflow_status));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Program Assistant Dashboard"
        badge="Participant & Student Portal Registry"
        subtitle="Register participants individually or in bulk (Excel/CSV), automatically provision their Student Portal login accounts, track processing status, and resolve ICT corrections."
        actions={
          <>
            <Link
              to="/participants/register"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <UserPlus className="w-4 h-4" /> Register Participant
            </Link>
            <Link
              to="/participants/register?tab=bulk"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50"
            >
              <FileUp className="w-4 h-4" /> Bulk Excel / CSV Upload
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Your Assigned Classes" value={assignedClasses.length} subtext="Assigned by System Admin" icon={<BookOpen className="w-5 h-5" />} tone="sky" />
        <KpiCard label="Submitted Participants" value={participants.length} subtext="In your assigned classes" icon={<Users className="w-5 h-5" />} tone="navy" />
        <KpiCard label="Corrections Requested" value={corrections.length} subtext="Returned by ICT for revision" icon={<AlertTriangle className="w-5 h-5" />} tone={corrections.length > 0 ? 'rose' : 'green'} />
        <KpiCard label="Certificates Issued" value={signed.length} subtext={`${awaitingClearance.length} awaiting clearance`} icon={<CheckCircle2 className="w-5 h-5" />} tone="green" />
      </div>

      {/* Assigned Classes for Participant Registration */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-bold text-[#0E5528]">Your Assigned Training Classes</h2>
            <p className="text-xs text-slate-500">You are authorized by System Admin to register participants strictly into these classes.</p>
          </div>
        </div>
        {assignedClasses.length === 0 ? (
          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
            No training classes have been assigned to your account yet. Contact System Admin to assign you to a class under <strong>Class Assignments</strong>.
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-3">
            {assignedClasses.map((cls) => (
              <div key={cls.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/80 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <span className="inline-block px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[11px] font-bold">
                    {cls.code}
                  </span>
                  <p className="text-sm font-bold text-slate-900 mt-1">{cls.name}</p>
                  <p className="text-xs text-slate-600 mt-0.5">{cls.programme_title}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                    {cls.room_or_venue ? (
                      <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" /> {cls.room_or_venue}</span>
                    ) : null}
                    {cls.training_start_date ? (
                      <span>{formatDate(cls.training_start_date)} – {formatDate(cls.training_completion_date)}</span>
                    ) : null}
                    <span className="font-semibold text-[#0E5528]">{cls.enrolled_count} Registered</span>
                  </div>
                  {cls.assigned_lecturers.length > 0 ? (
                    <p className="text-[11px] text-purple-800 mt-1 inline-flex items-center gap-1">
                      <GraduationCap className="w-3.5 h-3.5" /> Lecturer: {cls.assigned_lecturers.map((l) => l.full_name).join(', ')}
                    </p>
                  ) : null}
                </div>
                <Link
                  to={`/participants/register?class_id=${encodeURIComponent(cls.id)}`}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36] shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" /> Register
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {corrections.length > 0 ? (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-rose-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Action Required: Participant Records Returned by ICT ({corrections.length})
            </h2>
            <Link to="/participants" className="text-xs font-bold text-rose-900 underline">
              Edit & Resubmit →
            </Link>
          </div>
          {corrections.map((c) => (
            <div key={c.id} className="bg-white rounded-lg border border-rose-200 p-3 flex items-center justify-between gap-3 text-xs">
              <div>
                <p className="font-bold text-slate-900">{c.full_name} ({c.registration_number})</p>
                <p className="text-rose-700 mt-0.5">ICT Note: {c.correction_notes}</p>
              </div>
              <Link to="/participants" className="px-3 py-1.5 rounded-lg bg-rose-700 text-white font-semibold shrink-0">
                Submit Correction
              </Link>
            </div>
          ))}
        </div>
      ) : null}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0E5528]">Submitted Participants & Certificate Processing Tracker</h2>
          <Link to="/participants" className="text-xs font-bold text-[#0E5528] hover:underline">Manage All →</Link>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading participant submissions...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-left">Participant</th>
                  <th className="px-5 py-3 text-left">Programme</th>
                  <th className="px-5 py-3 text-left">Academic</th>
                  <th className="px-5 py-3 text-left">Financial</th>
                  <th className="px-5 py-3 text-left">Overall Workflow Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {participants.slice(0, 10).map((p) => (
                  <tr key={p.enrolment_id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900">{p.full_name}</p>
                      <p className="text-xs font-mono text-slate-500">{p.registration_number}</p>
                    </td>
                    <td className="px-5 py-3">
                      {p.class_code ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[10px] font-bold mb-0.5">
                          {p.class_code}
                        </span>
                      ) : null}
                      <p className="text-slate-800 font-medium">{p.programme_title}</p>
                      <p className="text-xs text-slate-500">{p.class_name || p.department}</p>
                    </td>
                    <td className="px-5 py-3"><StatusBadge status={p.academic_status} /></td>
                    <td className="px-5 py-3"><StatusBadge status={p.financial_status} /></td>
                    <td className="px-5 py-3"><StatusBadge status={p.workflow_status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
