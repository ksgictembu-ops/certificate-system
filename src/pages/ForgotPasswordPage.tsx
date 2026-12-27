import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, KeyRound, Mail, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner } from '../components/ui';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'confirm' | 'done'>('request');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setMessage(null);
    try {
      const resp = await api.forgotPassword(email);
      setMessage(resp.message);
      if (resp.pilot_reset_token) {
        setResetToken(resp.pilot_reset_token);
        setStep('confirm');
      } else {
        setStep('done');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request password reset.');
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const resp = await api.resetPassword(resetToken, newPassword);
      setMessage(resp.message);
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex flex-col justify-center items-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
        <div className="bg-[#0E5528] text-white px-6 py-5 border-b-[3px] border-[#C89B2B] flex items-center gap-3">
          <div className="bg-white px-2.5 py-1.5 rounded-lg shrink-0">
            <img src="/images/ksg-logo.png" alt="Kenya School of Government" className="h-8 w-auto object-contain" />
          </div>
          <div>
            <h1 className="text-base font-bold">Password Recovery</h1>
            <p className="text-xs text-[#F5D03B]">KSG Online Certificate System</p>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {error ? <AlertBanner type="error" message={error} onClose={() => setError(null)} /> : null}
          {message ? <AlertBanner type="success" message={message} /> : null}

          {step === 'request' ? (
            <form onSubmit={handleRequest} className="space-y-4">
              <p className="text-sm text-slate-600">
                Enter your registered KSG staff or participant email address to receive a secure password reset token.
              </p>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700 mb-1.5">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="user@embu.ksg.ac.ke"
                    className="w-full pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36] disabled:opacity-60"
              >
                {loading ? 'Processing...' : 'Send Reset Instructions'}
              </button>
            </form>
          ) : null}

          {step === 'confirm' ? (
            <form onSubmit={handleConfirmReset} className="space-y-4">
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                Local Pilot Mode: Your one-time reset token has been generated below so you can test the full password
                reset flow without external SMTP configured.
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Reset Token</label>
                <input
                  type="text"
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">New Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36] inline-flex items-center justify-center gap-2"
              >
                <KeyRound className="w-4 h-4" /> {loading ? 'Updating...' : 'Set New Password'}
              </button>
            </form>
          ) : null}

          {step === 'done' ? (
            <Link
              to="/login"
              className="block w-full text-center py-2.5 rounded-xl bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#156E36]"
            >
              Return to Sign In
            </Link>
          ) : null}

          <div className="pt-3 border-t border-slate-100">
            <Link to="/login" className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-[#0E5528]">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
