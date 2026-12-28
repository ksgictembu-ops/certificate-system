import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CreditCard,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTime } from '../lib/constants';
import { AlertBanner, KpiCard, PageHeader } from '../components/ui';

type SecurityStatusData = Awaited<ReturnType<typeof api.getSecurityStatus>>;
type IntegrityAuditData = Awaited<ReturnType<typeof api.runSecurityIntegrityAudit>>;

export function SystemSettingsPage() {
  const [tab, setTab] = useState<'security' | 'policy'>('security');
  const [minPayPct, setMinPayPct] = useState(100);
  const [allowVoucher, setAllowVoucher] = useState(true);
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [senderEmail, setSenderEmail] = useState('certificates@embu.ksg.ac.ke');
  const [signingInfo, setSigningInfo] = useState<{
    subject: string;
    fingerprint: string;
    algorithm: string;
    validFrom: string;
    validTo: string;
    isDemoCertificate: boolean;
  } | null>(null);

  const [secStatus, setSecStatus] = useState<SecurityStatusData | null>(null);
  const [integrityReport, setIntegrityReport] = useState<IntegrityAuditData | null>(null);
  const [lockdownReason, setLockdownReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [secBusy, setSecBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [settingsRes, securityRes] = await Promise.all([
      api.getSettings(),
      api.getSecurityStatus().catch(() => null),
    ]);
    const pay = settingsRes.settings.payment_policy?.setting_value;
    if (pay) {
      setMinPayPct(Number(pay.min_payment_percentage ?? 100));
      setAllowVoucher(Boolean(pay.allow_institutional_voucher ?? true));
    }
    const notif = settingsRes.settings.notifications?.setting_value;
    if (notif) {
      setEmailEnabled(Boolean(notif.email_enabled ?? true));
      setSmsEnabled(Boolean(notif.sms_enabled ?? false));
      setSenderEmail(String(notif.sender_email || 'certificates@embu.ksg.ac.ke'));
    }
    setSigningInfo(settingsRes.signing_identity);
    if (securityRes) setSecStatus(securityRes);
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleSaveAll(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await Promise.all([
        api.updateSetting('payment_policy', {
          min_payment_percentage: minPayPct,
          allow_institutional_voucher: allowVoucher,
          require_reference_number: true,
        }),
        api.updateSetting('notifications', {
          email_enabled: emailEnabled,
          sms_enabled: smsEnabled,
          sender_email: senderEmail,
        }),
      ]);
      setFeedback({ type: 'success', text: 'Institutional system settings saved and applied immediately.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleLockdown(enable: boolean) {
    setSecBusy(true);
    setFeedback(null);
    try {
      await api.toggleSecurityLockdown(enable, lockdownReason || undefined);
      setFeedback({
        type: 'success',
        text: enable
          ? 'EMERGENCY LOCKDOWN ACTIVATED: Signing, generation, and user mutations are frozen. Public QR verification remains online.'
          : 'Emergency Lockdown lifted. Normal certificate processing operations have resumed.',
      });
      setLockdownReason('');
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Lockdown update failed.' });
    } finally {
      setSecBusy(false);
    }
  }

  async function handleRevokeAllSessions() {
    setSecBusy(true);
    setFeedback(null);
    try {
      const resp = await api.revokeAllSessionsGlobally();
      setFeedback({
        type: 'success',
        text: `Global Session Epoch rotated to v${resp.session_epoch}. Every active user session across all devices/instances has been immediately revoked (your Admin session was refreshed).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Session revocation failed.' });
    } finally {
      setSecBusy(false);
    }
  }

  async function handleIntegrityCheck() {
    setSecBusy(true);
    setFeedback(null);
    try {
      const report = await api.runSecurityIntegrityAudit();
      setIntegrityReport(report);
      const ok = report.audit_integrity.chain_valid && report.certificates_integrity.tampered_or_invalid === 0;
      setFeedback({
        type: ok ? 'success' : 'error',
        text: ok
          ? `Cryptographic Integrity PASSED: ${report.audit_integrity.checked_entries} hash-chained audit logs & ${report.certificates_integrity.verified}/${report.certificates_integrity.total_signed} signed certificates verified unaltered.`
          : `INTEGRITY ALERT: Detected ${report.audit_integrity.broken_entries} broken audit chain entries and ${report.certificates_integrity.tampered_or_invalid} invalid certificates!`,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Integrity audit failed.' });
    } finally {
      setSecBusy(false);
    }
  }

  async function handleUnblockIp(ip: string) {
    setSecBusy(true);
    try {
      await api.unblockSecurityIp(ip);
      setFeedback({ type: 'success', text: `Removed IP ${ip} from quarantine blocklist.` });
      await loadAll();
    } finally {
      setSecBusy(false);
    }
  }

  async function handleUnlockUser(userId: string, email: string) {
    setSecBusy(true);
    try {
      await api.unlockSecurityUser(userId);
      setFeedback({ type: 'success', text: `Unlocked and restored account ${email}.` });
      await loadAll();
    } finally {
      setSecBusy(false);
    }
  }

  const lockdownOn = Boolean(secStatus?.defense_state.lockdown_enabled);

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings & Security Defense Center"
        badge="Self-Protection • High-Scale Shield"
        subtitle="Manage active intrusion defense, breach containment (Emergency Lockdown & Global Session Revocation), tamper-evident integrity checks, and institutional settings."
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setTab('security')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            tab === 'security' ? 'bg-[#0E5528] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <ShieldCheck className="w-4 h-4" /> Security & Self-Defense Center
        </button>
        <button
          type="button"
          onClick={() => setTab('policy')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold transition-colors ${
            tab === 'policy' ? 'bg-[#0E5528] text-white' : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <CreditCard className="w-4 h-4" /> Policy, Notifications & X.509 Certificate
        </button>
      </div>

      {tab === 'security' ? (
        <div className="space-y-6">
          {/* Active Defense Status Banner */}
          <div
            className={`rounded-2xl p-5 text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
              lockdownOn
                ? 'bg-gradient-to-r from-rose-800 to-rose-700 border-2 border-rose-400'
                : 'bg-gradient-to-r from-[#0A4320] to-[#156E36]'
            }`}
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#F5D03B]">
                {lockdownOn ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
                {lockdownOn ? 'EMERGENCY SELF-DEFENSE LOCKDOWN ACTIVE' : 'AUTOMATED INTRUSION DEFENSE & SELF-PROTECTION ACTIVE'}
              </div>
              <p className="text-sm font-semibold">
                {lockdownOn
                  ? secStatus?.defense_state.lockdown_reason || 'High-privilege writes & digital signing are frozen. Public QR verification remains online.'
                  : 'Vercel Edge DDoS Shield + App-Layer WAF (SQLi/XSS/Traversal) + Brute-Force Lockout + Auto IP Quarantine + Auto Breach Containment + SHA-256 Hash-Chained Audit Ledger.'}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <button
                type="button"
                disabled={secBusy}
                onClick={handleIntegrityCheck}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white/15 border border-white/30 text-white text-xs font-bold hover:bg-white/25"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Run Cryptographic Audit
              </button>
              <button
                type="button"
                disabled={secBusy}
                onClick={handleRevokeAllSessions}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#C89B2B] text-[#073116] text-xs font-bold hover:bg-[#D4A534]"
              >
                <KeyRound className="w-3.5 h-3.5" /> Revoke All Sessions Globally
              </button>
            </div>
          </div>

          {/* SOC KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <KpiCard
              label="Quarantined IPs"
              value={secStatus?.blocked_ips.length ?? 0}
              subtext="Auto-banned attack sources"
              icon={<ShieldAlert className="w-5 h-5" />}
              tone={(secStatus?.blocked_ips.length ?? 0) > 0 ? 'rose' : 'green'}
            />
            <KpiCard
              label="Locked / Contained Accounts"
              value={secStatus?.locked_accounts.length ?? 0}
              subtext="Brute-force or breach-contained"
              icon={<Lock className="w-5 h-5" />}
              tone={(secStatus?.locked_accounts.length ?? 0) > 0 ? 'amber' : 'green'}
            />
            <KpiCard
              label="Audit Chain Integrity"
              value={secStatus?.audit_integrity.chain_valid ? 'VERIFIED' : 'ALERT'}
              subtext={`${secStatus?.audit_integrity.checked_entries ?? 0} SHA-256 chained logs`}
              icon={<ShieldCheck className="w-5 h-5" />}
              tone={secStatus?.audit_integrity.chain_valid ? 'green' : 'rose'}
            />
            <KpiCard
              label="Global Session Epoch"
              value={`v${secStatus?.defense_state.session_epoch ?? 1}`}
              subtext="Stateless HMAC-SHA256 rotation"
              icon={<KeyRound className="w-5 h-5" />}
              tone="navy"
            />
          </div>

          {/* Integrity Audit Details */}
          {integrityReport ? (
            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-2 text-xs">
              <h3 className="text-sm font-bold text-[#0E5528] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700" /> Latest Cryptographic Self-Audit ({formatDateTime(integrityReport.checked_at)})
              </h3>
              <div className="grid sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="font-bold text-slate-800">Audit Trail SHA-256 Hash Chain</p>
                  <p className="mt-1 text-slate-600">
                    Status:{' '}
                    <strong className={integrityReport.audit_integrity.chain_valid ? 'text-emerald-700' : 'text-rose-700'}>
                      {integrityReport.audit_integrity.chain_valid ? 'UNALTERED & VALID' : 'TAMPERING DETECTED'}
                    </strong>{' '}
                    ({integrityReport.audit_integrity.checked_entries} entries verified)
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                  <p className="font-bold text-slate-800">Signed Certificate PDF Digests</p>
                  <p className="mt-1 text-slate-600">
                    Verified:{' '}
                    <strong className="text-emerald-700">
                      {integrityReport.certificates_integrity.verified} / {integrityReport.certificates_integrity.total_signed}
                    </strong>{' '}
                    official dual-signed certificates unaltered.
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Emergency Lockdown Circuit Breaker Control */}
          <div className="bg-white rounded-xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="flex-1 space-y-2">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" /> Emergency Breach Containment Switch (Circuit Breaker)
              </h3>
              <p className="text-xs text-slate-600">
                If a breach or credential compromise is ever suspected, activate Lockdown to freeze certificate signing,
                digital signature uploads, and user/role changes immediately while keeping public QR verification online.
                (Also triggers automatically if {secStatus?.defense_state.auto_lockdown_threshold ?? 25}+ critical attacks occur in 2 minutes.)
              </p>
              <input
                type="text"
                value={lockdownReason}
                onChange={(e) => setLockdownReason(e.target.value)}
                placeholder="Optional incident reason / containment note..."
                className="w-full max-w-xl px-3.5 py-2 rounded-lg border border-slate-300 text-xs"
              />
            </div>
            <button
              type="button"
              disabled={secBusy}
              onClick={() => handleToggleLockdown(!lockdownOn)}
              className={`px-5 py-2.5 rounded-lg text-xs font-bold text-white shrink-0 ${
                lockdownOn ? 'bg-emerald-700 hover:bg-emerald-800' : 'bg-rose-700 hover:bg-rose-800'
              }`}
            >
              {lockdownOn ? 'Lift Emergency Lockdown' : 'Activate Emergency Lockdown'}
            </button>
          </div>

          {/* Quarantined IPs & Locked Accounts */}
          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0E5528]">Quarantined / Blocked IPs</h3>
                <span className="text-xs text-slate-500">{secStatus?.blocked_ips.length ?? 0} active</span>
              </div>
              {!secStatus || secStatus.blocked_ips.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">No IPs are currently quarantined.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {secStatus.blocked_ips.map((b) => (
                    <div key={b.ip_address} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-rose-800">{b.ip_address}</p>
                        <p className="text-slate-600 truncate">{b.reason}</p>
                        <p className="text-[11px] text-slate-400">Score: {b.threat_score} • By {b.blocked_by}</p>
                      </div>
                      <button
                        type="button"
                        disabled={secBusy}
                        onClick={() => handleUnblockIp(b.ip_address)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold hover:bg-slate-50 shrink-0"
                      >
                        <Unlock className="w-3.5 h-3.5" /> Unblock
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#0E5528]">Locked / Auto-Contained Accounts</h3>
                <span className="text-xs text-slate-500">{secStatus?.locked_accounts.length ?? 0} flagged</span>
              </div>
              {!secStatus || secStatus.locked_accounts.length === 0 ? (
                <p className="p-6 text-center text-xs text-slate-500">All user accounts are healthy and unlocked.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {secStatus.locked_accounts.map((u) => (
                    <div key={u.id} className="px-5 py-3 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900">{u.full_name}</p>
                        <p className="font-mono text-slate-600">{u.email}</p>
                        <p className="text-[11px] text-rose-700">
                          {!u.is_active ? 'Account Suspended (Auto-Contained)' : `Locked until ${formatDateTime(u.locked_until)}`}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={secBusy}
                        onClick={() => handleUnlockUser(u.id, u.email)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shrink-0"
                      >
                        <Unlock className="w-3.5 h-3.5" /> Restore
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Blocked Attacks & Incidents */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0E5528]">Recent Intrusion Detection & Self-Defense Events</h3>
              <span className="text-xs text-slate-500">Latest {secStatus?.recent_incidents.length ?? 0} events</span>
            </div>
            {!secStatus || secStatus.recent_incidents.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">No security incidents detected. All defenses standing watch.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 text-left">Time</th>
                      <th className="px-4 py-2.5 text-left">Severity & Type</th>
                      <th className="px-4 py-2.5 text-left">Source IP & Target</th>
                      <th className="px-4 py-2.5 text-left">Automated Self-Defense Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {secStatus.recent_incidents.map((inc) => (
                      <tr key={inc.id}>
                        <td className="px-4 py-2.5 text-slate-500 whitespace-nowrap">{formatDateTime(inc.created_at)}</td>
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-block px-2 py-0.5 rounded font-bold uppercase text-[10px] mr-1.5 ${
                              inc.severity === 'critical'
                                ? 'bg-rose-100 text-rose-800'
                                : inc.severity === 'high'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {inc.severity}
                          </span>
                          <span className="font-mono font-semibold text-slate-800">{inc.category}</span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">
                          {inc.client_ip || '—'} • {inc.request_method} {inc.request_path}
                        </td>
                        <td className="px-4 py-2.5 text-emerald-800 font-medium">{inc.auto_action_taken || inc.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSaveAll} className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
                <CreditCard className="w-5 h-5" /> Financial Clearance Policy
              </h2>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Minimum Fee Settlement Required for Financial Clearance Approval (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minPayPct}
                  onChange={(e) => setMinPayPct(Number(e.target.value))}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Finance officers cannot approve financial clearance below this percentage (default 100% full settlement).
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input type="checkbox" checked={allowVoucher} onChange={(e) => setAllowVoucher(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                Allow Institutional Government Vouchers & EFT Receipts
              </label>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
                <Bell className="w-5 h-5" /> Automated Notifications (Email & SMS)
              </h2>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                Enable Automated Email Notifications (Resend / Institutional SMTP)
              </label>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                <input type="checkbox" checked={smsEnabled} onChange={(e) => setSmsEnabled(e.target.checked)} className="w-4 h-4 accent-[#0E5528]" />
                Enable Automated SMS Dispatch (Africa's Talking Gateway)
              </label>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Sender Email</label>
                <input
                  type="email"
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-bold hover:bg-[#156E36]"
            >
              <CheckCircle2 className="w-4 h-4" /> {saving ? 'Saving Settings...' : 'Save Institutional Settings'}
            </button>
          </div>

          <div className="lg:col-span-6">
            <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
              <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700" /> Cryptographic PDF Signing Certificate (X.509 / PKCS#7)
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Every finalized certificate is cryptographically hashed (SHA-256) and signed with an X.509 PKCS#7
                detached signature alongside the dual Lower Kabete HQ signatures.
              </p>
              {signingInfo ? (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-2">
                  <div>
                    <span className="font-bold text-slate-700">Certificate Mode: </span>
                    <span
                      className={`px-2 py-0.5 rounded font-bold ${
                        signingInfo.isDemoCertificate ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
                      }`}
                    >
                      {signingInfo.isDemoCertificate ? 'Embu Pilot Demo X.509 Certificate' : 'Production Institutional CA Certificate'}
                    </span>
                  </div>
                  <p><strong>Subject DN:</strong> {signingInfo.subject}</p>
                  <p><strong>Algorithm:</strong> {signingInfo.algorithm}</p>
                  <p className="break-all font-mono text-[11px]">
                    <strong>SHA-256 Fingerprint:</strong> {signingInfo.fingerprint}
                  </p>
                  <p>
                    <strong>Validity Window:</strong> {signingInfo.validFrom.slice(0, 10)} → {signingInfo.validTo.slice(0, 10)}
                  </p>
                </div>
              ) : null}
              <div className="p-3.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
                <strong>Production Deployment Note:</strong> Provision an official CAK-accredited / institutional X.509
                signing certificate via <code>KSG_SIGNING_CERT_PEM</code> and <code>KSG_SIGNING_PRIVATE_KEY_PEM</code>{' '}
                environment secrets before national production rollout.
              </div>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
