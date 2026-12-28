import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  ChevronRight,
  Download,
  FileBadge2,
  GraduationCap,
  HelpCircle,
  Mail,
  MapPin,
  Menu,
  Phone,
  QrCode,
  Search,
  ShieldCheck,
  User,
  UserCheck,
  UserPlus,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_META } from '../lib/constants';
import { preloadRoute } from '../lib/routePreload';
import { Modal } from '../components/ui';

const CERTIFICATE_STEPS = [
  {
    step: '01',
    title: 'Participant Registration',
    subtitle: 'Program Assistant registers you into the portal',
    bgClass: 'bg-[#1565B8]',
    badgeColor: 'text-[#1565B8]',
    icon: <UserPlus className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
  {
    step: '02',
    title: 'Academic Clearance',
    subtitle: 'Lecturer confirms attendance & completion',
    bgClass: 'bg-[#4A1C6B]',
    badgeColor: 'text-[#4A1C6B]',
    icon: <GraduationCap className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
  {
    step: '03',
    title: 'Financial Clearance',
    subtitle: 'Finance verifies fee payments & clears balance',
    bgClass: 'bg-[#DF6D09]',
    badgeColor: 'text-[#DF6D09]',
    icon: <Wallet className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
  {
    step: '04',
    title: 'Certificate Generation',
    subtitle: 'ICT verifies eligibility & prepares certificate',
    bgClass: 'bg-[#059678]',
    badgeColor: 'text-[#059678]',
    icon: <FileBadge2 className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
  {
    step: '05',
    title: 'HQ Dual Approval',
    subtitle: 'Campus Director & Lower Kabete HQ dual signing',
    bgClass: 'bg-[#0E5528]',
    badgeColor: 'text-[#0E5528]',
    icon: <UserCheck className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
  {
    step: '06',
    title: 'Download & Verify',
    subtitle: 'Download signed PDF & verify via QR code',
    bgClass: 'bg-[#0D2D52]',
    badgeColor: 'text-[#0D2D52]',
    icon: <Download className="w-7 h-7 text-white" strokeWidth={1.8} />,
  },
] as const;

const FEATURES = [
  {
    title: 'Secure & Reliable',
    subtitle: 'Trusted government system',
    icon: <ShieldCheck className="w-5 h-5 text-white" />,
  },
  {
    title: 'Easy Access',
    subtitle: 'Download your certificate online',
    icon: <Zap className="w-5 h-5 text-white fill-white" />,
  },
  {
    title: 'Verify Authenticity',
    subtitle: 'Scan or enter serial number',
    icon: <QrCode className="w-5 h-5 text-white" />,
  },
  {
    title: 'Transparent Process',
    subtitle: 'Track your certificate status',
    icon: <BarChart3 className="w-5 h-5 text-white" />,
  },
];

const FAQS = [
  {
    q: 'How do I receive login credentials for the Participant Portal?',
    a: 'Your KSG Embu Campus Program Assistant registers you into the Student Portal upon programme enrolment. You can sign in using either your registered Email or your Registration Number and issued password.',
  },
  {
    q: 'Why is my certificate download button locked?',
    a: 'KSG enforces a strict multi-department governance policy: a certificate becomes downloadable only after Academic Clearance (Lecturer), Financial Clearance (Finance), ICT Generation, and final Director Approval & Digital Signing.',
  },
  {
    q: 'How can an employer or institution verify a KSG certificate?',
    a: 'Scan the QR code printed on the certificate or enter the unique Serial Number (e.g., KSG-EMB-SLDP-2026-00001) into the "Verify a Certificate" box. You can also upload the downloaded PDF to validate its cryptographic SHA-256 hash.',
  },
  {
    q: 'Does the system support other KSG campuses beyond Embu?',
    a: 'Yes. Embu Campus is the active pilot implementation built on a centralized multi-campus architecture ready for Lower Kabete, Mombasa, Matuga, and Baringo campuses.',
  },
];

type InfoModalType = 'about' | 'services' | 'faqs' | 'contact' | null;
type NavKey = 'home' | 'about' | 'services' | 'verify' | 'lower-kabete' | 'faqs' | 'contact';

export function LandingPage() {
  const { user, homeRoute } = useAuth();
  const navigate = useNavigate();
  const [serial, setSerial] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeInfoModal, setActiveInfoModal] = useState<InfoModalType>(null);
  const [hoveredNav, setHoveredNav] = useState<NavKey | null>(null);

  const highlightedNav: NavKey = hoveredNav ?? activeInfoModal ?? 'home';

  const navPillClass = (key: NavKey) =>
    `px-3.5 py-1.5 rounded-lg font-semibold transition-all duration-200 ${
      highlightedNav === key
        ? 'bg-[#0E5528] text-white shadow-2xs'
        : 'bg-transparent text-slate-800 hover:bg-[#0E5528] hover:text-white'
    }`;

  const navUnderlineClass = (key: NavKey) =>
    `h-[3px] rounded-full bg-[#C89B2B] mt-1 -mb-1.5 transition-all duration-200 ${
      highlightedNav === key ? 'w-8 opacity-100' : 'w-0 opacity-0'
    }`;

  function handleQuickVerify(e: React.FormEvent) {
    e.preventDefault();
    if (!serial.trim()) {
      navigate('/verify');
      return;
    }
    navigate(`/verify/${encodeURIComponent(serial.trim().toUpperCase())}`);
  }

  return (
    <div className="min-h-screen flex flex-col bg-white text-slate-900">
      {/* =================================================================== */}
      {/* TOP INSTITUTIONAL NAVIGATION BAR                                    */}
      {/* =================================================================== */}
      <header className="sticky top-0 z-40 bg-white border-b-[3px] border-[#C89B2B] shadow-2xs">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          {/* Brand + Embu Campus Indicator */}
          <div className="flex items-center gap-4 min-w-0">
            <Link to="/" className="flex items-center gap-3 shrink-0">
              <img
                src="/images/ksg-logo.png"
                alt="Kenya School of Government"
                decoding="async"
                fetchPriority="high"
                className="h-12 sm:h-13 w-auto object-contain"
              />
            </Link>

            <div className="hidden xl:flex items-center gap-2 pl-4 border-l border-slate-300 text-sm font-semibold text-slate-800">
              <MapPin className="w-4 h-4 text-slate-800 fill-slate-800/15" />
              <span>Embu Campus</span>
            </div>
          </div>

          {/* Center Navigation Links — Smooth Sliding Hover Pill & Gold Underline */}
          <nav
            onMouseLeave={() => setHoveredNav(null)}
            className="hidden lg:flex items-center gap-1.5 xl:gap-2.5 text-sm font-semibold text-slate-800"
          >
            <Link
              to="/"
              onMouseEnter={() => setHoveredNav('home')}
              onFocus={() => setHoveredNav('home')}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('home')}>Home</span>
              <span className={navUnderlineClass('home')} />
            </Link>

            <button
              type="button"
              onClick={() => setActiveInfoModal('about')}
              onMouseEnter={() => setHoveredNav('about')}
              onFocus={() => setHoveredNav('about')}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('about')}>About</span>
              <span className={navUnderlineClass('about')} />
            </button>

            <button
              type="button"
              onClick={() => setActiveInfoModal('services')}
              onMouseEnter={() => setHoveredNav('services')}
              onFocus={() => setHoveredNav('services')}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('services')}>Services</span>
              <span className={navUnderlineClass('services')} />
            </button>

            <Link
              to="/verify"
              onMouseEnter={() => {
                setHoveredNav('verify');
                preloadRoute('/verify');
              }}
              onFocus={() => {
                setHoveredNav('verify');
                preloadRoute('/verify');
              }}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('verify')}>Verify Certificate</span>
              <span className={navUnderlineClass('verify')} />
            </Link>

            <Link
              to="/lower-kabete"
              onMouseEnter={() => {
                setHoveredNav('lower-kabete');
                preloadRoute('/lower-kabete');
              }}
              onFocus={() => {
                setHoveredNav('lower-kabete');
                preloadRoute('/lower-kabete');
              }}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('lower-kabete')}>Lower Kabete HQ</span>
              <span className={navUnderlineClass('lower-kabete')} />
            </Link>

            <button
              type="button"
              onClick={() => setActiveInfoModal('faqs')}
              onMouseEnter={() => setHoveredNav('faqs')}
              onFocus={() => setHoveredNav('faqs')}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('faqs')}>FAQs</span>
              <span className={navUnderlineClass('faqs')} />
            </button>

            <button
              type="button"
              onClick={() => setActiveInfoModal('contact')}
              onMouseEnter={() => setHoveredNav('contact')}
              onFocus={() => setHoveredNav('contact')}
              onBlur={() => setHoveredNav(null)}
              className="flex flex-col items-center cursor-pointer"
            >
              <span className={navPillClass('contact')}>Contact</span>
              <span className={navUnderlineClass('contact')} />
            </button>
          </nav>

          {/* Right Login CTA + Mobile Menu Button */}
          <div className="flex items-center gap-2.5">
            {user ? (
              <Link
                to={homeRoute}
                onMouseEnter={() => preloadRoute(homeRoute)}
                onFocus={() => preloadRoute(homeRoute)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0E5528] text-white text-sm font-semibold hover:bg-[#0A4320] transition-colors shadow-xs"
              >
                <User className="w-4 h-4" />
                <span>{ROLE_META[user.role]?.shortLabel} Portal</span>
              </Link>
            ) : (
              <Link
                to="/login"
                onMouseEnter={() => preloadRoute('/login')}
                onFocus={() => preloadRoute('/login')}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-lg border-[1.5px] border-[#0E5528] text-[#0E5528] hover:bg-[#0E5528] hover:text-white text-sm font-bold transition-colors"
              >
                <User className="w-4 h-4 fill-current" />
                <span>Login</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-lg text-slate-700 hover:bg-slate-100"
              aria-label="Toggle Menu"
            >
              {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Dropdown */}
        {mobileMenuOpen ? (
          <div className="lg:hidden bg-white border-t border-slate-200 px-4 py-3 space-y-2 text-sm font-semibold">
            <div className="flex items-center gap-1.5 text-xs text-[#0E5528] pb-2 border-b border-slate-100">
              <MapPin className="w-3.5 h-3.5" /> Embu Campus Pilot
            </div>
            <Link to="/" onClick={() => setMobileMenuOpen(false)} className="block py-1.5 text-[#0E5528]">
              Home
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveInfoModal('about');
              }}
              className="block w-full text-left py-1.5 text-slate-700"
            >
              About
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveInfoModal('services');
              }}
              className="block w-full text-left py-1.5 text-slate-700"
            >
              Services
            </button>
            <Link to="/verify" onClick={() => setMobileMenuOpen(false)} className="block py-1.5 text-slate-700">
              Verify Certificate
            </Link>
            <Link to="/lower-kabete" onClick={() => setMobileMenuOpen(false)} className="block py-1.5 text-[#0E5528] font-bold">
              Lower Kabete HQ Portal
            </Link>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveInfoModal('faqs');
              }}
              className="block w-full text-left py-1.5 text-slate-700"
            >
              FAQs
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActiveInfoModal('contact');
              }}
              className="block w-full text-left py-1.5 text-slate-700"
            >
              Contact
            </button>
          </div>
        ) : null}
      </header>

      {/* =================================================================== */}
      {/* FULL-WIDTH HERO BANNER (KSG EMBU CAMPUS + KENYAN FLAG RIBBON)       */}
      {/* =================================================================== */}
      <section className="relative bg-[#0B4D25] overflow-hidden min-h-[360px] lg:min-h-[405px] flex items-center">
        {/* Right Architectural & Certificate Visual */}
        <div className="hidden md:block absolute inset-y-0 right-0 w-[64%] lg:w-[60%] pointer-events-none select-none">
          <img
            src="/images/ksg-hero-campus.jpg"
            alt="Kenya School of Government Embu Campus and Official Digital Certificate"
            decoding="async"
            fetchPriority="high"
            className="w-full h-full object-cover object-left"
          />
          {/* Seamless Left Forest-Green Feather Gradient */}
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(90deg, #0B4D25 0%, rgba(11,77,37,0.92) 7%, rgba(11,77,37,0.45) 16%, rgba(11,77,37,0) 28%)',
            }}
          />
        </div>

        {/* Left Background Subtle Deep Green Radial Depth */}
        <div
          className="absolute inset-y-0 left-0 w-full md:w-[46%] pointer-events-none"
          style={{
            background:
              'linear-gradient(135deg, #06381A 0%, #0B4D25 55%, #115E2E 100%)',
          }}
        />

        {/* Top-Left Kenyan Flag Curved Ribbon Accent */}
        <svg
          viewBox="0 0 260 155"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute top-0 left-0 w-44 sm:w-56 lg:w-64 h-auto pointer-events-none select-none z-10"
          aria-hidden="true"
        >
          {/* Black Stripe */}
          <path d="M0 0H122C94 34 54 64 0 82V0Z" fill="#111111" />
          {/* White Separator 1 */}
          <path d="M122 0H136C106 39 62 72 0 92V82C54 64 94 34 122 0Z" fill="#FFFFFF" />
          {/* Kenyan Red Stripe */}
          <path d="M136 0H180C144 49 84 90 0 116V92C62 72 106 39 136 0Z" fill="#B91C1C" />
          {/* White Separator 2 */}
          <path d="M180 0H194C155 55 92 98 0 126V116C84 90 144 49 180 0Z" fill="#FFFFFF" />
          {/* Kenyan Green Ribbon Tail */}
          <path d="M194 0H242C196 66 116 116 0 150V126C92 98 155 55 194 0Z" fill="#0F6A34" />
        </svg>

        {/* Hero Copy Overlay */}
        <div className="relative z-20 max-w-[1380px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-12 lg:py-14">
          <div className="max-w-lg lg:max-w-[500px] pl-2 sm:pl-6">
            <p className="text-lg sm:text-2xl font-bold text-white tracking-tight">
              Kenya School of Government
            </p>
            <h1 className="mt-1 text-4xl sm:text-[46px] lg:text-[50px] font-extrabold leading-[1.06] tracking-tight font-display">
              <span className="block text-[#F5D03B]">Online Certificate</span>
              <span className="block text-white">Management System</span>
            </h1>
            <p className="mt-4 text-sm sm:text-[17px] italic font-medium text-white/95 leading-snug max-w-md">
              Digitizing Certificate Issuance for a More Efficient and Transparent Service Delivery.
            </p>
            <div className="w-16 h-[2.5px] bg-[#F5D03B] mt-4 rounded-full" />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full border border-white/75 bg-white/10 backdrop-blur-[2px] text-white text-sm font-semibold">
                <MapPin className="w-4 h-4 text-white fill-white/25" />
                Embu Campus
              </span>
            </div>
          </div>

          {/* Compact Campus Photo on Mobile Only */}
          <div className="mt-6 md:hidden rounded-xl overflow-hidden border border-white/20 shadow-lg">
            <img
              src="/images/ksg-hero-campus.jpg"
              alt="Kenya School of Government Embu Campus"
              className="w-full h-48 object-cover"
            />
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* 4-COLUMN INSTITUTIONAL TRUST / FEATURE STRIP                        */}
      {/* =================================================================== */}
      <section className="bg-[#F6F8F7] border-b border-slate-200/90">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {FEATURES.map((f) => (
              <div key={f.title} className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-full bg-[#0E5528] flex items-center justify-center shrink-0 shadow-xs">
                  {f.icon}
                </div>
                <div>
                  <h2 className="text-[15px] font-bold text-slate-900 leading-tight">{f.title}</h2>
                  <p className="text-xs text-slate-600 mt-0.5">{f.subtitle}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* MAIN 3-COLUMN CONTENT BAND: OUR SERVICE | 6 PORTALS | VERIFY CARD   */}
      {/* =================================================================== */}
      <main className="flex-1 bg-white">
        <div className="max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-9 lg:py-11">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
            {/* LEFT: Our Service */}
            <div className="lg:col-span-3 flex flex-col justify-between pr-0 lg:pr-2">
              <div>
                <h2 className="text-[26px] font-extrabold text-[#0B4320] tracking-tight leading-tight">
                  Our Service
                </h2>
                <div className="w-16 h-[2.5px] bg-[#C89B2B] mt-2 mb-4 rounded-full" />
                <p className="text-sm text-slate-700 leading-relaxed">
                  The KSG Online Certificate Management System enables efficient processing, approval and digital
                  delivery of certificates for all training programmes at Embu Campus.
                </p>
              </div>
              <div className="mt-6">
                <button
                  type="button"
                  onClick={() => setActiveInfoModal('services')}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0E5528] hover:bg-[#0A401D] text-white text-sm font-bold shadow-sm transition-colors cursor-pointer"
                >
                  <span>Learn More</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* CENTER: Steps to Get Your Certificate (6 Color-Coded Process Cards — No Login Links) */}
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div>
                <h2 className="text-[24px] font-extrabold text-slate-900 tracking-tight leading-tight">
                  Steps to Get Your Certificate
                </h2>
                <div className="w-20 h-[2.5px] bg-[#C89B2B] mt-2 mb-4 rounded-full" />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-2.5 flex-1">
                {CERTIFICATE_STEPS.map((item) => (
                  <div
                    key={item.step}
                    className={`${item.bgClass} text-white rounded-xl px-2.5 py-4 flex flex-col items-center justify-between text-center shadow-sm min-h-[168px]`}
                  >
                    <div className="flex flex-col items-center">
                      <span
                        className={`mb-2.5 px-2 py-0.5 rounded-full bg-white ${item.badgeColor} text-[10px] font-extrabold tracking-wider shadow-2xs`}
                      >
                        STEP {item.step}
                      </span>
                      <div className="mb-2 opacity-95">{item.icon}</div>
                      <h3 className="text-[12.5px] font-extrabold leading-tight">{item.title}</h3>
                      <p className="text-[10.5px] text-white/90 leading-snug mt-1.5">{item.subtitle}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* RIGHT: Verify a Certificate Card */}
            <div className="lg:col-span-3">
              <div className="h-full bg-[#E6F4EC] border border-[#CBE7D6] rounded-2xl p-5 flex flex-col justify-between shadow-2xs">
                <div>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-[#0E5528] text-white flex items-center justify-center shrink-0">
                      <Search className="w-4 h-4 stroke-[2.5]" />
                    </div>
                    <h2 className="text-lg font-extrabold text-[#0B3D1D] leading-tight">
                      Verify a Certificate
                    </h2>
                  </div>
                  <p className="mt-3 text-xs text-slate-700 leading-relaxed">
                    Enter the certificate serial number or scan the QR code to verify its authenticity.
                  </p>
                </div>

                <form onSubmit={handleQuickVerify} className="mt-4 space-y-2.5">
                  <input
                    type="text"
                    value={serial}
                    onChange={(e) => setSerial(e.target.value)}
                    placeholder="Enter Serial Number..."
                    className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0E5528] focus:border-[#0E5528]"
                  />
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-lg bg-[#0E5528] hover:bg-[#0A401D] text-white text-sm font-bold flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer"
                  >
                    <Search className="w-4 h-4" />
                    <span>Verify</span>
                  </button>
                  <div className="pt-0.5 flex items-center justify-between text-[11px] text-[#0E5528]/80">
                    <span>Pilot demo serial:</span>
                    <button
                      type="button"
                      onClick={() => navigate('/verify/KSG-EMB-SLDP-2026-00001')}
                      className="font-mono font-bold underline hover:text-[#0A401D] cursor-pointer"
                    >
                      KSG-EMB-SLDP-2026-00001
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* =================================================================== */}
      {/* DEEP FOREST GREEN INSTITUTIONAL FOOTER WITH GOLD RIGHT WAVE ACCENT  */}
      {/* =================================================================== */}
      <footer className="relative bg-[#0A4320] text-white overflow-hidden">
        {/* Decorative Gold Wave Accent on Bottom-Right Edge */}
        <svg
          viewBox="0 0 280 56"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="absolute top-0 right-0 w-56 sm:w-72 h-auto pointer-events-none select-none"
          aria-hidden="true"
        >
          <path d="M280 0H120C178 4 226 14 280 30V0Z" fill="#D4A534" />
        </svg>

        <div className="relative z-10 max-w-[1380px] mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col md:flex-row items-center justify-between gap-4">
          {/* Left: KSG Official Logo */}
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-4">
            <div className="bg-white px-2.5 py-1.5 rounded-lg shadow-xs flex items-center">
              <img
                src="/images/ksg-logo.png"
                alt="Kenya School of Government"
                className="h-8 w-auto object-contain"
              />
            </div>
          </div>

          {/* Right: Social Badges + Copyright + Admin Portal Link */}
          <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-white/90">
            <div className="flex items-center gap-2">
              <a
                href="#contact"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveInfoModal('contact');
                }}
                aria-label="KSG Facebook"
                className="w-7 h-7 rounded-full bg-white text-[#0A4320] flex items-center justify-center font-extrabold text-xs hover:bg-[#F5D03B] transition-colors"
              >
                f
              </a>
              <a
                href="#contact"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveInfoModal('contact');
                }}
                aria-label="KSG X"
                className="w-7 h-7 rounded-full bg-white text-[#0A4320] flex items-center justify-center font-extrabold text-xs hover:bg-[#F5D03B] transition-colors"
              >
                𝕏
              </a>
              <a
                href="#contact"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveInfoModal('contact');
                }}
                aria-label="KSG YouTube"
                className="w-7 h-7 rounded-full bg-white text-[#0A4320] flex items-center justify-center font-extrabold text-[10px] hover:bg-[#F5D03B] transition-colors"
              >
                ▶
              </a>
              <a
                href="#contact"
                onClick={(e) => {
                  e.preventDefault();
                  setActiveInfoModal('contact');
                }}
                aria-label="KSG LinkedIn"
                className="w-7 h-7 rounded-full bg-white text-[#0A4320] flex items-center justify-center font-extrabold text-[11px] hover:bg-[#F5D03B] transition-colors"
              >
                in
              </a>
            </div>

            <span>© {new Date().getFullYear()} Kenya School of Government. All Rights Reserved.</span>

            <Link
              to="/login?role=admin"
              className="text-[11px] font-semibold text-[#F5D03B] hover:underline"
            >
              Admin Portal
            </Link>
          </div>
        </div>
      </footer>

      {/* =================================================================== */}
      {/* INTERACTIVE MODALS FOR ABOUT, SERVICES, FAQS, AND CONTACT           */}
      {/* =================================================================== */}
      <Modal
        open={activeInfoModal === 'about'}
        onClose={() => setActiveInfoModal(null)}
        title="About the KSG Online Certificate Management System"
        subtitle="Kenya School of Government — Embu Campus Pilot"
      >
        <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
          <p>
            The <strong>Kenya School of Government (KSG) Online Certificate Management System</strong> modernizes
            certificate processing, inter-departmental clearance, cryptographic digital signing, and online delivery,
            piloting at <strong>Embu Campus</strong> on a centralized multi-campus architecture.
          </p>
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 space-y-1.5">
            <p className="font-bold text-sm text-[#0E5528]">Enforced Institutional Approval Chain</p>
            <p className="font-semibold">
              Program Assistant Registration → Lecturer Academic Clearance + Finance Clearance → Campus ICT Certificate
              Generation → Campus Director Approval → Lower Kabete HQ Verification (Certificate Production Head →
              Senior Director, Academic Affairs Signature → Director General Final Approval & Dual Digital Signing) →
              Participant Online Download & QR Verification.
            </p>
          </div>
          <p className="text-xs text-slate-500">
            Built for expansion across Lower Kabete, Mombasa, Matuga, and Baringo campuses with strict campus-level data
            isolation and immutable audit logs.
          </p>
        </div>
      </Modal>

      <Modal
        open={activeInfoModal === 'services'}
        onClose={() => setActiveInfoModal(null)}
        title="Our Services & Automated Workflow"
        subtitle="End-to-End Digital Certificate Governance at Embu Campus"
      >
        <div className="space-y-3 text-xs text-slate-700">
          {[
            ['1. Participant Registration & Student Portal Enrollment', 'Program Assistants register trainees individually or in bulk (Excel/CSV) and automatically create their Student Portal logins.'],
            ['2. Academic Clearance', 'Assigned Lecturers verify training attendance, course completion, and academic requirements.'],
            ['3. Financial Clearance', 'Finance records fees & payment receipts (eCitizen, MPesa, EFT, Vouchers), auto-calculates outstanding balances, and approves fee clearance.'],
            ['4. ICT Eligibility & Generation', 'ICT verifies both clearances automatically, applies official KSG templates, generates unique serial numbers and QR codes, and submits drafts to the Director.'],
            ['5. Campus Director & Lower Kabete HQ Dual Approval', 'Campus Directors verify and forward campus submissions to Lower Kabete HQ, where the Head of Certificate Production checks all campuses, the Senior Director of Academic Affairs approves and adds their signature, and the Director General gives final approval with automatic dual digital signing.'],
            ['6. Online Delivery & Public Verification', 'Participants download signed PDFs online without visiting campus, and employers verify authenticity 24/7 via QR code, serial number, or PDF SHA-256 check.'],
          ].map(([title, desc]) => (
            <div key={title} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
              <p className="font-bold text-[#0E5528]">{title}</p>
              <p className="mt-0.5 text-slate-600">{desc}</p>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={activeInfoModal === 'faqs'}
        onClose={() => setActiveInfoModal(null)}
        title="Frequently Asked Questions"
        subtitle="KSG Online Certificate Management System"
      >
        <div className="space-y-3">
          {FAQS.map((item) => (
            <div key={item.q} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
              <p className="text-sm font-bold text-[#0E5528] flex items-start gap-2">
                <HelpCircle className="w-4 h-4 mt-0.5 shrink-0" /> {item.q}
              </p>
              <p className="text-xs text-slate-600 mt-1.5 pl-6 leading-relaxed">{item.a}</p>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={activeInfoModal === 'contact'}
        onClose={() => setActiveInfoModal(null)}
        title="Contact KSG Embu Campus"
        subtitle="Registry, ICT Support & Certificate Verification Inquiries"
      >
        <div className="space-y-4 text-sm text-slate-700">
          <div className="p-4 rounded-xl bg-[#E6F4EC] border border-[#CBE7D6] space-y-2.5 text-xs">
            <p className="text-sm font-bold text-[#0E5528]">Kenya School of Government — Embu Campus</p>
            <p className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#0E5528]" /> P.O. Box 402 – 60100, Embu, Kenya
            </p>
            <p className="flex items-center gap-2">
              <Phone className="w-4 h-4 text-[#0E5528]" /> +254 68 2231824
            </p>
            <p className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-[#0E5528]" /> embu@ksg.ac.ke / certificates@embu.ksg.ac.ke
            </p>
          </div>
          <p className="text-xs text-slate-500">
            For participant login assistance or name corrections prior to certificate issuance, please contact your
            assigned Program Assistant or the Embu Campus ICT Office.
          </p>
        </div>
      </Modal>
    </div>
  );
}
