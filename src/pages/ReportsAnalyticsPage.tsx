import React, { useCallback, useEffect, useState } from 'react';
import { BarChart3, Download, Filter } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { api } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, formatKes } from '../lib/constants';
import { PageHeader, StatusBadge } from '../components/ui';
import type { Campus, DashboardSummary } from '../types';

const CHART_COLORS = ['#0E5528', '#1565B8', '#4A1C6B', '#DF6D09', '#059678', '#C89B2B', '#0D2D52', '#B42318'];

export function ReportsAnalyticsPage() {
  const { hasRole } = useAuth();
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [journeys, setJourneys] = useState<Array<Record<string, unknown>>>([]);
  const [verStats, setVerStats] = useState<Array<{ verification_result: string; count: number }>>([]);
  const [campusId, setCampusId] = useState('all');
  const [fromDate, setFromDate] = useState('2026-01-01');
  const [toDate, setToDate] = useState('2026-12-31');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getCampuses().then(setCampuses).catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const cid = campusId === 'all' ? undefined : campusId;
      const [sum, rep] = await Promise.all([
        api.getDashboardSummary(cid),
        api.getAnalyticsReport({ campus_id: cid, from: fromDate, to: toDate }),
      ]);
      setSummary(sum);
      setJourneys(rep.journeys);
      setVerStats(rep.verification_stats);
    } finally {
      setLoading(false);
    }
  }, [campusId, fromDate, toDate]);

  useEffect(() => {
    load();
  }, [load]);

  function exportJourneyCsv() {
    const headers = ['Reg No', 'Full Name', 'Programme', 'Campus', 'Completion Date', 'Academic', 'Financial', 'Workflow Status', 'Certificate Serial'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [
      headers.join(','),
      ...journeys.map((j) =>
        [j.registration_number, j.full_name, j.programme_title, j.campus_name, j.training_completion_date, j.academic_status, j.financial_status, j.workflow_status, j.serial_number || ''].map(esc).join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `KSG-Certificate-Journey-Report-${fromDate}-to-${toDate}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Institutional Analytics"
        badge="Date-Based & Campus Reporting"
        subtitle="Programme-based certification rates, campus performance metrics, public verification telemetry, and end-to-end participant journey exports."
        actions={
          <>
            {hasRole('admin', 'finance', 'director') ? (
              <a
                href={api.getFinancialCsvUrl(campusId === 'all' ? undefined : campusId)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <Download className="w-4 h-4" /> Financial CSV
              </a>
            ) : null}
            <button
              type="button"
              onClick={exportJourneyCsv}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36]"
            >
              <Download className="w-4 h-4" /> Export Journey Report CSV
            </button>
          </>
        }
      />

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-4">
        <div className="flex items-center gap-2 text-xs font-bold text-[#0E5528] pb-2">
          <Filter className="w-4 h-4" /> Report Filters:
        </div>
        {hasRole('admin') ? (
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">Campus</label>
            <select
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              className="px-3 py-2 rounded-lg border border-slate-300 text-xs bg-white"
            >
              <option value="all">All Campuses</option>
              {campuses.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
        ) : null}
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Completion From</label>
          <input
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">Completion To</label>
          <input
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 text-xs"
          />
        </div>
      </div>

      {/* Charts */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-5">
          <h2 className="text-base font-bold text-[#0E5528] mb-2 flex items-center gap-2">
            <BarChart3 className="w-4 h-4" /> Certificate Workflow Status Distribution
          </h2>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={summary?.status_breakdown || []}
                  dataKey="count"
                  nameKey="status"
                  cx="50%"
                  cy="50%"
                  outerRadius={88}
                  label
                >
                  {(summary?.status_breakdown || []).map((_, idx) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-6 bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-[#0E5528]">Programme-Based Performance Breakdown</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2 text-left">Programme</th>
                  <th className="px-3 py-2 text-right">Enrolled</th>
                  <th className="px-3 py-2 text-right">Acad OK</th>
                  <th className="px-3 py-2 text-right">Fin OK</th>
                  <th className="px-3 py-2 text-right">Signed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(summary?.programme_stats || []).map((pr) => (
                  <tr key={pr.id}>
                    <td className="px-3 py-2.5 font-semibold text-slate-800">{pr.code} — {pr.title}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{pr.enrolled}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-sky-700">{pr.academic_approved}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-amber-700">{pr.financial_approved}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-700">{pr.certificates_signed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pt-3 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-700 mb-2">Public QR / Serial Verification Checks</p>
            <div className="flex flex-wrap gap-2">
              {verStats.length === 0 ? (
                <span className="text-xs text-slate-400">No verification queries logged yet.</span>
              ) : (
                verStats.map((v) => (
                  <span key={v.verification_result} className="px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700">
                    {v.verification_result}: <strong>{v.count}</strong>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Complete Certificate Processing Journey Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-[#0E5528]">Complete Certificate Processing Journey ({journeys.length} records)</h2>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Generating report...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Participant</th>
                  <th className="px-4 py-3 text-left">Programme & Completion</th>
                  <th className="px-4 py-3 text-left">Academic</th>
                  <th className="px-4 py-3 text-left">Financial</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3 text-left">Workflow Stage</th>
                  <th className="px-4 py-3 text-left">Serial Number</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {journeys.map((j, idx) => (
                  <tr key={String(j.enrolment_id || idx)} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-bold text-slate-900">{String(j.full_name)}</p>
                      <p className="font-mono text-slate-500">{String(j.registration_number)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-800">{String(j.programme_title)}</p>
                      <p className="text-slate-500">{formatDate(String(j.training_completion_date))}</p>
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={String(j.academic_status)} /></td>
                    <td className="px-4 py-3"><StatusBadge status={String(j.financial_status)} /></td>
                    <td className="px-4 py-3 text-right font-mono">{formatKes(Number(j.outstanding_balance ?? 0))}</td>
                    <td className="px-4 py-3"><StatusBadge status={String(j.workflow_status)} /></td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#0E5528]">{String(j.serial_number || '—')}</td>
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
