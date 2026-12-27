import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  BarChart3,
  BookOpen,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  Download,
  FileBadge2,
  GraduationCap,
  Sparkles,
  Users,
} from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { api } from '../lib/api';
import { formatDateTime, formatKes } from '../lib/constants';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { Campus, DashboardSummary } from '../types';

export function AdminDashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [selectedCampus, setSelectedCampus] = useState<string>('all');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getCampuses().then(setCampuses).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    api
      .getDashboardSummary(selectedCampus === 'all' ? undefined : selectedCampus)
      .then(setSummary)
      .finally(() => setLoading(false));
  }, [selectedCampus]);

  const k = summary?.kpis;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Main Administrative Dashboard"
        badge="Multi-Campus Oversight"
        subtitle="Centralized certificate lifecycle monitoring, clearance analytics, and institutional governance."
        actions={
          <>
            <select
              value={selectedCampus}
              onChange={(e) => setSelectedCampus(e.target.value)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm font-medium text-slate-700"
            >
              <option value="all">All KSG Campuses</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.is_pilot ? '(Pilot)' : ''}
                </option>
              ))}
            </select>
            <Link
              to="/admin/classes"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-[#0E5528] bg-[#E6F4EC] text-[#0E5528] text-sm font-semibold hover:bg-[#0E5528] hover:text-white transition-colors"
            >
              <GraduationCap className="w-4 h-4" /> Class Assignments
            </Link>
            <Link
              to="/reports"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <BarChart3 className="w-4 h-4" /> Full Reports
            </Link>
          </>
        }
      />

      {loading || !k ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 9 }).map((_, idx) => (
            <div key={idx} className="h-28 bg-white rounded-xl border border-slate-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          {/* All 9 Required Administrative Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <KpiCard label="Total Participants" value={k.total_participants} subtext="Registered across selected scope" icon={<Users className="w-5 h-5" />} tone="navy" />
            <KpiCard label="Registered Programmes" value={k.total_programmes} subtext="Active training programmes" icon={<BookOpen className="w-5 h-5" />} tone="sky" />
            <KpiCard label="Pending Academic Approvals" value={k.pending_academic_approvals} subtext="Awaiting Lecturer clearance" icon={<ClipboardCheck className="w-5 h-5" />} tone="amber" />
            <KpiCard label="Pending Financial Approvals" value={k.pending_financial_approvals} subtext="Awaiting Finance verification" icon={<CreditCard className="w-5 h-5" />} tone="amber" />
            <KpiCard label="Eligible for Certificates" value={k.eligible_for_certificates} subtext="Both clearances approved" icon={<Sparkles className="w-5 h-5" />} tone="green" />
            <KpiCard label="Certificates Generated" value={k.certificates_generated} subtext={`${k.certificates_draft} draft • ${k.certificates_rejected} rejected`} icon={<FileBadge2 className="w-5 h-5" />} tone="navy" />
            <KpiCard label="Awaiting Director Approval" value={k.certificates_awaiting_director} subtext="Pending digital signing" icon={<Clock className="w-5 h-5" />} tone="gold" />
            <KpiCard label="Certificates Approved" value={k.certificates_approved} subtext="Digitally signed & official" icon={<CheckCircle2 className="w-5 h-5" />} tone="green" />
            <KpiCard label="Certificates Downloaded" value={k.certificates_downloaded} subtext="Verified participant downloads" icon={<Download className="w-5 h-5" />} tone="sky" />
          </div>

          {summary.financial_summary ? (
            <div className="grid sm:grid-cols-3 gap-4 bg-[#0E5528] text-white rounded-xl p-5">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-300">Total Billed Programme Fees</p>
                <p className="text-xl font-bold mt-1">{formatKes(summary.financial_summary.total_fees)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-emerald-300">Total Collected</p>
                <p className="text-xl font-bold mt-1 text-emerald-300">{formatKes(summary.financial_summary.total_paid)}</p>
              </div>
              <div>
                <p className="text-xs uppercase tracking-wider text-amber-300">Total Outstanding Balance</p>
                <p className="text-xl font-bold mt-1 text-[#F5D03B]">{formatKes(summary.financial_summary.total_outstanding)}</p>
              </div>
            </div>
          ) : null}

          {/* Charts + Programme Breakdown */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-[#0E5528]">Programme Clearance & Certificate Statistics</h2>
                  <p className="text-xs text-slate-500">Enrolled vs Academic Approved vs Financial Approved vs Signed</p>
                </div>
              </div>
              <div className="h-72">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={summary.programme_stats} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="code" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="enrolled" name="Enrolled" fill="#1565B8" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="academic_approved" name="Academic OK" fill="#4A1C6B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="financial_approved" name="Finance OK" fill="#DF6D09" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="certificates_signed" name="Signed" fill="#0E5528" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-bold text-[#0E5528]">Multi-Campus Performance</h2>
                  <p className="text-xs text-slate-500">Embu Campus active pilot & expansion readiness</p>
                </div>
                <Link to="/admin/campuses" className="text-xs font-semibold text-[#0E5528] hover:underline">
                  Manage →
                </Link>
              </div>
              <div className="space-y-3">
                {summary.campus_stats.map((c) => (
                  <div key={c.id} className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-[#0E5528]" />
                        <span className="text-sm font-bold text-slate-900">{c.name}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          c.is_pilot
                            ? 'bg-emerald-100 text-emerald-800'
                            : c.is_active
                            ? 'bg-sky-100 text-sky-800'
                            : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {c.is_pilot ? 'Active Pilot' : c.is_active ? 'Active' : 'Planned Expansion'}
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-600">
                      <span>Participants: <strong className="text-slate-900">{c.participants}</strong></span>
                      <span>Programmes: <strong className="text-slate-900">{c.programmes}</strong></span>
                      <span>Signed: <strong className="text-emerald-700">{c.certificates_signed}</strong></span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Recent Director Approvals & Audit Activity */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-[#0E5528]">Recent Director Approval Activity</h2>
                <Link to="/certificates/history" className="text-xs font-semibold text-[#0E5528] hover:underline">View all →</Link>
              </div>
              {summary.recent_approvals.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No approval decisions recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {summary.recent_approvals.map((a) => (
                    <div key={a.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">{a.recipient_name}</p>
                        <p className="text-xs text-slate-500 truncate">{a.serial_number} • {a.programme_title}</p>
                        {a.comments ? <p className="text-xs text-slate-600 mt-0.5 italic">"{a.comments}"</p> : null}
                      </div>
                      <div className="text-right shrink-0">
                        <StatusBadge status={a.action === 'approved' ? 'Approved' : 'Rejected'} />
                        <p className="text-[11px] text-slate-400 mt-1">{formatDateTime(a.acted_at)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-[#0E5528]">Recent System Activity & Audit Trail</h2>
                <Link to="/admin/audit-logs" className="text-xs font-semibold text-[#0E5528] hover:underline">Full Audit Log →</Link>
              </div>
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {summary.recent_activity.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-[#0E5528]">{log.action}</span>
                      <p className="text-slate-600 mt-0.5">
                        By <strong>{log.actor_name || 'System'}</strong> ({log.actor_role}) on{' '}
                        <span className="font-mono">{log.entity_type}</span>
                      </p>
                    </div>
                    <span className="text-slate-400 shrink-0">{formatDateTime(log.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
