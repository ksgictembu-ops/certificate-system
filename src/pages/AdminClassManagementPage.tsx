import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Edit3,
  GraduationCap,
  MapPin,
  Plus,
  Search,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDate } from '../lib/constants';
import { AlertBanner, KpiCard, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { Campus, ParticipantRecord, Programme, TrainingClass } from '../types';

interface StaffAccount {
  id: string;
  full_name: string;
  email: string;
  staff_number?: string;
  campus_id: string;
  campus_name?: string;
  department?: string;
  designation?: string;
  is_active: number | boolean;
  role_code: string;
  assigned_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
  assigned_pa_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
}

interface RosterParticipant {
  id: string;
  enrolment_id: string;
  full_name: string;
  registration_number: string;
  email: string;
  organization?: string | null;
  class_id?: string | null;
  academic_status: string;
  financial_status: string;
  workflow_status: string;
  training_start_date: string;
  training_completion_date: string;
}

export function AdminClassManagementPage() {
  const [classes, setClasses] = useState<TrainingClass[]>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [lecturers, setLecturers] = useState<StaffAccount[]>([]);
  const [programAssistants, setProgramAssistants] = useState<StaffAccount[]>([]);
  const [allParticipants, setAllParticipants] = useState<ParticipantRecord[]>([]);

  const [campusFilter, setCampusFilter] = useState('all');
  const [programmeFilter, setProgrammeFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Create / Edit Class Modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<TrainingClass | null>(null);
  const [classForm, setClassForm] = useState({
    campus_id: '',
    programme_id: '',
    code: '',
    name: '',
    room_or_venue: '',
    training_start_date: '2026-11-02',
    training_completion_date: '2026-12-11',
    is_active: true,
    lecturer_user_ids: [] as string[],
    pa_user_ids: [] as string[],
  });

  // Assign Lecturers Modal
  const [assignTarget, setAssignTarget] = useState<TrainingClass | null>(null);
  const [selectedLecturerIds, setSelectedLecturerIds] = useState<string[]>([]);

  // Assign Program Assistants Modal
  const [assignPaTarget, setAssignPaTarget] = useState<TrainingClass | null>(null);
  const [selectedPaIds, setSelectedPaIds] = useState<string[]>([]);

  // Class Roster & Participant Assignment Modal
  const [rosterTarget, setRosterTarget] = useState<TrainingClass | null>(null);
  const [rosterParticipants, setRosterParticipants] = useState<RosterParticipant[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [enrolToAddId, setEnrolToAddId] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [clsList, campList, progList, usersRes, partList] = await Promise.all([
        api.getClasses({
          campus_id: campusFilter !== 'all' ? campusFilter : undefined,
          programme_id: programmeFilter || undefined,
          search: search || undefined,
        }),
        api.getCampuses(),
        api.getProgrammes(),
        api.getUsers(),
        api.getParticipants(),
      ]);
      setClasses(clsList);
      setCampuses(campList);
      setProgrammes(progList);
      setLecturers(usersRes.users.filter((u) => u.role_code === 'lecturer' && Boolean(u.is_active)));
      setProgramAssistants(usersRes.users.filter((u) => u.role_code === 'program_assistant' && Boolean(u.is_active)));
      setAllParticipants(partList);
    } finally {
      setLoading(false);
    }
  }, [campusFilter, programmeFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  function openCreateModal() {
    const defaultCampusId = campuses[0]?.id || '';
    const matchingProgs = programmes.filter((p) => !defaultCampusId || p.campus_id === defaultCampusId);
    setEditingClass(null);
    setClassForm({
      campus_id: defaultCampusId,
      programme_id: matchingProgs[0]?.id || programmes[0]?.id || '',
      code: '',
      name: '',
      room_or_venue: '',
      training_start_date: '2026-11-02',
      training_completion_date: '2026-12-11',
      is_active: true,
      lecturer_user_ids: [],
      pa_user_ids: [],
    });
    setClassModalOpen(true);
  }

  function openEditModal(cls: TrainingClass) {
    setEditingClass(cls);
    setClassForm({
      campus_id: cls.campus_id,
      programme_id: cls.programme_id,
      code: cls.code,
      name: cls.name,
      room_or_venue: cls.room_or_venue || '',
      training_start_date: cls.training_start_date || '',
      training_completion_date: cls.training_completion_date || '',
      is_active: Boolean(cls.is_active),
      lecturer_user_ids: cls.assigned_lecturers.map((l) => l.user_id),
      pa_user_ids: (cls.assigned_program_assistants || []).map((p) => p.user_id),
    });
    setClassModalOpen(true);
  }

  function toggleFormLecturer(userId: string) {
    setClassForm((prev) => ({
      ...prev,
      lecturer_user_ids: prev.lecturer_user_ids.includes(userId)
        ? prev.lecturer_user_ids.filter((id) => id !== userId)
        : [...prev.lecturer_user_ids, userId],
    }));
  }

  function toggleFormPa(userId: string) {
    setClassForm((prev) => ({
      ...prev,
      pa_user_ids: prev.pa_user_ids.includes(userId)
        ? prev.pa_user_ids.filter((id) => id !== userId)
        : [...prev.pa_user_ids, userId],
    }));
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      if (editingClass) {
        await api.updateClass(editingClass.id, {
          code: classForm.code,
          name: classForm.name,
          room_or_venue: classForm.room_or_venue,
          training_start_date: classForm.training_start_date || undefined,
          training_completion_date: classForm.training_completion_date || undefined,
          is_active: classForm.is_active,
          lecturer_user_ids: classForm.lecturer_user_ids,
          pa_user_ids: classForm.pa_user_ids,
        });
        setFeedback({ type: 'success', text: `Updated class ${classForm.code.toUpperCase()} (${classForm.name}).` });
      } else {
        await api.createClass(classForm);
        setFeedback({
          type: 'success',
          text: `Created class ${classForm.code.toUpperCase()} with ${classForm.lecturer_user_ids.length} lecturer(s) and ${classForm.pa_user_ids.length} Program Assistant(s) assigned.`,
        });
      }
      setClassModalOpen(false);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save class.' });
    } finally {
      setBusy(false);
    }
  }

  function openAssignLecturers(cls: TrainingClass) {
    setAssignTarget(cls);
    setSelectedLecturerIds(cls.assigned_lecturers.map((l) => l.user_id));
  }

  function openAssignPas(cls: TrainingClass) {
    setAssignPaTarget(cls);
    setSelectedPaIds((cls.assigned_program_assistants || []).map((p) => p.user_id));
  }

  async function handleSaveLecturerAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.assignClassLecturers(assignTarget.id, selectedLecturerIds);
      setFeedback({
        type: 'success',
        text: `Assigned ${selectedLecturerIds.length} lecturer(s) to ${assignTarget.code} (${assignTarget.name}). Only assigned lecturers can approve participants registered in this class.`,
      });
      setAssignTarget(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update lecturer assignments.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePaAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!assignPaTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.assignClassProgramAssistants(assignPaTarget.id, selectedPaIds);
      setFeedback({
        type: 'success',
        text: `Assigned ${selectedPaIds.length} Program Assistant(s) to ${assignPaTarget.code} (${assignPaTarget.name}). Only assigned Program Assistants can register participants into this class.`,
      });
      setAssignPaTarget(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update Program Assistant assignments.' });
    } finally {
      setBusy(false);
    }
  }

  async function openRosterModal(cls: TrainingClass) {
    setRosterTarget(cls);
    setEnrolToAddId('');
    setRosterLoading(true);
    try {
      const list = await api.getClassParticipants(cls.id);
      setRosterParticipants(list);
    } finally {
      setRosterLoading(false);
    }
  }

  async function handleAssignParticipantToClass(e: React.FormEvent) {
    e.preventDefault();
    if (!rosterTarget || !enrolToAddId) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.assignEnrolmentClass(enrolToAddId, rosterTarget.id);
      setFeedback({
        type: 'success',
        text: `Participant assigned to class ${rosterTarget.code} (${rosterTarget.name}). Assigned lecturers can now approve their academic clearance.`,
      });
      setEnrolToAddId('');
      const [updatedRoster] = await Promise.all([api.getClassParticipants(rosterTarget.id), load()]);
      setRosterParticipants(updatedRoster);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to assign participant.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRemoveParticipantFromClass(enrolmentId: string) {
    if (!rosterTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.assignEnrolmentClass(enrolmentId, null);
      const [updatedRoster] = await Promise.all([api.getClassParticipants(rosterTarget.id), load()]);
      setRosterParticipants(updatedRoster);
      setFeedback({ type: 'success', text: 'Participant removed from this class.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to remove participant.' });
    } finally {
      setBusy(false);
    }
  }

  const activeClasses = classes.filter((c) => Boolean(c.is_active));
  const assignedClassesCount = activeClasses.filter((c) => c.assigned_lecturers.length > 0).length;
  const paAssignedClassesCount = activeClasses.filter((c) => (c.assigned_program_assistants || []).length > 0).length;
  const totalEnrolledInClasses = classes.reduce((sum, c) => sum + Number(c.enrolled_count || 0), 0);

  const campusProgrammesForForm = programmes.filter(
    (p) => !classForm.campus_id || p.campus_id === classForm.campus_id
  );
  const campusLecturersForForm = lecturers.filter(
    (l) => !classForm.campus_id || l.campus_id === classForm.campus_id
  );
  const campusPasForForm = programAssistants.filter(
    (p) => !classForm.campus_id || p.campus_id === classForm.campus_id
  );
  const campusLecturersForAssign = assignTarget
    ? lecturers.filter((l) => l.campus_id === assignTarget.campus_id)
    : [];
  const campusPasForAssign = assignPaTarget
    ? programAssistants.filter((p) => p.campus_id === assignPaTarget.campus_id)
    : [];
  const eligibleEnrolmentsToAdd = rosterTarget
    ? allParticipants.filter(
        (p) => p.campus_id === rosterTarget.campus_id && p.class_id !== rosterTarget.id
      )
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Classes, Lecturers & Program Assistants"
        badge="System Admin • Class Assignment Control"
        subtitle="Create training classes and assign both Program Assistants (who register participants into their assigned class) and Lecturers (who approve Academic Clearance for participants in that class)."
        actions={
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36] shadow-xs"
          >
            <Plus className="w-4 h-4" /> Create Training Class
          </button>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          label="Active Training Classes"
          value={activeClasses.length}
          subtext={`${classes.length} total classes configured`}
          icon={<BookOpen className="w-5 h-5" />}
          tone="navy"
        />
        <KpiCard
          label="Classes with Program Assistants"
          value={paAssignedClassesCount}
          subtext={`Out of ${activeClasses.length} active class(es)`}
          icon={<UserPlus className="w-5 h-5" />}
          tone={paAssignedClassesCount === activeClasses.length ? 'green' : 'amber'}
        />
        <KpiCard
          label="Classes with Lecturers"
          value={assignedClassesCount}
          subtext={`Out of ${activeClasses.length} active class(es)`}
          icon={<UserCheck className="w-5 h-5" />}
          tone={assignedClassesCount === activeClasses.length ? 'green' : 'amber'}
        />
        <KpiCard
          label="Participants in Classes"
          value={totalEnrolledInClasses}
          subtext="Registered into class cohorts"
          icon={<Users className="w-5 h-5" />}
          tone="sky"
        />
      </div>

      {/* Institutional Rule Notice */}
      <div className="p-4 rounded-xl bg-[#E6F4EC] border border-[#CBE7D6] flex items-start gap-3 text-xs text-[#0B4320]">
        <GraduationCap className="w-5 h-5 text-[#0E5528] shrink-0 mt-0.5" />
        <div>
          <p className="font-bold text-sm text-[#0E5528]">Strict Class-Scoped Registration & Academic Approval Rules</p>
          <p className="mt-0.5 text-slate-700 leading-relaxed">
            <strong>Program Assistants</strong> assigned to a class can register participants (individually or in bulk)
            strictly into their assigned class(es). <strong>Lecturers</strong> assigned to that class can view and
            approve Academic Clearance strictly for participants registered in their assigned class(es).
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by class code, class name, programme, or venue..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={campusFilter}
          onChange={(e) => setCampusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="all">All KSG Campuses</option>
          {campuses.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={programmeFilter}
          onChange={(e) => setProgrammeFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Programmes</option>
          {programmes.map((p) => (
            <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
          ))}
        </select>
      </div>

      {/* Classes Directory Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading training classes & lecturer assignments...</div>
        ) : classes.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No classes match your filters. Click <strong>Create Training Class</strong> to add one.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Class & Schedule</th>
                  <th className="px-4 py-3 text-left">Programme & Campus</th>
                  <th className="px-4 py-3 text-left">Assigned Program Assistant(s)</th>
                  <th className="px-4 py-3 text-left">Assigned Lecturer(s)</th>
                  <th className="px-4 py-3 text-left">Participants</th>
                  <th className="px-4 py-3 text-right">Admin Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {classes.map((cls) => (
                  <tr key={cls.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <span className="inline-block px-2 py-0.5 rounded bg-[#E6F4EC] text-[#0E5528] font-mono text-[11px] font-bold">
                        {cls.code}
                      </span>
                      <p className="font-bold text-slate-900 mt-1">{cls.name}</p>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500 mt-1">
                        {cls.room_or_venue ? (
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="w-3 h-3" /> {cls.room_or_venue}
                          </span>
                        ) : null}
                        {cls.training_start_date ? (
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> {formatDate(cls.training_start_date)} – {formatDate(cls.training_completion_date)}
                          </span>
                        ) : null}
                      </div>
                    </td>

                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-slate-800">{cls.programme_title}</p>
                      <p className="text-slate-500 mt-0.5">{cls.programme_code} • {cls.department}</p>
                      <p className="text-[11px] text-[#0E5528] font-semibold mt-0.5">{cls.campus_name}</p>
                    </td>

                    <td className="px-4 py-3.5">
                      {(cls.assigned_program_assistants || []).length > 0 ? (
                        <div className="space-y-1.5">
                          {(cls.assigned_program_assistants || []).map((pa) => (
                            <div
                              key={pa.user_id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900 mr-1.5"
                            >
                              <UserPlus className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                              <span className="font-semibold">{pa.full_name}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" /> No PA Assigned
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5">
                      {cls.assigned_lecturers.length > 0 ? (
                        <div className="space-y-1.5">
                          {cls.assigned_lecturers.map((lec) => (
                            <div
                              key={lec.user_id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-xs text-purple-900 mr-1.5"
                            >
                              <GraduationCap className="w-3.5 h-3.5 text-purple-700 shrink-0" />
                              <span className="font-semibold">{lec.full_name}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-800">
                          <AlertTriangle className="w-3.5 h-3.5" /> No Lecturer Assigned
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-bold text-slate-900">{cls.enrolled_count} Participant(s)</p>
                      <p className="text-slate-500 mt-0.5">
                        <span className="text-emerald-700 font-semibold">{cls.approved_academic_count} Cleared</span>
                        {' • '}
                        <span className="text-amber-700 font-semibold">{cls.pending_academic_count} Pending</span>
                      </p>
                      {!cls.is_active ? (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-200 text-slate-600">
                          Archived
                        </span>
                      ) : null}
                    </td>

                    <td className="px-4 py-3.5 text-right whitespace-nowrap space-x-1.5">
                      <button
                        type="button"
                        onClick={() => openAssignPas(cls)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-700 text-white text-xs font-bold hover:bg-sky-800"
                      >
                        <UserPlus className="w-3.5 h-3.5" /> Assign PA
                      </button>
                      <button
                        type="button"
                        onClick={() => openAssignLecturers(cls)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36]"
                      >
                        <UserCheck className="w-3.5 h-3.5" /> Assign Lecturer
                      </button>
                      <button
                        type="button"
                        onClick={() => openRosterModal(cls)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Users className="w-3.5 h-3.5" /> Roster ({cls.enrolled_count})
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(cls)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* CREATE / EDIT CLASS MODAL                                         */}
      {/* ================================================================= */}
      <Modal
        open={classModalOpen}
        onClose={() => setClassModalOpen(false)}
        maxWidth="max-w-2xl"
        title={editingClass ? `Edit Training Class: ${editingClass.code}` : 'Create New Training Class'}
        subtitle="Define the training class / intake and assign the Lecturer(s) authorized to approve its participants"
      >
        <form onSubmit={handleSaveClass} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Campus *</label>
              <select
                required
                disabled={Boolean(editingClass)}
                value={classForm.campus_id}
                onChange={(e) => {
                  const nextCampus = e.target.value;
                  const firstProg = programmes.find((p) => p.campus_id === nextCampus)?.id || '';
                  setClassForm({ ...classForm, campus_id: nextCampus, programme_id: firstProg, lecturer_user_ids: [], pa_user_ids: [] });
                }}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
              >
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Training Programme *</label>
              <select
                required
                disabled={Boolean(editingClass)}
                value={classForm.programme_id}
                onChange={(e) => setClassForm({ ...classForm, programme_id: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white disabled:bg-slate-50"
              >
                {campusProgrammesForForm.map((p) => (
                  <option key={p.id} value={p.id}>{p.code} — {p.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Class Code *</label>
              <input
                type="text"
                required
                value={classForm.code}
                onChange={(e) => setClassForm({ ...classForm, code: e.target.value.toUpperCase() })}
                placeholder="e.g. SLDP-2026-C"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Class / Cohort Name *</label>
              <input
                type="text"
                required
                value={classForm.name}
                onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                placeholder="e.g. SLDP Cohort 44/2026 — Class C"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Classroom / Training Venue</label>
              <input
                type="text"
                value={classForm.room_or_venue}
                onChange={(e) => setClassForm({ ...classForm, room_or_venue: e.target.value })}
                placeholder="e.g. Embu Executive Hall 2"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date</label>
              <input
                type="date"
                value={classForm.training_start_date}
                onChange={(e) => setClassForm({ ...classForm, training_start_date: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Completion Date</label>
              <input
                type="date"
                value={classForm.training_completion_date}
                onChange={(e) => setClassForm({ ...classForm, training_completion_date: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Assign Lecturers inline */}
          <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200 space-y-2.5">
            <p className="text-xs font-bold text-purple-900 flex items-center gap-1.5">
              <GraduationCap className="w-4 h-4" /> Assign Lecturer(s) to This Class (Authorized to Approve Participants):
            </p>
            {campusLecturersForForm.length === 0 ? (
              <p className="text-xs text-slate-600">No active Lecturer accounts found in this campus.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {campusLecturersForForm.map((lec) => (
                  <label
                    key={lec.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      classForm.lecturer_user_ids.includes(lec.id)
                        ? 'bg-white border-[#0E5528] shadow-2xs'
                        : 'bg-white/60 border-purple-200/70 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={classForm.lecturer_user_ids.includes(lec.id)}
                      onChange={() => toggleFormLecturer(lec.id)}
                      className="w-4 h-4 mt-0.5 accent-[#0E5528]"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="font-bold text-slate-900 truncate">{lec.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{lec.department || lec.designation || lec.email}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* Assign Program Assistants inline */}
          <div className="p-4 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2.5">
            <p className="text-xs font-bold text-sky-900 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" /> Assign Program Assistant(s) to This Class (Authorized to Register Participants):
            </p>
            {campusPasForForm.length === 0 ? (
              <p className="text-xs text-slate-600">No active Program Assistant accounts found in this campus.</p>
            ) : (
              <div className="grid sm:grid-cols-2 gap-2">
                {campusPasForForm.map((pa) => (
                  <label
                    key={pa.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                      classForm.pa_user_ids.includes(pa.id)
                        ? 'bg-white border-sky-700 shadow-2xs'
                        : 'bg-white/60 border-sky-200/70 hover:bg-white'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={classForm.pa_user_ids.includes(pa.id)}
                      onChange={() => toggleFormPa(pa.id)}
                      className="w-4 h-4 mt-0.5 accent-sky-700"
                    />
                    <div className="min-w-0 text-xs">
                      <p className="font-bold text-slate-900 truncate">{pa.full_name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{pa.department || pa.designation || pa.email}</p>
                    </div>
                  </label>
                ))}
              </div>
            )}
          </div>

          {editingClass ? (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={classForm.is_active}
                onChange={(e) => setClassForm({ ...classForm, is_active: e.target.checked })}
                className="w-4 h-4 accent-[#0E5528]"
              />
              Class Active (Available for Participant Registration)
            </label>
          ) : null}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setClassModalOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36] disabled:opacity-60"
            >
              {busy ? 'Saving...' : editingClass ? 'Save Class Changes' : 'Create Class & Assign Lecturers'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ================================================================= */}
      {/* DEDICATED ASSIGN LECTURERS TO CLASS MODAL                         */}
      {/* ================================================================= */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={assignTarget ? `Assign Lecturers — ${assignTarget.code}` : 'Assign Lecturers'}
        subtitle={assignTarget ? `${assignTarget.name} • ${assignTarget.programme_title}` : ''}
      >
        {assignTarget ? (
          <form onSubmit={handleSaveLecturerAssignment} className="space-y-4">
            <p className="text-xs text-slate-600">
              Select the Lecturer(s) responsible for teaching and approving Academic Clearance for participants
              registered in <strong>{assignTarget.name}</strong>.
            </p>

            {campusLecturersForAssign.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                No active Lecturer accounts exist for {assignTarget.campus_name}. Create a Lecturer account in{' '}
                <strong>Users &amp; Roles</strong> first.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {campusLecturersForAssign.map((lec) => {
                  const checked = selectedLecturerIds.includes(lec.id);
                  return (
                    <label
                      key={lec.id}
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                        checked
                          ? 'bg-[#E6F4EC]/70 border-[#0E5528] shadow-2xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedLecturerIds((prev) =>
                            prev.includes(lec.id) ? prev.filter((id) => id !== lec.id) : [...prev, lec.id]
                          )
                        }
                        className="w-4 h-4 mt-1 accent-[#0E5528]"
                      />
                      <div className="flex-1 min-w-0 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-slate-900 text-sm">{lec.full_name}</p>
                          <span className="font-mono text-[11px] text-slate-500">{lec.staff_number || ''}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5">{lec.designation || 'Lecturer'} • {lec.department || lec.email}</p>
                        {lec.assigned_classes && lec.assigned_classes.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {lec.assigned_classes.map((c) => (
                              <span key={c.class_id} className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]">
                                {c.class_code}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setAssignTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36] disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" /> {busy ? 'Saving...' : 'Save Lecturer Assignment'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* ================================================================= */}
      {/* DEDICATED ASSIGN PROGRAM ASSISTANTS TO CLASS MODAL                */}
      {/* ================================================================= */}
      <Modal
        open={Boolean(assignPaTarget)}
        onClose={() => setAssignPaTarget(null)}
        title={assignPaTarget ? `Assign Program Assistants — ${assignPaTarget.code}` : 'Assign Program Assistants'}
        subtitle={assignPaTarget ? `${assignPaTarget.name} • ${assignPaTarget.programme_title}` : ''}
      >
        {assignPaTarget ? (
          <form onSubmit={handleSavePaAssignment} className="space-y-4">
            <p className="text-xs text-slate-600">
              Select the Program Assistant(s) authorized to register participants (single or bulk) into{' '}
              <strong>{assignPaTarget.name}</strong>.
            </p>

            {campusPasForAssign.length === 0 ? (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                No active Program Assistant accounts exist for {assignPaTarget.campus_name}. Create a Program Assistant
                account in <strong>Users &amp; Roles</strong> first.
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {campusPasForAssign.map((pa) => {
                  const checked = selectedPaIds.includes(pa.id);
                  return (
                    <label
                      key={pa.id}
                      className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                        checked
                          ? 'bg-sky-50 border-sky-700 shadow-2xs'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedPaIds((prev) =>
                            prev.includes(pa.id) ? prev.filter((id) => id !== pa.id) : [...prev, pa.id]
                          )
                        }
                        className="w-4 h-4 mt-1 accent-sky-700"
                      />
                      <div className="flex-1 min-w-0 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-bold text-slate-900 text-sm">{pa.full_name}</p>
                          <span className="font-mono text-[11px] text-slate-500">{pa.staff_number || ''}</span>
                        </div>
                        <p className="text-slate-600 mt-0.5">{pa.designation || 'Program Assistant'} • {pa.department || pa.email}</p>
                        {pa.assigned_pa_classes && pa.assigned_pa_classes.length > 0 ? (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {pa.assigned_pa_classes.map((c) => (
                              <span key={c.class_id} className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-900 font-mono text-[10px]">
                                {c.class_code}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button type="button" onClick={() => setAssignPaTarget(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-sky-700 text-white text-sm font-bold hover:bg-sky-800 disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" /> {busy ? 'Saving...' : 'Save PA Assignment'}
              </button>
            </div>
          </form>
        ) : null}
      </Modal>

      {/* ================================================================= */}
      {/* CLASS ROSTER & PARTICIPANT ENROLMENT MODAL                        */}
      {/* ================================================================= */}
      <Modal
        open={Boolean(rosterTarget)}
        onClose={() => setRosterTarget(null)}
        maxWidth="max-w-3xl"
        title={rosterTarget ? `Class Roster — ${rosterTarget.code}` : 'Class Roster'}
        subtitle={rosterTarget ? `${rosterTarget.name} • ${rosterTarget.programme_title}` : ''}
      >
        {rosterTarget ? (
          <div className="space-y-5">
            {/* Assigned Staff Strip */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-slate-700">Assigned Program Assistant(s): </span>
                  {(rosterTarget.assigned_program_assistants || []).length > 0 ? (
                    (rosterTarget.assigned_program_assistants || []).map((p) => p.full_name).join(', ')
                  ) : (
                    <span className="text-amber-700 font-semibold">None assigned yet</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = rosterTarget;
                    setRosterTarget(null);
                    openAssignPas(target);
                  }}
                  className="text-xs font-bold text-sky-700 hover:underline"
                >
                  Change PAs →
                </button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                <div>
                  <span className="font-bold text-slate-700">Approving Lecturer(s): </span>
                  {rosterTarget.assigned_lecturers.length > 0 ? (
                    rosterTarget.assigned_lecturers.map((l) => l.full_name).join(', ')
                  ) : (
                    <span className="text-amber-700 font-semibold">None assigned yet</span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = rosterTarget;
                    setRosterTarget(null);
                    openAssignLecturers(target);
                  }}
                  className="text-xs font-bold text-[#0E5528] hover:underline"
                >
                  Change Lecturers →
                </button>
              </div>
            </div>

            {/* Quick Assign Existing Participant into this Class */}
            <form onSubmit={handleAssignParticipantToClass} className="p-3.5 rounded-xl bg-[#E6F4EC]/70 border border-[#CBE7D6] flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
              <select
                value={enrolToAddId}
                onChange={(e) => setEnrolToAddId(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
              >
                <option value="">Select a registered participant to assign/move into {rosterTarget.code}...</option>
                {eligibleEnrolmentsToAdd.map((p) => (
                  <option key={p.enrolment_id} value={p.enrolment_id}>
                    {p.registration_number} — {p.full_name} ({p.class_code ? `Currently: ${p.class_code}` : p.programme_code})
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy || !enrolToAddId}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36] disabled:opacity-50 shrink-0"
              >
                <UserPlus className="w-3.5 h-3.5" /> Assign to Class
              </button>
            </form>

            {/* Current Participants Table */}
            {rosterLoading ? (
              <div className="p-6 text-center text-sm text-slate-500">Loading class participants...</div>
            ) : rosterParticipants.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
                No participants are registered in this class yet.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5 text-left">Participant</th>
                      <th className="px-3.5 py-2.5 text-left">Academic Clearance</th>
                      <th className="px-3.5 py-2.5 text-left">Workflow Status</th>
                      <th className="px-3.5 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rosterParticipants.map((p) => (
                      <tr key={p.enrolment_id}>
                        <td className="px-3.5 py-2.5">
                          <p className="font-bold text-slate-900">{p.full_name}</p>
                          <p className="font-mono text-[#0E5528]">{p.registration_number}</p>
                        </td>
                        <td className="px-3.5 py-2.5"><StatusBadge status={p.academic_status} /></td>
                        <td className="px-3.5 py-2.5"><StatusBadge status={p.workflow_status} /></td>
                        <td className="px-3.5 py-2.5 text-right">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleRemoveParticipantFromClass(p.enrolment_id)}
                            className="text-rose-700 font-semibold hover:underline"
                          >
                            Remove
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
      </Modal>
    </div>
  );
}
