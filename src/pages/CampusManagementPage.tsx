import React, { useCallback, useEffect, useState } from 'react';
import { Building2, CheckCircle2, Edit3, Plus } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, Modal, PageHeader } from '../components/ui';
import type { Campus } from '../types';

export function CampusManagementPage() {
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Campus | null>(null);
  const [form, setForm] = useState({
    code: '',
    name: '',
    location: '',
    address: '',
    phone: '',
    email: '',
    director_name: '',
    director_designation: 'Director, Campus',
    min_payment_percentage: 100,
    is_active: true,
  });
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setCampuses(await api.getCampuses());
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function openNew() {
    setEditing(null);
    setForm({
      code: '',
      name: '',
      location: '',
      address: '',
      phone: '',
      email: '',
      director_name: '',
      director_designation: 'Director, Campus',
      min_payment_percentage: 100,
      is_active: true,
    });
    setOpen(true);
  }

  function openEdit(c: Campus) {
    setEditing(c);
    setForm({
      code: c.code,
      name: c.name,
      location: c.location,
      address: c.address || '',
      phone: c.phone || '',
      email: c.email || '',
      director_name: c.director_name || '',
      director_designation: c.director_designation || 'Director, Campus',
      min_payment_percentage: Number(c.min_payment_percentage ?? 100),
      is_active: Boolean(c.is_active),
    });
    setOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    try {
      if (editing) {
        await api.updateCampus(editing.id, form);
        setFeedback({ type: 'success', text: `Updated campus ${form.name}.` });
      } else {
        await api.createCampus(form);
        setFeedback({ type: 'success', text: `Added new KSG campus: ${form.name}.` });
      }
      setOpen(false);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Multi-Campus Management"
        badge="Embu Pilot + Centralized Expansion"
        subtitle="Embu Campus is active as the pilot implementation. Onboard additional KSG campuses directly from here without rebuilding the application."
        actions={
          <button
            type="button"
            onClick={openNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
          >
            <Plus className="w-4 h-4" /> Add New KSG Campus
          </button>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
        {campuses.map((c) => (
          <div key={c.id} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 rounded-lg bg-[#0E5528]/10 text-[#0E5528]">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-xs font-mono font-bold text-[#8E6710]">{c.code}</p>
                    <h3 className="text-base font-bold text-[#0E5528]">{c.name}</h3>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                    c.is_pilot
                      ? 'bg-emerald-100 text-emerald-800'
                      : c.is_active
                      ? 'bg-sky-100 text-sky-800'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {c.is_pilot ? 'Active Pilot' : c.is_active ? 'Active' : 'Inactive / Planned'}
                </span>
              </div>

              <div className="mt-4 space-y-1.5 text-xs text-slate-600">
                <p><strong>Location:</strong> {c.location}</p>
                <p><strong>Director:</strong> {c.director_name || '—'}</p>
                <p><strong>Email:</strong> {c.email || '—'}</p>
                <p><strong>Min Fee Clearance Policy:</strong> {c.min_payment_percentage}% paid</p>
              </div>
            </div>

            <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-400">{c.address || 'Kenya School of Government'}</span>
              <button
                type="button"
                onClick={() => openEdit(c)}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Edit3 className="w-3.5 h-3.5" /> Configure
              </button>
            </div>
          </div>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Configure ${editing.name}` : 'Add KSG Campus'}>
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Campus Code *</label>
              <input type="text" required disabled={Boolean(editing)} value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="KSG-NKR" className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase disabled:bg-slate-50" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Campus Name *</label>
              <input type="text" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="KSG Nakuru Campus" className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Location *</label>
              <input type="text" required value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Minimum Fee Clearance (%)</label>
              <input type="number" min={0} max={100} value={form.min_payment_percentage} onChange={(e) => setForm({ ...form, min_payment_percentage: Number(e.target.value) })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Campus Director Name</label>
              <input type="text" value={form.director_name} onChange={(e) => setForm({ ...form, director_name: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Director Designation</label>
              <input type="text" value={form.director_designation} onChange={(e) => setForm({ ...form, director_designation: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Phone</label>
              <input type="text" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} className="w-4 h-4 accent-[#0E5528]" />
            Campus Active & Accepting Certificate Operations
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button type="button" onClick={() => setOpen(false)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">Cancel</button>
            <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold">
              <CheckCircle2 className="w-4 h-4" /> Save Campus
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
