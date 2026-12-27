import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, FileBadge2, Plus, Star } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, PageHeader } from '../components/ui';
import { CertificateVisualPreview } from '../components/CertificateVisualPreview';
import type { CertificateTemplate } from '../types';

export function CertificateTemplatesPage() {
  const [templates, setTemplates] = useState<CertificateTemplate[]>([]);
  const [selected, setSelected] = useState<CertificateTemplate | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [form, setForm] = useState({
    code: '',
    name: '',
    certificate_type: 'Certificate of Completion',
    header_title: 'KENYA SCHOOL OF GOVERNMENT',
    subtitle: 'Empowering the Public Service',
    body_template:
      'This is to certify that {{participant_name}} has successfully attended and fulfilled all institutional requirements for the {{programme_title}}.',
    border_style: 'classic-gold' as CertificateTemplate['border_style'],
    primary_color: '#0E5528',
    accent_color: '#C89B2B',
    show_qr_code: true,
    is_default: false,
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    const list = await api.getTemplates();
    setTemplates(list);
    if (!selected && list.length > 0 && !isNew) {
      selectTemplate(list[0]);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  function selectTemplate(t: CertificateTemplate) {
    setIsNew(false);
    setSelected(t);
    setForm({
      code: t.code,
      name: t.name,
      certificate_type: t.certificate_type,
      header_title: t.header_title,
      subtitle: t.subtitle,
      body_template: t.body_template,
      border_style: t.border_style,
      primary_color: t.primary_color,
      accent_color: t.accent_color,
      show_qr_code: Boolean(t.show_qr_code),
      is_default: Boolean(t.is_default),
    });
  }

  function startNew() {
    setIsNew(true);
    setSelected(null);
    setForm({
      code: `KSG-EMB-TPL-${String(templates.length + 1).padStart(2, '0')}`,
      name: 'New Official KSG Template',
      certificate_type: 'Certificate of Completion',
      header_title: 'KENYA SCHOOL OF GOVERNMENT',
      subtitle: 'Empowering the Public Service',
      body_template:
        'This is to certify that {{participant_name}} has successfully completed {{programme_title}} conducted at KSG Embu Campus.',
      border_style: 'classic-gold',
      primary_color: '#0E5528',
      accent_color: '#C89B2B',
      show_qr_code: true,
      is_default: false,
    });
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      if (isNew || !selected) {
        await api.createTemplate(form);
        setFeedback({ type: 'success', text: `Template "${form.name}" created successfully.` });
      } else {
        await api.updateTemplate(selected.id, form);
        setFeedback({ type: 'success', text: `Template "${form.name}" updated.` });
      }
      setIsNew(false);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Certificate Template Management"
        badge="ICT Design Console"
        subtitle="Configure print-ready Kenya School of Government official certificate designs, colours, branding, and QR verification layout."
        actions={
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
          >
            <Plus className="w-4 h-4" /> New Template
          </button>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="grid lg:grid-cols-12 gap-6">
        {/* Left: Template List */}
        <div className="lg:col-span-4 space-y-3">
          {templates.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTemplate(t)}
              className={`w-full text-left p-4 rounded-xl border transition-all ${
                selected?.id === t.id && !isNew
                  ? 'bg-[#0E5528] text-white border-[#0E5528] shadow-md'
                  : 'bg-white border-slate-200 hover:border-[#0E5528]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-mono opacity-80">{t.code}</span>
                {t.is_default ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#C89B2B] text-[#073116]">
                    <Star className="w-3 h-3" /> Default
                  </span>
                ) : null}
              </div>
              <p className="text-sm font-bold mt-1">{t.name}</p>
              <p className="text-xs opacity-75 mt-0.5">{t.certificate_type}</p>
              <div className="flex items-center gap-2 mt-2.5">
                <span className="w-4 h-4 rounded-full border border-white/40" style={{ backgroundColor: t.primary_color }} />
                <span className="w-4 h-4 rounded-full border border-white/40" style={{ backgroundColor: t.accent_color }} />
                <span className="text-[11px] opacity-75 capitalize">{t.border_style}</span>
              </div>
            </button>
          ))}
        </div>

        {/* Right: Editor & Live Official Preview */}
        <div className="lg:col-span-8 space-y-5">
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <h2 className="text-sm font-bold text-[#0E5528] mb-3 flex items-center gap-2">
              <FileBadge2 className="w-4 h-4" /> Live Official KSG Certificate Layout Preview
            </h2>
            <CertificateVisualPreview
              recipientName="AMINA HASSAN MOHAMED [DEMO]"
              programmeTitle="Strategic Leadership Development Programme (SLDP)"
              trainingDuration="6 Weeks (180 Contact Hours)"
              completionDate="2026-10-16"
              serialNumber="KSG-EMB-SLDP-2026-00001"
              certificateType={form.certificate_type}
              headerTitle={form.header_title}
              subtitle={form.subtitle}
              primaryColor={form.primary_color}
              accentColor={form.accent_color}
              showQrCode={form.show_qr_code}
              isSigned={true}
              directorName="Dr. Margaret Wanjiku Njoroge [DEMO]"
              directorDesignation="Director, KSG Embu Campus"
              approvedAt="2026-10-18"
            />
          </div>

          <form onSubmit={handleSave} className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-[#0E5528]">
              {isNew ? 'Create New Certificate Template' : `Edit Template: ${selected?.name || ''}`}
            </h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Code *</label>
                <input
                  type="text"
                  required
                  disabled={!isNew}
                  value={form.code}
                  onChange={(e) => setForm({ ...form, code: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase disabled:bg-slate-50"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Name *</label>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Certificate Type Heading</label>
                <input
                  type="text"
                  required
                  value={form.certificate_type}
                  onChange={(e) => setForm({ ...form, certificate_type: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Border Style</label>
                <select
                  value={form.border_style}
                  onChange={(e) => setForm({ ...form, border_style: e.target.value as CertificateTemplate['border_style'] })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="classic-gold">Classic Gold & Navy</option>
                  <option value="executive-navy">Executive Navy & Emerald</option>
                  <option value="heritage-emblem">Heritage Institutional Emblem</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Institution Header Title</label>
                <input
                  type="text"
                  value={form.header_title}
                  onChange={(e) => setForm({ ...form, header_title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Institutional Tagline</label>
                <input
                  type="text"
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="flex items-center gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Primary Colour</label>
                  <input
                    type="color"
                    value={form.primary_color}
                    onChange={(e) => setForm({ ...form, primary_color: e.target.value })}
                    className="h-9 w-16 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Accent Colour</label>
                  <input
                    type="color"
                    value={form.accent_color}
                    onChange={(e) => setForm({ ...form, accent_color: e.target.value })}
                    className="h-9 w-16 rounded border border-slate-300 cursor-pointer"
                  />
                </div>
              </div>
              <div className="flex flex-col justify-center gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.show_qr_code}
                    onChange={(e) => setForm({ ...form, show_qr_code: e.target.checked })}
                    className="w-4 h-4 accent-[#0E5528]"
                  />
                  Embed Public Verification QR Code
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.is_default}
                    onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                    className="w-4 h-4 accent-[#0E5528]"
                  />
                  Set as Default Campus Template
                </label>
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-100">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36]"
              >
                <CheckCircle2 className="w-4 h-4" /> {saving ? 'Saving...' : isNew ? 'Create Template' : 'Save Template Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
