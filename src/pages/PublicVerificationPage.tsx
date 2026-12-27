import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Award,
  CheckCircle2,
  FileCheck2,
  FileUp,
  Lock,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/constants';
import type { PublicVerificationResult } from '../types';

export function PublicVerificationPage() {
  const { serial: routeSerial } = useParams<{ serial?: string }>();
  const [serialInput, setSerialInput] = useState(routeSerial || '');
  const [result, setResult] = useState<PublicVerificationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pdfChecking, setPdfChecking] = useState(false);

  async function runVerification(serialToVerify: string, via: 'serial' | 'qr' = 'serial') {
    if (!serialToVerify.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const data = await api.verifyCertificate(serialToVerify.trim(), via);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (routeSerial) {
      setSerialInput(routeSerial);
      runVerification(routeSerial, 'qr');
    }
  }, [routeSerial]);

  async function handlePdfFileVerify(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !serialInput.trim()) return;
    setPdfChecking(true);
    setError(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const data = await api.verifyCertificatePdf(serialInput.trim(), base64);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF cryptographic check failed.');
    } finally {
      setPdfChecking(false);
      e.target.value = '';
    }
  }

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex flex-col">
      {/* Header matching Landing Page */}
      <header className="bg-white border-b-[3px] border-[#C89B2B] shadow-2xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3">
            <img src="/images/ksg-logo.png" alt="Kenya School of Government" className="h-10 w-auto object-contain" />
            <div className="hidden sm:block pl-3 border-l border-slate-200">
              <p className="text-xs font-bold text-[#0E5528]">Public Certificate Verification</p>
              <p className="text-[11px] text-slate-500">Embu Campus Pilot</p>
            </div>
          </Link>
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E5528] text-white text-xs font-semibold hover:bg-[#156E36]"
          >
            <Lock className="w-3.5 h-3.5" /> Portal Login
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 py-10 space-y-6">
        {/* Search Box */}
        <div className="bg-[#E6F4EC] rounded-2xl border border-[#CBE7D6] shadow-sm p-6 sm:p-8">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-full bg-[#0E5528] text-white flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-2xl font-extrabold text-[#0B4320]">Verify a KSG Certificate</h1>
              <div className="w-16 h-[2.5px] bg-[#C89B2B] mt-1.5 rounded-full" />
              <p className="text-sm text-slate-700 mt-2">
                Enter the unique Certificate Serial Number or scan the QR code printed on the certificate. Only
                certificates officially approved and dual-signed at KSG Lower Kabete HQ (Senior Director, Academic Affairs &amp; Director General) will verify as valid.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runVerification(serialInput, 'serial');
            }}
            className="mt-6 flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={serialInput}
                onChange={(e) => setSerialInput(e.target.value)}
                placeholder="Enter Serial Number (e.g. KSG-EMB-SLDP-2026-00001)"
                className="w-full pl-10 pr-4 py-3 rounded-xl bg-white border border-slate-300 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#0E5528]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !serialInput.trim()}
              className="px-6 py-3 rounded-xl bg-[#0E5528] text-white font-semibold text-sm hover:bg-[#156E36] disabled:opacity-50"
            >
              {loading ? 'Verifying...' : 'Verify Certificate'}
            </button>
          </form>

          {/* Optional PDF Cryptographic Integrity Check */}
          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-semibold text-slate-700">Pilot Demo Serials:</span>
              {['KSG-EMB-SLDP-2026-00001', 'KSG-EMB-PFM-2026-00002', 'KSG-EMB-SMC-2026-00005'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSerialInput(s);
                    runVerification(s, 'serial');
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 font-mono text-[#0E5528]"
                >
                  {s}
                </button>
              ))}
            </div>
            <label className="inline-flex items-center gap-1.5 text-[#0E5528] font-semibold cursor-pointer hover:underline">
              <FileUp className="w-4 h-4" />
              <span>{pdfChecking ? 'Checking PDF Hash...' : 'Verify Downloaded PDF Integrity (SHA-256)'}</span>
              <input
                type="file"
                accept="application/pdf"
                disabled={!serialInput.trim() || pdfChecking}
                onChange={handlePdfFileVerify}
                className="hidden"
              />
            </label>
          </div>
        </div>

        {error ? (
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-center gap-2">
            <XCircle className="w-5 h-5 shrink-0" /> {error}
          </div>
        ) : null}

        {/* Verification Result */}
        {result ? (
          <div
            className={`rounded-2xl border-2 overflow-hidden shadow-md bg-white ${
              result.is_valid ? 'border-emerald-500' : 'border-rose-400'
            }`}
          >
            <div
              className={`px-6 py-5 flex items-center gap-4 ${
                result.is_valid ? 'bg-emerald-700 text-white' : 'bg-rose-700 text-white'
              }`}
            >
              {result.is_valid ? (
                <ShieldCheck className="w-9 h-9 shrink-0" />
              ) : (
                <ShieldAlert className="w-9 h-9 shrink-0" />
              )}
              <div>
                <p className="text-xs font-bold uppercase tracking-widest opacity-85">
                  {result.is_valid ? 'OFFICIAL VERIFICATION PASSED' : 'VERIFICATION FAILED / NOT VALID'}
                </p>
                <h2 className="text-xl font-extrabold">{result.verification_status}</h2>
              </div>
            </div>

            {result.is_valid ? (
              <div className="p-6 space-y-6">
                <div className="grid sm:grid-cols-2 gap-4">
                  <InfoCell label="Participant Name" value={result.participant_name} highlight />
                  <InfoCell label="Certificate Serial Number" value={result.serial_number} mono />
                  <InfoCell label="Programme / Course Attended" value={result.programme_name} />
                  <InfoCell label="Certificate Type" value={result.certificate_type || 'Certificate of Completion'} />
                  <InfoCell label="Campus" value={result.campus_name} />
                  <InfoCell label="Completion Date" value={formatDate(result.completion_date)} />
                  <InfoCell label="Issuing Institution" value={result.issuing_institution} />
                  <InfoCell label="Director Approval Status" value={result.director_approval_status} badge />
                </div>

                {/* Cryptographic Verification Block */}
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-[#0E5528]">
                    <FileCheck2 className="w-4 h-4 text-emerald-700" />
                    Cryptographic Digital Signature Metadata
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-slate-600">
                    {result.sdaa_name ? (
                      <div className="p-3 rounded-lg bg-white border border-slate-200">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-purple-800">HQ Signatory 1 — Academic Affairs</p>
                        <p className="font-bold text-slate-900 mt-0.5">{result.sdaa_name}</p>
                        <p className="text-[11px] text-slate-600">{result.sdaa_designation || 'Senior Director, Academic Affairs'}</p>
                        <p className="text-[11px] text-slate-500 mt-1">Signed: {formatDateTime(result.sdaa_approved_at)}</p>
                      </div>
                    ) : null}
                    <div className="p-3 rounded-lg bg-white border border-emerald-200">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#0E5528]">HQ Final Authority — Director General</p>
                      <p className="font-bold text-slate-900 mt-0.5">{result.dg_name || result.director_name}</p>
                      <p className="text-[11px] text-slate-600">{result.dg_designation || result.director_designation}</p>
                      <p className="text-[11px] text-slate-500 mt-1">Final Approval: {formatDateTime(result.dg_approved_at || result.approved_at)}</p>
                    </div>
                    <div className="sm:col-span-2">
                      <span className="font-semibold text-slate-800">Algorithm:</span> {result.signing_algorithm || 'PKCS#7 / SHA-256'}
                    </div>
                    <div className="sm:col-span-2 break-all">
                      <span className="font-semibold text-slate-800">X.509 Cert Fingerprint:</span>{' '}
                      <code className="font-mono text-[11px]">{result.signing_cert_fingerprint || '—'}</code>
                    </div>
                    <div className="sm:col-span-2 break-all">
                      <span className="font-semibold text-slate-800">Finalized PDF SHA-256 Digest:</span>{' '}
                      <code className="font-mono text-[11px]">{result.pdf_sha256_hash || '—'}</code>
                    </div>
                  </div>
                  {result.pdf_hash_verified !== undefined && result.pdf_hash_verified !== null ? (
                    <div
                      className={`mt-2 p-2.5 rounded-lg font-semibold flex items-center gap-2 ${
                        result.pdf_hash_verified
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'bg-rose-100 text-rose-900'
                      }`}
                    >
                      {result.pdf_hash_verified ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" /> Uploaded PDF matches the exact unaltered Director-signed SHA-256 digest!
                        </>
                      ) : (
                        <>
                          <XCircle className="w-4 h-4" /> Uploaded PDF digest DOES NOT match the original signed certificate!
                        </>
                      )}
                    </div>
                  ) : null}
                </div>

                <p className="text-[11px] text-slate-500">
                  Privacy Notice: In compliance with Kenya Data Protection regulations, this public verification portal
                  never displays National ID numbers, phone numbers, email addresses, or financial/payment records.
                </p>
              </div>
            ) : (
              <div className="p-6 text-sm text-slate-700 space-y-2">
                <p>
                  Serial queried: <code className="font-mono font-bold">{result.serial_number}</code>
                </p>
                <p>
                  Status: <span className="font-semibold text-rose-700">{result.director_approval_status}</span>
                </p>
                <p className="text-xs text-slate-500 pt-2">
                  Draft certificates, certificates awaiting Director approval, rejected certificates, or unissued serial
                  numbers cannot be verified as valid. Contact Kenya School of Government – Embu Campus Registry for
                  assistance.
                </p>
              </div>
            )}
          </div>
        ) : null}
      </main>
    </div>
  );
}

function InfoCell({
  label,
  value,
  highlight = false,
  mono = false,
  badge = false,
}: {
  label: string;
  value?: string | null;
  highlight?: boolean;
  mono?: boolean;
  badge?: boolean;
}) {
  return (
    <div className="p-3.5 rounded-xl bg-slate-50/80 border border-slate-200/80">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</p>
      {badge ? (
        <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
          <CheckCircle2 className="w-3.5 h-3.5" /> {value}
        </span>
      ) : (
        <p
          className={`mt-1 ${highlight ? 'text-base font-extrabold text-[#0E5528]' : 'text-sm font-semibold text-slate-900'} ${
            mono ? 'font-mono' : ''
          }`}
        >
          {value || '—'}
        </p>
      )}
    </div>
  );
}
