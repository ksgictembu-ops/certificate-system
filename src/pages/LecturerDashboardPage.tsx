import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, CheckCircle2, ClipboardCheck, Clock, MapPin, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { AcademicClearanceItem, TrainingClass } from '../types';

export function LecturerDashboardPage() {
  const [items, setItems] = useState<AcademicClearanceItem[]>([]);
  const [assignedClasses, setAssignedClasses] = useState<TrainingClass[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.getAcademicClearances(), api.getClasses({ assigned_to_me: true })])
      .then(([clearances, clsList]) => {
        setItems(clearances);
        setAssignedClasses(clsList);
      })
      .finally(() => setLoading(false));
  }, []);

  const pending = items.filter((i) => i.status === 'Pending');
  const approved = items.filter((i) => i.status === 'Approved');
  const rejected = items.filter((i) => i.status === 'Rejected');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lecturer Academic Clearance Dashboard"
        badge="Class-Scoped Academic Authority"
        subtitle="Scoped strictly to the Training Classes assigned to you by System Admin. Verify attendance, course completion, and academic requirements for participants registered in your classes."
        actions={
          <Link
            to="/academic-clearance"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
          >
            <ClipboardCheck className="w-4 h-4" /> Process Academic Clearances ({pending.length})
          </Link>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Assigned Classes" value={assignedClasses.length} subtext="Classes assigned by System Admin" icon={<BookOpen className="w-5 h-5" />} tone="navy" />
        <KpiCard label="Awaiting Clearance" value={pending.length} subtext="Pending academic confirmation" icon={<Clock className="w-5 h-5" />} tone="amber" />
        <KpiCard label="Academically Approved" value={approved.length} subtext="Cleared for certification" icon={<CheckCircle2 className="w-5 h-5" />} tone="green" />
        <KpiCard label="Rejected Clearances" value={rejected.length} subtext="With academic review remarks" icon={<XCircle className="w-5 h-5" />} tone="rose" />
      </div>

      {/* Assigned Classes */}
      <div className="bg-white rounded-xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#0E5528] mb-3">Your Assigned Training Classes</h2>
        {assignedClasses.length === 0 ? (
          <p className="text-sm text-slate-500">
            No classes have been assigned to you yet. Ask your System Administrator to assign you to a class under <strong>Classes &amp; Lecturers</strong>.
          </p>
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
                    <span className="font-semibold text-[#0E5528]">{cls.enrolled_count} Participant(s)</span>
                  </div>
                </div>
                <Link
                  to={`/academic-clearance?class_id=${encodeURIComponent(cls.id)}`}
                  className="text-xs font-bold text-[#0E5528] hover:underline shrink-0"
                >
                  Open Class →
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Pending & Recent History */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0E5528]">Participants Registered in Your Assigned Classes</h2>
          <Link to="/academic-clearance" className="text-xs font-bold text-[#0E5528] hover:underline">Open Full Clearance Table →</Link>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading assigned participants...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-left">Participant</th>
                  <th className="px-5 py-3 text-left">Class & Programme</th>
                  <th className="px-5 py-3 text-left">Academic Status</th>
                  <th className="px-5 py-3 text-left">Reviewed At</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.enrolment_id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900">{item.full_name}</p>
                      <p className="text-xs font-mono text-slate-500">{item.registration_number}</p>
                    </td>
                    <td className="px-5 py-3">
                      {item.class_code ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[10px] font-bold mb-0.5">
                          {item.class_code}
                        </span>
                      ) : null}
                      <p className="text-slate-800 font-medium text-xs">{item.class_name || item.programme_title}</p>
                    </td>
                    <td className="px-5 py-3"><StatusBadge status={item.status} /></td>
                    <td className="px-5 py-3 text-xs text-slate-500">{formatDateTime(item.reviewed_at)}</td>
                    <td className="px-5 py-3 text-right">
                      <Link to="/academic-clearance" className="text-xs font-bold text-[#0E5528] hover:underline">
                        {item.status === 'Pending' ? 'Review Now →' : 'View Record →'}
                      </Link>
                    </td>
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
