import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit3, GraduationCap, Shield, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { ROLE_META } from '../lib/constants';
import { AlertBanner, Modal, PageHeader } from '../components/ui';
import type { Campus, Programme, RoleCode } from '../types';

interface UserRow {
  id: string;
  email: string;
  full_name: string;
  phone?: string;
  staff_number?: string;
  campus_id: string;
  campus_name?: string;
  designation?: string;
  department?: string;
  is_active: number | boolean;
  role_code: string;
  role_name: string;
  assigned_programmes: Array<{ programme_id: string; programme_code: string; programme_title: string }>;
  assigned_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
  assigned_pa_classes?: Array<{ class_id: string; class_code: string; class_name: string; programme_code: string }>;
}

export function UserRoleManagementPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [programmes, setProgrammes] = useState<Programme[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<UserRow | null>(null);

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    password: '',
    phone: '',
    staff_number: '',
    designation: '',
    department: '',
    campus_id: '',
    role_code: 'lecturer',
    is_active: true,
    programme_ids: [] as string[],
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uRes, camps, progs] = await Promise.all([api.getUsers(), api.getCampuses(), api.getProgrammes()]);
      setUsers(uRes.users);
      setRoles(uRes.roles);
      setCampuses(camps);
      setProgrammes(progs);
      if (camps.length > 0 && !form.campus_id) {
        setForm((prev) => ({ ...prev, campus_id: camps[0].id }));
      }
    } finally {
      setLoading(false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  function openEditModal(u: UserRow) {
    setEditing(u);
    setForm({
      full_name: u.full_name,
      email: u.email,
      password: '',
      phone: u.phone || '',
      staff_number: u.staff_number || '',
      designation: u.designation || '',
      department: u.department || '',
      campus_id: u.campus_id,
      role_code: u.role_code || 'participant',
      is_active: Boolean(u.is_active),
      programme_ids: u.assigned_programmes.map((p) => p.programme_id),
    });
  }

  function toggleProgramme(pid: string) {
    setForm((prev) => ({
      ...prev,
      programme_ids: prev.programme_ids.includes(pid)
        ? prev.programme_ids.filter((x) => x !== pid)
        : [...prev.programme_ids, pid],
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editing) {
        await api.updateUser(editing.id, {
          full_name: form.full_name,
          phone: form.phone,
          designation: form.designation,
          department: form.department,
          campus_id: form.campus_id,
          role_code: form.role_code,
          is_active: form.is_active,
          programme_ids: form.role_code === 'lecturer' ? form.programme_ids : [],
        });
        setFeedback({ type: 'success', text: `Updated user account and role for ${form.full_name}.` });
        setEditing(null);
      } else {
        await api.createUser(form);
        setFeedback({ type: 'success', text: `Provisioned new ${form.role_code} account for ${form.full_name}.` });
        setCreateOpen(false);
      }
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Operation failed.' });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="User & Role Management"
        badge="RBAC & Campus Scoping"
        subtitle="Provision staff accounts, assign campus-scoped roles, manage Lecturer programme assignments, and control account status."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link
              to="/admin/classes"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#0E5528] bg-[#E6F4EC] text-[#0E5528] text-sm font-semibold hover:bg-[#0E5528] hover:text-white transition-colors"
            >
              <GraduationCap className="w-4 h-4" /> Manage Class Assignments
            </Link>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setForm({
                  full_name: '',
                  email: '',
                  password: '',
                  phone: '',
                  staff_number: '',
                  designation: '',
                  department: '',
                  campus_id: campuses[0]?.id || '',
                  role_code: 'lecturer',
                  is_active: true,
                  programme_ids: [],
                });
                setCreateOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <UserPlus className="w-4 h-4" /> Create Staff / User Account
            </button>
          </div>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading directory...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">User & Staff ID</th>
                  <th className="px-4 py-3 text-left">Role</th>
                  <th className="px-4 py-3 text-left">Campus & Department</th>
                  <th className="px-4 py-3 text-left">Assigned Classes & Programmes</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-slate-900">{u.full_name}</p>
                      <p className="text-xs text-slate-500">{u.email}</p>
                      {u.staff_number ? <p className="text-[11px] font-mono text-slate-400">{u.staff_number}</p> : null}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-bold ${ROLE_META[u.role_code as RoleCode]?.badgeClass || 'bg-slate-100 text-slate-700'}`}>
                        <Shield className="w-3 h-3" /> {u.role_name || u.role_code}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      <p className="font-semibold text-slate-800">{u.campus_name || '—'}</p>
                      <p className="text-slate-500">{u.designation || u.department || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {u.assigned_classes && u.assigned_classes.length > 0 ? (
                        <div className="space-y-1">
                          <div className="flex flex-wrap gap-1">
                            {u.assigned_classes.map((c) => (
                              <span key={c.class_id} className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-[#0E5528] font-mono text-[11px] font-bold">
                                {c.class_code}
                              </span>
                            ))}
                          </div>
                          {u.assigned_programmes.length > 0 ? (
                            <p className="text-[10px] text-slate-500">
                              Programmes: {u.assigned_programmes.map((p) => p.programme_code).join(', ')}
                            </p>
                          ) : null}
                        </div>
                      ) : u.assigned_pa_classes && u.assigned_pa_classes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {u.assigned_pa_classes.map((c) => (
                            <span key={c.class_id} className="px-2 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-900 font-mono text-[11px] font-bold">
                              PA: {c.class_code}
                            </span>
                          ))}
                        </div>
                      ) : u.assigned_programmes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {u.assigned_programmes.map((p) => (
                            <span key={p.programme_id} className="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono text-[11px]">
                              {p.programme_code}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${u.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
                        {u.is_active ? 'Active' : 'Suspended'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => openEditModal(u)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit Role
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <Modal
        open={createOpen || Boolean(editing)}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
        title={editing ? `Edit User: ${editing.full_name}` : 'Create New User Account'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
              <input type="text" required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email *</label>
              <input type="email" required disabled={Boolean(editing)} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm disabled:bg-slate-50" />
            </div>
            {!editing ? (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Password *</label>
                <input type="password" required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
            ) : null}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Role *</label>
              <select value={form.role_code} onChange={(e) => setForm({ ...form, role_code: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
                {roles.map((r) => (
                  <option key={r.code} value={r.code}>{r.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Assigned Campus *</label>
              <select value={form.campus_id} onChange={(e) => setForm({ ...form, campus_id: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Designation</label>
              <input type="text" value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Department</label>
              <input type="text" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
          </div>

          {form.role_code === 'lecturer' ? (
            <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2">
              <p className="text-xs font-bold text-indigo-900">Assign Programmes to this Lecturer (Strict Academic Clearance Scope):</p>
              <div className="grid sm:grid-cols-2 gap-2">
                {programmes.map((pr) => (
                  <label key={pr.id} className="flex items-center gap-2 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.programme_ids.includes(pr.id)}
                      onChange={() => toggleProgramme(pr.id)}
                      className="w-4 h-4 accent-[#0E5528]"
                    />
                    <span>{pr.code} — {pr.title}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : null}

          {editing ? (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="w-4 h-4 accent-[#0E5528]" />
              Account Active
            </label>
          ) : null}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => { setCreateOpen(false); setEditing(null); }} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
              Cancel
            </button>
            <button type="submit" className="px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold">
              {editing ? 'Save User Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
