import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Banknote, CheckCircle2, Clock, CreditCard, Download, Wallet } from 'lucide-react';
import { api } from '../lib/api';
import { formatKes } from '../lib/constants';
import { KpiCard, PageHeader, StatusBadge } from '../components/ui';
import type { FinancialClearanceItem } from '../types';

export function FinanceDashboardPage() {
  const [records, setRecords] = useState<FinancialClearanceItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .getFinancialClearances()
      .then(setRecords)
      .finally(() => setLoading(false));
  }, []);

  const totalFees = records.reduce((s, r) => s + Number(r.total_programme_fees || 0), 0);
  const totalPaid = records.reduce((s, r) => s + Number(r.total_amount_paid || 0), 0);
  const totalBalance = records.reduce((s, r) => s + Number(r.outstanding_balance || 0), 0);
  const pendingApproval = records.filter((r) => !['Approved', 'Rejected'].includes(r.clearance_status));
  const approvedCount = records.filter((r) => r.clearance_status === 'Approved').length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Finance Department Dashboard"
        badge="Financial Clearance"
        subtitle="Manage participant programme fees, record payment receipts, monitor outstanding balances, and authorize financial clearance."
        actions={
          <>
            <a
              href={api.getFinancialCsvUrl()}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50"
            >
              <Download className="w-4 h-4" /> Export Financial CSV
            </a>
            <Link
              to="/financial-clearance"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              <CreditCard className="w-4 h-4" /> Manage Payments & Clearances ({pendingApproval.length})
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard label="Total Programme Fees" value={formatKes(totalFees)} subtext={`${records.length} billed enrolments`} icon={<Wallet className="w-5 h-5" />} tone="navy" />
        <KpiCard label="Total Collected" value={formatKes(totalPaid)} subtext="Verified payment transactions" icon={<Banknote className="w-5 h-5" />} tone="green" />
        <KpiCard label="Outstanding Balance" value={formatKes(totalBalance)} subtext="Total Fees − Amount Paid" icon={<Clock className="w-5 h-5" />} tone={totalBalance > 0 ? 'amber' : 'green'} />
        <KpiCard label="Financially Cleared" value={`${approvedCount} / ${records.length}`} subtext={`${pendingApproval.length} awaiting clearance`} icon={<CheckCircle2 className="w-5 h-5" />} tone="sky" />
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0E5528]">Participant Fee Ledger Summary</h2>
          <Link to="/financial-clearance" className="text-xs font-bold text-[#0E5528] hover:underline">Open Finance Console →</Link>
        </div>
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading financial records...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 text-left">Participant</th>
                  <th className="px-5 py-3 text-left">Programme</th>
                  <th className="px-5 py-3 text-right">Total Fees</th>
                  <th className="px-5 py-3 text-right">Amount Paid</th>
                  <th className="px-5 py-3 text-right">Balance</th>
                  <th className="px-5 py-3 text-left">Clearance Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.enrolment_id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <p className="font-semibold text-slate-900">{r.full_name}</p>
                      <p className="text-xs font-mono text-slate-500">{r.registration_number}</p>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{r.programme_title}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs">{formatKes(r.total_programme_fees)}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs text-emerald-700 font-semibold">{formatKes(r.total_amount_paid)}</td>
                    <td className="px-5 py-3 text-right font-mono text-xs font-bold text-rose-700">{formatKes(r.outstanding_balance)}</td>
                    <td className="px-5 py-3"><StatusBadge status={r.clearance_status} /></td>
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
