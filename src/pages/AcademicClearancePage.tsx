import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, ClipboardCheck, Search, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { AcademicClearanceItem, TrainingClass } from '../types';

export function AcademicClearancePage() {
  const [searchParams] = useSearchParams();
  const [items, setItems] = useState<AcademicClearanceItem[]>([]);
  const [assignedClasses, setAssignedClasses] = useState<TrainingClass[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [classFilter, setClassFilter] = useState(searchParams.get('class_id') || '');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [selected, setSelected] = useState<AcademicClearanceItem | null>(null);
  const [attended, setAttended] = useState(false);
  const [completed, setCompleted] = useState(false);
  const [fulfilled, setFulfilled] = useState(false);
  const [comments, setComments] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getClasses({ assigned_to_me: true }).then(setAssignedClasses).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getAcademicClearances({
        search: search || undefined,
        status: statusFilter || undefined,
        class_id: classFilter || undefined,
      });
      setItems(list);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, classFilter]);

  useEffect(() => {
    load();
  }, [load]);

  function openReview(item: AcademicClearanceItem) {
    setSelected(item);
    setAttended(Boolean(item.attended_training));
    setCompleted(Boolean(item.completed_course));
    setFulfilled(Boolean(item.fulfilled_requirements));
    setComments(item.comments || '');
  }

  async function submitDecision(decision: 'Approved' | 'Rejected') {
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.decideAcademicClearance(selected.enrolment_id, {
        attended_training: attended,
        completed_course: completed,
        fulfilled_requirements: fulfilled,
        status: decision,
        comments,
      });
      setFeedback({
        type: 'success',
        text: `Academic clearance ${decision.toLowerCase()} for ${selected.full_name} (${selected.registration_number}).`,
      });
      setSelected(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Decision failed.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Academic Clearance"
        badge="Step 2 • Class-Scoped Lecturer Portal"
        subtitle="Verify training attendance, course completion, and academic requirements for participants registered in the specific Classes assigned to you by System Admin."
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by participant name, registration number, class, or programme..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Assigned Classes ({assignedClasses.length})</option>
          {assignedClasses.map((cls) => (
            <option key={cls.id} value={cls.id}>
              {cls.code} — {cls.name}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Academic Statuses</option>
          <option value="Pending">Pending Clearance</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading assigned participants...</div>
        ) : items.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">No participants found for your assigned programmes.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Participant</th>
                  <th className="px-4 py-3 text-left">Assigned Class & Programme</th>
                  <th className="px-4 py-3 text-left">Academic Checklist</th>
                  <th className="px-4 py-3 text-left">Academic Status</th>
                  <th className="px-4 py-3 text-left">Reviewed By</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => (
                  <tr key={item.enrolment_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-slate-900">{item.full_name}</p>
                      <p className="text-xs font-mono text-[#0E5528]">{item.registration_number}</p>
                      <p className="text-xs text-slate-500">{item.organization || item.email}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      {item.class_code ? (
                        <span className="inline-block px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[11px] font-bold mb-1">
                          {item.class_code} — {item.class_name}
                        </span>
                      ) : null}
                      <p className="font-semibold text-slate-800">{item.programme_title}</p>
                      <p className="text-xs text-slate-500">
                        {formatDate(item.training_start_date)} – {formatDate(item.training_completion_date)}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs space-y-0.5">
                      <CheckRow ok={Boolean(item.attended_training)} label="Attended Training" />
                      <CheckRow ok={Boolean(item.completed_course)} label="Completed Course" />
                      <CheckRow ok={Boolean(item.fulfilled_requirements)} label="Fulfilled Requirements" />
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={item.status} />
                      {item.comments ? <p className="text-[11px] text-slate-500 mt-1 max-w-52 line-clamp-2">{item.comments}</p> : null}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-600">
                      <p className="font-medium">{item.lecturer_name || '—'}</p>
                      <p className="text-[11px] text-slate-400">{formatDateTime(item.reviewed_at)}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => openReview(item)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-semibold hover:bg-[#156E36]"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> {item.status === 'Pending' ? 'Review & Clear' : 'Update Review'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Academic Clearance Assessment"
        subtitle={selected ? `${selected.full_name} (${selected.registration_number}) • ${selected.programme_title}` : ''}
      >
        {selected ? (
          <div className="space-y-5">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs grid grid-cols-2 gap-2">
              <div><span className="text-slate-500">Assigned Class:</span> <strong className="text-[#0E5528]">{selected.class_code ? `${selected.class_code} — ${selected.class_name}` : (selected.cohort || selected.programme_code)}</strong></div>
              <div><span className="text-slate-500">Department:</span> <strong>{selected.department}</strong></div>
              <div><span className="text-slate-500">Start Date:</span> <strong>{formatDate(selected.training_start_date)}</strong></div>
              <div><span className="text-slate-500">Completion:</span> <strong>{formatDate(selected.training_completion_date)}</strong></div>
            </div>

            <div className="space-y-2.5">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Mandatory Academic Confirmations (All 3 required for approval)
              </p>
              <label className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={attended} onChange={(e) => setAttended(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                <span className="text-sm font-medium text-slate-800">Confirm participant attended the training programme</span>
              </label>
              <label className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={completed} onChange={(e) => setCompleted(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                <span className="text-sm font-medium text-slate-800">Confirm full course completion</span>
              </label>
              <label className="flex items-center gap-3 p-3 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
                <input type="checkbox" checked={fulfilled} onChange={(e) => setFulfilled(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                <span className="text-sm font-medium text-slate-800">Confirm all academic assessments & requirements fulfilled</span>
              </label>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                Lecturer Remarks (Mandatory if rejecting)
              </label>
              <textarea
                rows={3}
                value={comments}
                onChange={(e) => setComments(e.target.value)}
                placeholder="Add academic clearance remarks or reasons for rejection..."
                className="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm"
              />
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setSelected(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                Cancel
              </button>
              <button
                type="button"
                disabled={saving || !comments.trim()}
                onClick={() => submitDecision('Rejected')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-50"
              >
                <XCircle className="w-4 h-4" /> Reject Clearance
              </button>
              <button
                type="button"
                disabled={saving || !(attended && completed && fulfilled)}
                onClick={() => submitDecision('Approved')}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" /> Approve Academic Clearance
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

function CheckRow({ ok, label }: { ok: boolean; label: string }) {
  return (
    <div className={`flex items-center gap-1.5 ${ok ? 'text-emerald-700 font-medium' : 'text-slate-400'}`}>
      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> {label}
    </div>
  );
}
