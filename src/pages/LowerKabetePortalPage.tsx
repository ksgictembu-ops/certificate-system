import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  FileBadge2,
  FileCheck2,
  GraduationCap,
  Lock,
  MapPin,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../lib/api';
import type { LowerKabeteOverview, RoleCode } from '../types';

const LK_OFFICES: Array<{
  step: string;
  role: RoleCode;
  route: string;
  title: string;
  subtitle: string;
  authority: string;
  accentBg: string;
  badgeText: string;
  icon: React.ReactNode;
}> = [
  {
    step: 'HQ STAGE 1',
    role: 'lk_certificate_head',
    route: '/lower-kabete/certificate-head',
    title: 'Head of Certificate Production',
    subtitle: 'Central Quality Review & Campus Consolidation',
    authority:
      'Receives and verifies certificates approved by Campus Directors across all KSG campuses (Embu, Mombasa, Matuga, Baringo, Lower Kabete), checks completeness & formatting, and forwards verified batches to the Senior Director, Academic Affairs.',
    accentBg: 'bg-[#059678]',
    badgeText: 'text-[#059678]',
    icon: <FileBadge2 className="w-7 h-7 text-white" />,
  },
  {
    step: 'HQ STAGE 2',
    role: 'senior_director_academic',
    route: '/lower-kabete/senior-director-academic',
    title: 'Senior Director, Academic Affairs',
    subtitle: 'Academic Sign-Off & First Official HQ Signature',
    authority:
      'Reviews certificates forwarded by the Certificate Production Head, confirms institutional academic compliance, automatically embeds the Senior Director Academic Affairs digital signature, and forwards signed records to the Director General.',
    accentBg: 'bg-[#4A1C6B]',
    badgeText: 'text-[#4A1C6B]',
    icon: <GraduationCap className="w-7 h-7 text-white" />,
  },
  {
    step: 'HQ STAGE 3 — FINAL',
    role: 'director_general',
    route: '/lower-kabete/director-general',
    title: 'Director General',
    subtitle: 'Final Approval, Dual Digital Signature & Participant Release',
    authority:
      'Grants supreme final approval across Kenya School of Government. Approving automatically embeds the Director General signature alongside the Senior Director Academic Affairs signature, seals the PDF with PKCS#7 X.509 cryptography, and releases it to the Participant Portal.',
    accentBg: 'bg-[#0E5528]',
    badgeText: 'text-[#0E5528]',
    icon: <UserCheck className="w-7 h-7 text-white" />,
  },
];

export function LowerKabetePortalPage() {
  const { user, hasRole } = useAuth();
  const [overview, setOverview] = useState<LowerKabeteOverview | null>(null);

  const canLoadStats = Boolean(
    user && hasRole('admin', 'lk_certificate_head', 'senior_director_academic', 'director_general')
  );

  useEffect(() => {
    if (!canLoadStats) return;
    api.getLowerKabeteOverview().then(setOverview).catch(() => {});
  }, [canLoadStats]);

  function getCardTarget(office: (typeof LK_OFFICES)[number]): string {
    if (user && (hasRole('admin') || hasRole(office.role))) {
      return office.route;
    }
    return `/login?role=${office.role}`;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8F7] text-slate-900">
      {/* Header matching Landing Page */}
      <header className="sticky top-0 z-40 bg-white border-b-[3px] border-[#C89B2B] shadow-2xs">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link to="/" className="shrink-0">
              <img src="/images/ksg-logo.png" alt="Kenya School of Government" className="h-12 w-auto object-contain" />
            </Link>
            <div className="hidden md:flex items-center gap-2 pl-4 border-l border-slate-300 text-sm font-bold text-[#0E5528]">
              <Building2 className="w-4 h-4" />
              <span>Lower Kabete National Headquarters</span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/"
              className="px-3.5 py-2 rounded-lg text-sm font-semibold text-slate-700 hover:text-[#0E5528] hover:bg-slate-100"
            >
              Main Home
            </Link>
            <Link
              to="/verify"
              className="hidden sm:inline-flex px-3.5 py-2 rounded-lg text-sm font-semibold text-slate-700 hover:text-[#0E5528] hover:bg-slate-100"
            >
              Verify Certificate
            </Link>
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-bold hover:bg-[#0A4320]"
            >
              <Lock className="w-4 h-4" /> {user ? 'Switch Account' : 'HQ Staff Login'}
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Banner */}
      <section className="relative bg-gradient-to-r from-[#073116] via-[#0E5528] to-[#156E36] text-white overflow-hidden">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-16 grid lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 space-y-4">
            <span className="inline-flex items-center gap-2 px-3.5 py-1 rounded-full border border-[#F5D03B]/60 bg-white/10 text-[#F5D03B] text-xs font-bold uppercase tracking-wider">
              <MapPin className="w-3.5 h-3.5" /> KSG Lower Kabete Headquarters • Central Approval & Dual-Signing Authority
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight">
              Lower Kabete <span className="text-[#F5D03B]">Certificate Approval</span> & Dual-Signing Portal
            </h1>
            <p className="text-sm sm:text-base text-emerald-100 max-w-2xl leading-relaxed">
              Every certificate cleared at a regional KSG Campus Director office routes to Lower Kabete Headquarters for
              central verification by the Head of Certificate Production, academic approval and signing by the Senior
              Director of Academic Affairs, and final authorization and signing by the Director General before release
              to the Participant Portal.
            </p>
          </div>

          <div className="lg:col-span-4 bg-white/10 backdrop-blur-xs border border-white/20 rounded-2xl p-5 space-y-3 text-xs">
            <p className="text-[#F5D03B] font-extrabold uppercase tracking-wider flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" /> Enforced Dual-Signature Chain
            </p>
            <div className="space-y-2">
              {[
                '1. Campus Director (Embu / Mombasa / Matuga / Baringo)',
                '2. Lower Kabete — Head of Certificate Production',
                '3. Lower Kabete — Senior Director, Academic Affairs (Signature #1)',
                '4. Lower Kabete — Director General (Final Approval + Signature #2)',
                '5. Automatic Release to Participant Portal + Public QR Registry',
              ].map((line) => (
                <div key={line} className="flex items-start gap-2 text-white/95">
                  <CheckCircle2 className="w-4 h-4 text-[#F5D03B] shrink-0 mt-0.5" />
                  <span>{line}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Live HQ Pipeline Counters (when authenticated as HQ/Admin) */}
      {overview ? (
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-5 grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatPill label="Awaiting LK Certificate Head" value={overview.counts.awaiting_lk_head} color="text-[#059678]" />
            <StatPill label="Awaiting Senior Dir. Academic" value={overview.counts.awaiting_sdaa} color="text-[#4A1C6B]" />
            <StatPill label="Awaiting Director General" value={overview.counts.awaiting_dg} color="text-[#0E5528]" />
            <StatPill label="Dual-Signed & Released" value={overview.counts.dual_signed_released} color="text-emerald-700" />
          </div>
        </section>
      ) : null}

      {/* THE 3 DEDICATED LOWER KABETE HQ PAGES */}
      <main className="flex-1 max-w-[1380px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10">
        <div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0B4320]">
            Lower Kabete Headquarters — Three Dedicated Approval Pages
          </h2>
          <div className="w-20 h-[3px] bg-[#C89B2B] mt-2 rounded-full" />
          <p className="mt-2 text-sm text-slate-600">
            Select your authorized Lower Kabete office below. Strict role-based permissions ensure each stage is executed
            in sequence and both headquarters signatures appear on the finalized certificate PDF.
          </p>
        </div>

        <div className="grid lg:grid-cols-3 gap-6">
          {LK_OFFICES.map((office) => {
            const count =
              office.role === 'lk_certificate_head'
                ? overview?.counts.awaiting_lk_head
                : office.role === 'senior_director_academic'
                ? overview?.counts.awaiting_sdaa
                : overview?.counts.awaiting_dg;
            const target = getCardTarget(office);
            const hasDirectAccess = Boolean(user && (hasRole('admin') || hasRole(office.role)));

            return (
              <div
                key={office.role}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-lg transition-all overflow-hidden flex flex-col justify-between"
              >
                <div>
                  <div className={`${office.accentBg} text-white p-6 space-y-3`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`px-2.5 py-0.5 rounded-full bg-white ${office.badgeText} text-[11px] font-extrabold tracking-wider`}>
                        {office.step}
                      </span>
                      {count !== undefined ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-black/25 text-white text-xs font-bold">
                          {count} Pending
                        </span>
                      ) : null}
                    </div>
                    <div className="flex items-center gap-3 pt-1">
                      <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                        {office.icon}
                      </div>
                      <div>
                        <h3 className="text-lg font-extrabold leading-tight">{office.title}</h3>
                        <p className="text-xs text-white/85 mt-0.5">{office.subtitle}</p>
                      </div>
                    </div>
                  </div>

                  <div className="p-6 text-sm text-slate-600 leading-relaxed">
                    {office.authority}
                  </div>
                </div>

                <div className="px-6 pb-6 pt-2">
                  <Link
                    to={target}
                    className={`w-full py-3 px-4 rounded-xl ${office.accentBg} hover:opacity-95 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-opacity`}
                  >
                    <span>{hasDirectAccess ? `Open ${office.title} Page` : `Sign In as ${office.title}`}</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>

        {/* Multi-Campus Pipeline Breakdown (if authenticated as HQ/Admin) */}
        {overview && overview.campus_breakdown.length > 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0B4320] flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-[#0E5528]" /> Cross-Campus Submissions Status at Lower Kabete HQ
                </h3>
                <p className="text-xs text-slate-500">Live intake across all KSG campuses</p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-6 py-3 text-left">Campus</th>
                    <th className="px-6 py-3 text-right">Awaiting LK Head</th>
                    <th className="px-6 py-3 text-right">Awaiting SDAA</th>
                    <th className="px-6 py-3 text-right">Awaiting Director General</th>
                    <th className="px-6 py-3 text-right">Dual-Signed & Released</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {overview.campus_breakdown.map((c) => (
                    <tr key={c.id} className="hover:bg-slate-50/70">
                      <td className="px-6 py-3 font-bold text-slate-900">
                        {c.name} <span className="font-mono text-xs text-slate-400 ml-1">({c.code})</span>
                      </td>
                      <td className="px-6 py-3 text-right font-mono font-bold text-[#059678]">{c.awaiting_lk_head}</td>
                      <td className="px-6 py-3 text-right font-mono font-bold text-[#4A1C6B]">{c.awaiting_sdaa}</td>
                      <td className="px-6 py-3 text-right font-mono font-bold text-[#0E5528]">{c.awaiting_dg}</td>
                      <td className="px-6 py-3 text-right font-mono font-bold text-emerald-700">{c.signed_total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="bg-[#E6F4EC] border border-[#CBE7D6] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-700">
              <p className="text-sm font-extrabold text-[#0B4320]">Pilot Demonstration Accounts for Lower Kabete HQ</p>
              <p>
                <strong>Head of Certificate Production:</strong> <code className="font-mono">lk.head.demo@ksg.ac.ke</code> &nbsp;|&nbsp;{' '}
                <strong>Senior Director, Academic Affairs:</strong> <code className="font-mono">sdaa.demo@ksg.ac.ke</code> &nbsp;|&nbsp;{' '}
                <strong>Director General:</strong> <code className="font-mono">dg.demo@ksg.ac.ke</code>
              </p>
              <p className="text-slate-600">Pilot Demo Password: <code className="font-mono font-bold text-[#0E5528]">KsgPilot@2026!</code></p>
            </div>
            <Link
              to="/login"
              className="px-5 py-2.5 rounded-xl bg-[#0E5528] text-white text-xs font-bold hover:bg-[#0A4320] shrink-0 text-center"
            >
              Sign In to Lower Kabete HQ →
            </Link>
          </div>
        )}
      </main>

      <footer className="bg-[#0A4320] border-t-2 border-[#C89B2B] text-emerald-100 px-6 py-4 text-xs flex flex-col sm:flex-row items-center justify-between gap-2">
        <span>© {new Date().getFullYear()} Kenya School of Government — Lower Kabete National Headquarters.</span>
        <Link to="/" className="text-[#F5D03B] font-semibold hover:underline">
          ← Return to KSG Main Portal
        </Link>
      </footer>
    </div>
  );
}

function StatPill({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="p-4 rounded-xl bg-[#F6F8F7] border border-slate-200 flex items-center justify-between">
      <span className="text-xs font-bold text-slate-600">{label}</span>
      <span className={`text-2xl font-extrabold font-mono ${color}`}>{value}</span>
    </div>
  );
}
