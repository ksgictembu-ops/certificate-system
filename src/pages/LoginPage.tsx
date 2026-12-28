import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Check,
  Eye,
  EyeOff,
  Globe,
  Handshake,
  Info,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  User,
  UserPlus,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DEMO_ACCOUNTS, ROLE_META } from '../lib/constants';
import { AlertBanner, Modal } from '../components/ui';
import type { RoleCode } from '../types';

const REMEMBER_EMAIL_KEY = 'ksg_ocms_remember_identifier_v1';

function GoldSwoosh({ className = 'w-44 h-2.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 220 12" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <path d="M4 8.5C58 2 138 2 216 9.5C150 5.5 72 6 4 8.5Z" fill="#C89B2B" />
    </svg>
  );
}

const TRUST_BADGES = [
  { label: 'Secure\nAccess', icon: <ShieldCheck className="w-5 h-5 text-white" /> },
  { label: 'Fast & Easy\nProcess', icon: <Zap className="w-5 h-5 text-white fill-white" /> },
  { label: 'Transparent\nServices', icon: <Handshake className="w-5 h-5 text-white" /> },
  { label: 'Trusted\nby Kenyans', icon: <Check className="w-5 h-5 text-white stroke-[2.8]" /> },
];

export function LoginPage() {
  const { user: currentUser, homeRoute, login, logout, registerParticipant } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get('role') as RoleCode | null;

  const [identifier, setIdentifier] = useState(() => {
    if (initialRole) {
      const matched = DEMO_ACCOUNTS.find((a) => a.role === initialRole);
      if (matched) return matched.email;
    }
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showPass, setShowPass] = useState(false);

  // Staff / Pilot Demo & Self-Activation Modal
  const [portalModalOpen, setPortalModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'demo' | 'activate'>('demo');

  // Participant self-registration fields (inside modal)
  const [regFullName, setRegFullName] = useState('');
  const [regNumber, setRegNumber] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSignIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (rememberMe) {
        try {
          localStorage.setItem(REMEMBER_EMAIL_KEY, identifier.trim());
        } catch {
          // ignore
        }
      } else {
        try {
          localStorage.removeItem(REMEMBER_EMAIL_KEY);
        } catch {
          // ignore
        }
      }
      const user = await login(identifier, password);
      navigate(ROLE_META[user.role]?.homeRoute || '/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleParticipantRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await registerParticipant({
        full_name: regFullName,
        registration_number: regNumber,
        email: regEmail,
        phone: regPhone,
        password: regPassword,
      });
      setPortalModalOpen(false);
      navigate(ROLE_META[user.role]?.homeRoute || '/participant');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Account activation failed.');
    } finally {
      setSubmitting(false);
    }
  }

  function applyDemoAccount(email: string, pass: string) {
    setIdentifier(email);
    setPassword(pass);
    setError(null);
    setPortalModalOpen(false);
  }

  async function quickSignInDemo(email: string, pass: string) {
    setIdentifier(email);
    setPassword(pass);
    setError(null);
    setSubmitting(true);
    try {
      if (rememberMe) {
        try {
          localStorage.setItem(REMEMBER_EMAIL_KEY, email.trim());
        } catch {
          // ignore
        }
      }
      const signedInUser = await login(email, pass);
      setPortalModalOpen(false);
      navigate(ROLE_META[signedInUser.role]?.homeRoute || '/');
    } catch (err) {
      setPortalModalOpen(false);
      setError(err instanceof Error ? err.message : 'Sign in failed. Please check your credentials.');
    } finally {
      setSubmitting(false);
    }
  }

  const matchedRoleMeta = initialRole && ROLE_META[initialRole] ? ROLE_META[initialRole] : null;

  return (
    <div className="min-h-screen lg:h-screen w-full relative overflow-x-hidden lg:overflow-hidden bg-gradient-to-br from-[#F7FAF8] via-[#EFF4F1] to-[#E6EEE9] flex flex-col lg:flex-row">
      {/* Subtle Architectural Background Watermark across Right Canvas */}
      <div
        className="pointer-events-none select-none absolute inset-0 opacity-[0.06] bg-cover bg-center grayscale z-0"
        style={{ backgroundImage: "url('/images/ksg-login-campus.jpg')" }}
        aria-hidden="true"
      />

      {/* Hidden SVG ClipPath matching the exact outer edge of the sweeping Gold + Forest Green S-curve */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <clipPath id="ksgLoginLeftCurve" clipPathUnits="objectBoundingBox">
            <path d="M 0,0 L 0.945,0 C 0.992,0.20 0.975,0.42 0.875,0.62 C 0.810,0.75 0.785,0.88 0.805,1 L 0,1 Z" />
          </clipPath>
        </defs>
      </svg>

      {/* Bottom-Right Sweeping Gold & Forest Green Corner Wave */}
      <svg
        viewBox="0 0 600 130"
        preserveAspectRatio="none"
        className="hidden lg:block pointer-events-none select-none absolute bottom-0 right-0 w-[52%] h-20 xl:h-24 z-10"
        aria-hidden="true"
      >
        <path d="M0 130C210 118 425 84 600 12V130H0Z" fill="#D5A632" />
        <path d="M70 130C275 118 465 92 600 32V130H70Z" fill="#0A4320" />
      </svg>

      {/* =================================================================== */}
      {/* LEFT SHOWCASE PANEL (TRUE S-CURVE CLIPPED ON DESKTOP — ZERO SEAM)   */}
      {/* =================================================================== */}
      <div className="relative z-20 lg:w-[58%] lg:h-full flex flex-col justify-between bg-white overflow-hidden lg:[clip-path:url(#ksgLoginLeftCurve)]">
        {/* Top White / Soft Sky Branding Band */}
        <div className="relative z-20 bg-gradient-to-b from-white via-white to-[#EDF4FA]/90 px-6 sm:px-10 lg:pr-24 pt-3.5 xl:pt-5 pb-2.5 xl:pb-3.5 shrink-0">
          <Link to="/" className="inline-flex flex-col items-start group">
            <img
              src="/images/ksg-logo.png"
              alt="Kenya School of Government"
              decoding="async"
              fetchPriority="high"
              className="h-12 sm:h-14 xl:h-16 w-auto object-contain"
            />
            <GoldSwoosh className="w-40 sm:w-48 xl:w-52 h-2 mt-1" />
          </Link>
        </div>

        {/* Middle Sunlit Embu Campus Architectural Photo */}
        <div className="relative flex-1 min-h-[175px] sm:min-h-[210px] lg:min-h-0 bg-[#0B4A22] overflow-hidden">
          <img
            src="/images/ksg-login-campus.jpg"
            alt="Kenya School of Government Embu Campus"
            decoding="async"
            fetchPriority="high"
            className="w-full h-full object-cover object-[42%_38%]"
          />
          {/* Subtle Top Feather Into Header Sky */}
          <div
            className="absolute inset-x-0 top-0 h-8 pointer-events-none"
            style={{ background: 'linear-gradient(180deg, rgba(237,244,250,0.92) 0%, rgba(237,244,250,0) 100%)' }}
          />
        </div>

        {/* Lower Deep Forest Green Curved Swoop Overlay */}
        <div className="relative z-20 bg-gradient-to-b from-[#0B4A22] via-[#083C1C] to-[#062F15] text-white -mt-9 sm:-mt-11 pt-7 xl:pt-9 pb-4 xl:pb-5 px-6 sm:px-10 lg:pr-28 xl:pr-32 shrink-0">
          {/* Seamless Convex Green Top Wave Cutout (exact color match to top of gradient) */}
          <svg
            viewBox="0 0 800 90"
            preserveAspectRatio="none"
            className="absolute -top-9 sm:-top-11 left-0 w-full h-10 sm:h-12 pointer-events-none select-none block"
            aria-hidden="true"
          >
            <path d="M0 24C190 -8 430 10 650 56C720 71 765 82 800 90H0V24Z" fill="#0B4A22" />
          </svg>

          <div className="relative max-w-lg">
            <h1 className="text-2xl sm:text-3xl xl:text-[38px] font-extrabold leading-[1.07] tracking-tight font-display">
              <span className="block text-white">Online Certificate</span>
              <span className="block text-[#F5D03B]">Management System</span>
            </h1>
            <p className="mt-2 xl:mt-2.5 text-xs sm:text-sm xl:text-[15px] italic font-medium text-white/95 leading-snug max-w-md">
              Digitizing Certificate Issuance for a More Efficient and Transparent Service Delivery.
            </p>
            <div className="w-16 h-[2.5px] bg-[#F5D03B] mt-2.5 xl:mt-3 rounded-full" />

            {/* 4 Gold-Ringed Circular Feature Badges — Always Visible Above the Fold */}
            <div className="mt-4 xl:mt-5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 xl:gap-3.5 max-w-[440px]">
              {TRUST_BADGES.map((item) => (
                <div key={item.label} className="flex flex-col items-center text-center">
                  <div className="w-10 h-10 xl:w-11 xl:h-11 rounded-full border-2 border-[#E7BC3B] bg-white/5 flex items-center justify-center shadow-xs">
                    {item.icon}
                  </div>
                  <span className="mt-1.5 text-[11px] xl:text-xs font-semibold text-white/95 whitespace-pre-line leading-tight">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Left Campus & Website Footer Bar */}
        <div className="relative z-20 bg-[#052912] border-t border-[#C89B2B]/60 px-6 sm:px-10 lg:pr-28 py-2.5 xl:py-3 text-[11px] sm:text-xs text-white/90 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3.5">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <MapPin className="w-3.5 h-3.5 text-white shrink-0" />
              Kenya School of Government – Embu Campus
            </span>
            <span className="text-white/40">|</span>
            <Link to="/" className="inline-flex items-center gap-1.5 hover:text-[#F5D03B] transition-colors">
              <Globe className="w-3.5 h-3.5 text-white shrink-0" />
              www.ksg.ac.ke
            </Link>
          </div>
        </div>

        {/* Sweeping Gold & Deep Forest Green Ribbon Overlay Perfectly Aligned to the ClipPath Edge */}
        <svg
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          className="hidden lg:block pointer-events-none select-none absolute inset-0 w-full h-full z-30"
          aria-hidden="true"
        >
          {/* Inner Sweeping Gold Ribbon (curves beside sky & campus, tapers seamlessly into lower green wave) */}
          <path
            d="M 862,0 C 912,200 894,415 796,608 L 832,624 C 932,425 950,202 902,0 Z"
            fill="url(#ksgDividerGold)"
          />
          {/* Outer Sweeping Deep Forest Green Ribbon (matches clipPath outer curve & melts into bottom green panel) */}
          <path
            d="M 900,0 C 948,202 930,422 830,618 C 770,736 748,865 768,1000 L 806,1000 C 786,880 811,750 876,620 C 976,420 993,200 946,0 Z"
            fill="url(#ksgDividerGreen)"
          />
          <defs>
            <linearGradient id="ksgDividerGold" x1="890" y1="0" x2="810" y2="625" gradientUnits="userSpaceOnUse">
              <stop stopColor="#E6BE47" />
              <stop offset="0.55" stopColor="#C89B2B" />
              <stop offset="1" stopColor="#A67A17" />
            </linearGradient>
            <linearGradient id="ksgDividerGreen" x1="900" y1="0" x2="800" y2="1000" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#0B4A22" />
              <stop offset="0.58" stopColor="#0B4A22" />
              <stop offset="0.82" stopColor="#073719" />
              <stop offset="1" stopColor="#052912" />
            </linearGradient>
          </defs>
        </svg>
      </div>

      {/* =================================================================== */}
      {/* RIGHT LOGIN FORM CANVAS (~42% Desktop — Zero Overlap, Fits 1 Screen)*/}
      {/* =================================================================== */}
      <div className="relative z-30 lg:w-[42%] lg:h-full flex-1 flex flex-col items-center justify-center px-4 sm:px-6 lg:pr-8 lg:pl-2 py-6 lg:py-4">
        {/* Elevated White Login Card */}
        <div className="relative z-30 w-full max-w-[420px] bg-white rounded-2xl shadow-[0_20px_55px_rgba(10,67,32,0.14)] border border-slate-200/90 px-6 sm:px-7 py-5 xl:py-6">
          {/* Card Top KSG Logo Lockup */}
          <div className="flex flex-col items-center text-center">
            <img
              src="/images/ksg-logo.png"
              alt="Kenya School of Government"
              decoding="async"
              fetchPriority="high"
              className="h-12 sm:h-14 xl:h-16 w-auto object-contain"
            />
            <GoldSwoosh className="w-32 h-2 mt-1" />
          </div>

          {/* Forest Green Login Banner */}
          <div className="mt-3 rounded-lg bg-[#0E5528] text-white py-2 px-4 flex items-center justify-center gap-2 shadow-xs">
            <Lock className="w-4 h-4 fill-white/20" />
            <span className="text-sm sm:text-[15px] font-bold tracking-wide">Login to Your Account</span>
          </div>

          {currentUser ? (
            <div className="mt-2.5 p-2.5 rounded-lg bg-[#E7F4EC] border border-[#CBE7D6] flex items-center justify-between gap-2 text-xs text-[#0B4320]">
              <div className="min-w-0">
                <p className="font-bold truncate">Signed in as {currentUser.full_name}</p>
                <p className="text-[11px] text-[#0E5528]/80 truncate">{ROLE_META[currentUser.role]?.label || currentUser.role}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => navigate(homeRoute)}
                  className="px-2.5 py-1 rounded-md bg-[#0E5528] text-white font-bold hover:bg-[#0A4320] cursor-pointer"
                >
                  Open Portal
                </button>
                <button
                  type="button"
                  onClick={() => logout()}
                  className="text-rose-700 font-semibold hover:underline cursor-pointer"
                >
                  Switch
                </button>
              </div>
            </div>
          ) : null}

          {matchedRoleMeta ? (
            <div className="mt-2.5 px-3 py-1.5 rounded-lg bg-[#E7F4EC] border border-[#CBE7D6] flex items-center justify-between text-xs text-[#0E5528]">
              <span>
                Portal: <strong>{matchedRoleMeta.label}</strong>
              </span>
              <button
                type="button"
                onClick={() => {
                  const found = DEMO_ACCOUNTS.find((a) => a.role === initialRole);
                  if (found) applyDemoAccount(found.email, found.password);
                }}
                className="font-bold underline hover:text-[#093A1B] cursor-pointer"
              >
                Fill Pilot Demo
              </button>
            </div>
          ) : null}

          {error ? (
            <div className="mt-2.5">
              <AlertBanner type="error" message={error} onClose={() => setError(null)} />
            </div>
          ) : null}

          {/* Main Login Form */}
          <form onSubmit={handleSignIn} className="mt-3.5 space-y-2.5 xl:space-y-3">
            <div className="relative">
              <User className="w-4 h-4 text-slate-600 fill-slate-600 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                required
                autoComplete="username"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Email Address or Registration Number"
                className="w-full pl-10 pr-4 py-2 xl:py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E5528] focus:border-[#0E5528]"
              />
            </div>

            <div className="relative">
              <Lock className="w-4 h-4 text-slate-600 fill-slate-600/20 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPass ? 'text' : 'password'}
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="w-full pl-10 pr-10 py-2 xl:py-2.5 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E5528] focus:border-[#0E5528]"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center justify-between text-xs pt-0.5">
              <label className="inline-flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 accent-[#0E5528]"
                />
                Remember Me
              </label>
              <Link to="/forgot-password" className="font-semibold text-slate-700 hover:text-[#0E5528] hover:underline">
                Forgot Password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2 xl:py-2.5 rounded-lg bg-[#0E5528] hover:bg-[#093D1D] text-white font-bold text-sm sm:text-[15px] flex items-center justify-center gap-2 shadow-sm disabled:opacity-60 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{submitting ? 'Signing In...' : 'Login'}</span>
            </button>
          </form>

          {/* Divider */}
          <div className="my-3 flex items-center gap-3 text-xs text-slate-500">
            <span className="flex-1 h-px bg-slate-200" />
            <span>Or login with</span>
            <span className="flex-1 h-px bg-slate-200" />
          </div>

          {/* KSG Staff Portal / Pilot Accounts Switcher Button */}
          <button
            type="button"
            onClick={() => {
              setModalTab('demo');
              setPortalModalOpen(true);
            }}
            className="w-full py-2 xl:py-2.5 px-4 rounded-lg border border-slate-300 hover:border-[#0E5528] hover:bg-[#E7F4EC]/50 bg-white text-slate-800 text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4 text-[#0E5528]" />
            <span>KSG Staff Portal</span>
          </button>

          {/* Mint ICT Support Box */}
          <div className="mt-3 rounded-xl bg-[#E7F4EC] border border-[#CBE7D6] px-4 py-2.5 text-center">
            <p className="text-xs font-bold text-[#0B4320] flex items-center justify-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[#0E5528]" />
              Need help? Contact ICT Support
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs font-semibold text-slate-800">
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-[#0E5528]" /> 0700 000 000
              </span>
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3.5 h-3.5 text-[#0E5528]" /> ict@ksg.ac.ke
              </span>
            </div>
          </div>
        </div>

        {/* Clean Subtle Navigation Strip Under Login Card */}
        <div className="relative z-30 mt-3 flex flex-wrap items-center justify-center gap-3.5 text-xs font-semibold text-slate-700">
          <Link to="/" className="hover:text-[#0E5528] hover:underline">
            ← Home
          </Link>
          <span className="text-slate-400">•</span>
          <Link to="/lower-kabete" className="text-[#0E5528] font-bold hover:underline">
            Lower Kabete HQ
          </Link>
          <span className="text-slate-400">•</span>
          <Link to="/verify" className="hover:text-[#0E5528] hover:underline">
            Verify Certificate
          </Link>
          <span className="text-slate-400">•</span>
          <button
            type="button"
            onClick={() => {
              setModalTab('activate');
              setPortalModalOpen(true);
            }}
            className="text-[#0E5528] hover:underline cursor-pointer"
          >
            Activate Participant Account
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* KSG STAFF PORTAL / PILOT DEMO ACCOUNTS & PARTICIPANT SETUP MODAL    */}
      {/* =================================================================== */}
      <Modal
        open={portalModalOpen}
        onClose={() => setPortalModalOpen(false)}
        title="KSG Staff Portal & Embu Pilot Access"
        subtitle="Select a clearly marked Embu Campus Pilot account or activate a participant login"
      >
        <div className="space-y-4">
          <div className="inline-flex rounded-lg bg-slate-100 p-1 w-full">
            <button
              type="button"
              onClick={() => setModalTab('demo')}
              className={`flex-1 py-2 rounded-md text-xs font-bold transition-colors ${
                modalTab === 'demo' ? 'bg-[#0E5528] text-white' : 'text-slate-600'
              }`}
            >
              Pilot Role Accounts (Demo)
            </button>
            <button
              type="button"
              onClick={() => setModalTab('activate')}
              className={`flex-1 py-2 rounded-md text-xs font-bold transition-colors ${
                modalTab === 'activate' ? 'bg-[#0E5528] text-white' : 'text-slate-600'
              }`}
            >
              Participant Self-Activation
            </button>
          </div>

          {modalTab === 'demo' ? (
            <div className="space-y-2">
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <KeyRound className="w-3.5 h-3.5" /> Synthetic Pilot Demonstration Accounts
                </span>
                <code className="font-mono font-bold text-[#0E5528]">KsgPilot@2026!</code>
              </div>

              <div className="space-y-2 max-h-[48vh] overflow-y-auto pr-1">
                {DEMO_ACCOUNTS.map((acc) => (
                  <div
                    key={acc.email}
                    className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-[#0E5528] hover:bg-[#E7F4EC]/40 transition-all flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-900">{acc.label}</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${ROLE_META[acc.role].badgeClass}`}>
                          {ROLE_META[acc.role].shortLabel}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-slate-600 truncate mt-0.5">
                        {acc.email} {acc.regNo ? `• ${acc.regNo}` : ''}
                      </p>
                      <p className="text-[11px] text-slate-500">{acc.notes}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => applyDemoAccount(acc.email, acc.password)}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Fill
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => quickSignInDemo(acc.email, acc.password)}
                        className="px-3 py-1.5 rounded-lg bg-[#0E5528] text-white text-xs font-bold hover:bg-[#0A4320] disabled:opacity-50 cursor-pointer"
                      >
                        Sign In →
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <form onSubmit={handleParticipantRegister} className="space-y-3">
              <p className="text-xs text-slate-600 bg-sky-50 border border-sky-200 rounded-lg p-3">
                If your Program Assistant has not yet issued your Student Portal password, enter your Registration
                Number and Email below to activate your account.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  type="text"
                  required
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Registration Number</label>
                  <input
                    type="text"
                    value={regNumber}
                    onChange={(e) => setRegNumber(e.target.value)}
                    placeholder="KSG/EMB/2026/..."
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Phone Number</label>
                  <input
                    type="text"
                    value={regPhone}
                    onChange={(e) => setRegPhone(e.target.value)}
                    placeholder="+2547..."
                    className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Address *</label>
                <input
                  type="email"
                  required
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Create Password (min 8 chars) *</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-lg bg-[#0E5528] text-white text-sm font-bold hover:bg-[#093D1D] inline-flex items-center justify-center gap-2"
              >
                <UserPlus className="w-4 h-4" /> {submitting ? 'Activating...' : 'Activate Student Portal Account'}
              </button>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}
