import React, { useEffect, useState } from 'react';
import { Bell, CheckCircle2, CreditCard, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, PageHeader } from '../components/ui';

export function SystemSettingsPage() {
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
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    api.getSettings().then((res) => {
      const pay = res.settings.payment_policy?.setting_value;
      if (pay) {
        setMinPayPct(Number(pay.min_payment_percentage ?? 100));
        setAllowVoucher(Boolean(pay.allow_institutional_voucher ?? true));
      }
      const notif = res.settings.notifications?.setting_value;
      if (notif) {
        setEmailEnabled(Boolean(notif.email_enabled ?? true));
        setSmsEnabled(Boolean(notif.sms_enabled ?? false));
        setSenderEmail(String(notif.sender_email || 'certificates@embu.ksg.ac.ke'));
      }
      setSigningInfo(res.signing_identity);
    });
  }, []);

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

  return (
    <div className="space-y-6">
      <PageHeader
        title="System Settings & Security Configuration"
        badge="KSG Embu Pilot"
        subtitle="Configure financial clearance policy thresholds, automated email/SMS channels, and inspect cryptographic X.509 signing authority."
      />

      {feedback ? <AlertBanner type={feedback.type} message={feedback.text} onClose={() => setFeedback(null)} /> : null}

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

        {/* Cryptographic Digital Signing Certificate Status */}
        <div className="lg:col-span-6">
          <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
            <h2 className="text-base font-bold text-[#0E5528] flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-700" /> Cryptographic PDF Signing Certificate (X.509 / PKCS#7)
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Every Director-approved certificate is cryptographically hashed (SHA-256) and signed with an X.509 PKCS#7
              detached signature in addition to embedding the Director's visual signature from private storage.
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
              environment secrets in Supabase Edge Functions before go-live.
            </div>
          </div>
        </div>
      </form>
    </div>
  );
}
