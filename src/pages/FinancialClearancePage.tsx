import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, CreditCard, Download, Plus, Receipt, Search, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatKes } from '../lib/constants';
import { AlertBanner, Modal, PageHeader, StatusBadge } from '../components/ui';
import type { FinancialClearanceItem } from '../types';

const PAYMENT_METHODS = ['eCitizen', 'MPesa', 'Bank Transfer', 'EFT', 'Cheque', 'Institutional Voucher', 'Cash Receipt'];

export function FinancialClearancePage() {
  const [records, setRecords] = useState<FinancialClearanceItem[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [activeRecord, setActiveRecord] = useState<FinancialClearanceItem | null>(null);
  const [feeInput, setFeeInput] = useState('');
  const [payForm, setPayForm] = useState({
    payment_reference: '',
    payment_date: new Date().toISOString().slice(0, 10),
    amount_paid: '',
    payment_method: 'eCitizen',
    remarks: '',
  });
  const [decisionComments, setDecisionComments] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await api.getFinancialClearances({
        search: search || undefined,
        status: statusFilter || undefined,
      });
      setRecords(list);
      if (activeRecord) {
        const refreshed = list.find((r) => r.enrolment_id === activeRecord.enrolment_id);
        if (refreshed) setActiveRecord(refreshed);
      }
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    load();
  }, [load]);

  function openLedger(r: FinancialClearanceItem) {
    setActiveRecord(r);
    setFeeInput(String(r.total_programme_fees));
    setDecisionComments(r.comments || '');
    setPayForm({
      payment_reference: '',
      payment_date: new Date().toISOString().slice(0, 10),
      amount_paid: r.outstanding_balance > 0 ? String(r.outstanding_balance) : '',
      payment_method: 'eCitizen',
      remarks: '',
    });
  }

  async function handleUpdateFees() {
    if (!activeRecord) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.updateProgrammeFees(activeRecord.enrolment_id, Number(feeInput));
      setFeedback({ type: 'success', text: 'Programme total fees updated and balance recalculated.' });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update fees.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRecord) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.recordPayment(activeRecord.enrolment_id, {
        payment_reference: payForm.payment_reference,
        payment_date: payForm.payment_date,
        amount_paid: Number(payForm.amount_paid),
        payment_method: payForm.payment_method,
        remarks: payForm.remarks,
      });
      setFeedback({ type: 'success', text: `Payment ${payForm.payment_reference.toUpperCase()} recorded and balance updated.` });
      setPayForm({
        payment_reference: '',
        payment_date: new Date().toISOString().slice(0, 10),
        amount_paid: '',
        payment_method: 'eCitizen',
        remarks: '',
      });
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Payment recording failed.' });
    } finally {
      setBusy(false);
    }
  }

  async function handleClearanceDecision(decision: 'Approved' | 'Rejected') {
    if (!activeRecord) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api.decideFinancialClearance(activeRecord.enrolment_id, {
        status: decision,
        comments: decisionComments,
      });
      setFeedback({
        type: 'success',
        text: `Financial clearance ${decision.toLowerCase()} for ${activeRecord.full_name}.`,
      });
      setActiveRecord(null);
      await load();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Financial clearance update failed.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Financial Clearance & Payments"
        badge="Step 3 • Finance Portal"
        subtitle="Set programme fees, record payments, automatically calculate outstanding balances, and approve financial clearance."
        actions={
          <a
            href={api.getFinancialCsvUrl()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="w-4 h-4" /> Financial Clearance Report (CSV)
          </a>
        }
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by participant name, registration number, or programme..."
            className="w-full pl-10 pr-4 py-2 rounded-lg border border-slate-300 text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3.5 py-2 rounded-lg border border-slate-300 text-sm bg-white"
        >
          <option value="">All Financial Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Partially Paid">Partially Paid</option>
          <option value="Fully Paid">Fully Paid</option>
          <option value="Approved">Approved</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading financial records...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3 text-left">Participant</th>
                  <th className="px-4 py-3 text-left">Programme</th>
                  <th className="px-4 py-3 text-right">Programme Fees</th>
                  <th className="px-4 py-3 text-right">Amount Paid</th>
                  <th className="px-4 py-3 text-right">Outstanding Balance</th>
                  <th className="px-4 py-3 text-left">Clearance Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {records.map((r) => (
                  <tr key={r.enrolment_id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3.5">
                      <p className="font-bold text-slate-900">{r.full_name}</p>
                      <p className="text-xs font-mono text-[#0E5528]">{r.registration_number}</p>
                      <p className="text-xs text-slate-500">{r.transactions.length} payment(s) recorded</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-slate-800">{r.programme_title}</p>
                      <p className="text-xs text-slate-500">Academic: {r.academic_status}</p>
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs">{formatKes(r.total_programme_fees)}</td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs text-emerald-700 font-semibold">{formatKes(r.total_amount_paid)}</td>
                    <td className={`px-4 py-3.5 text-right font-mono text-xs font-bold ${r.outstanding_balance > 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                      {formatKes(r.outstanding_balance)}
                    </td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={r.clearance_status} />
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {r.meets_requirement ? 'Meets policy threshold' : `Min ${r.min_payment_percentage}% required`}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-right">
                      <button
                        type="button"
                        onClick={() => openLedger(r)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-semibold hover:bg-[#156E36]"
                      >
                        <CreditCard className="w-3.5 h-3.5" /> Payments & Clear
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Payment & Financial Clearance Modal */}
      <Modal
        open={Boolean(activeRecord)}
        onClose={() => setActiveRecord(null)}
        maxWidth="max-w-3xl"
        title="Participant Financial Ledger & Clearance"
        subtitle={activeRecord ? `${activeRecord.full_name} (${activeRecord.registration_number}) • ${activeRecord.programme_title}` : ''}
      >
        {activeRecord ? (
          <div className="space-y-6">
            {/* Live Auto-Computed Balance Card */}
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <p className="text-[11px] font-bold uppercase text-slate-500">Total Programme Fees</p>
                <p className="text-lg font-extrabold text-slate-900 mt-1">{formatKes(activeRecord.total_programme_fees)}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200">
                <p className="text-[11px] font-bold uppercase text-emerald-700">Total Amount Paid</p>
                <p className="text-lg font-extrabold text-emerald-900 mt-1">{formatKes(activeRecord.total_amount_paid)}</p>
              </div>
              <div className={`p-3.5 rounded-xl border ${activeRecord.outstanding_balance > 0 ? 'bg-rose-50 border-rose-200' : 'bg-emerald-50 border-emerald-200'}`}>
                <p className="text-[11px] font-bold uppercase text-slate-600">Outstanding Balance</p>
                <p className={`text-lg font-extrabold mt-1 ${activeRecord.outstanding_balance > 0 ? 'text-rose-800' : 'text-emerald-800'}`}>
                  {formatKes(activeRecord.outstanding_balance)}
                </p>
              </div>
            </div>

            {/* Update Total Programme Fees */}
            <div className="p-4 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Adjust Total Programme Fees (KES)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={feeInput}
                  onChange={(e) => setFeeInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleUpdateFees}
                className="px-4 py-2 rounded-lg border border-[#0E5528] text-[#0E5528] text-xs font-bold hover:bg-[#0E5528]/5"
              >
                Update Fee Total
              </button>
            </div>

            {/* Record Payment Transaction */}
            <form onSubmit={handleRecordPayment} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#0E5528] flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> Record New Payment Transaction
              </h3>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Reference No. *</label>
                  <input
                    type="text"
                    required
                    value={payForm.payment_reference}
                    onChange={(e) => setPayForm({ ...payForm, payment_reference: e.target.value })}
                    placeholder="e.g. ECIT-2026-99412"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Amount Paid (KES) *</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={payForm.amount_paid}
                    onChange={(e) => setPayForm({ ...payForm, amount_paid: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Date *</label>
                  <input
                    type="date"
                    required
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm({ ...payForm, payment_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Payment Method *</label>
                  <select
                    value={payForm.payment_method}
                    onChange={(e) => setPayForm({ ...payForm, payment_method: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>{m}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Additional Remarks</label>
                <input
                  type="text"
                  value={payForm.remarks}
                  onChange={(e) => setPayForm({ ...payForm, remarks: e.target.value })}
                  placeholder="Receipt verification notes..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#156E36]"
                >
                  Record Payment & Recalculate Balance
                </button>
              </div>
            </form>

            {/* Payment History */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2 flex items-center gap-1.5">
                <Receipt className="w-4 h-4" /> Payment History ({activeRecord.transactions.length})
              </h3>
              {activeRecord.transactions.length === 0 ? (
                <p className="text-xs text-slate-500 p-3 bg-slate-50 rounded-lg">No payments recorded yet.</p>
              ) : (
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 text-xs">
                  {activeRecord.transactions.map((tx) => (
                    <div key={tx.id} className="p-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-mono font-bold text-[#0E5528]">{tx.payment_reference}</p>
                        <p className="text-slate-500">{tx.payment_method} • {formatDate(tx.payment_date)} {tx.remarks ? `• ${tx.remarks}` : ''}</p>
                      </div>
                      <span className="font-mono font-bold text-emerald-700">{formatKes(tx.amount_paid)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Financial Clearance Approval / Rejection */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div>
                <label className="block text-xs font-semibold uppercase text-slate-700 mb-1">
                  Finance Officer Clearance Remarks (Mandatory if rejecting)
                </label>
                <textarea
                  rows={2}
                  value={decisionComments}
                  onChange={(e) => setDecisionComments(e.target.value)}
                  placeholder="Enter clearance approval or rejection remarks..."
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              {!activeRecord.meets_requirement ? (
                <p className="text-xs text-rose-700 font-medium">
                  Approval disabled: Institutional policy requires at least {activeRecord.min_payment_percentage}% fee
                  settlement (Outstanding: {formatKes(activeRecord.outstanding_balance)}).
                </p>
              ) : null}
              <div className="flex flex-wrap justify-end gap-2">
                <button type="button" onClick={() => setActiveRecord(null)} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">
                  Close
                </button>
                <button
                  type="button"
                  disabled={busy || !decisionComments.trim()}
                  onClick={() => handleClearanceDecision('Rejected')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-rose-700 text-white text-sm font-semibold hover:bg-rose-800 disabled:opacity-50"
                >
                  <XCircle className="w-4 h-4" /> Reject Financial Clearance
                </button>
                <button
                  type="button"
                  disabled={busy || !activeRecord.meets_requirement}
                  onClick={() => handleClearanceDecision('Approved')}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-700 text-white text-sm font-semibold hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" /> Approve Financial Clearance
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
