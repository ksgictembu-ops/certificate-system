import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Bell,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  CreditCard,
  Download,
  FileBadge2,
  FileCheck2,
  FileClock,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_META, formatDateTime } from '../lib/constants';
import { api } from '../lib/api';
import { preloadRoute } from '../lib/routePreload';
import type { RoleCode } from '../types';

interface NavItem {
  to: string;
  label: string;
  icon: React.ReactNode;
  roles: RoleCode[];
  section: string;
}

const NAV_ITEMS: NavItem[] = [
  // Dashboards
  { to: '/admin', label: 'Admin Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['admin'], section: 'Overview' },
  { to: '/director', label: 'Director Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['director'], section: 'Overview' },
  { to: '/program-assistant', label: 'PA Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['program_assistant'], section: 'Overview' },
  { to: '/lecturer', label: 'Lecturer Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['lecturer'], section: 'Overview' },
  { to: '/finance', label: 'Finance Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['finance'], section: 'Overview' },
  { to: '/ict', label: 'ICT Dashboard', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['ict'], section: 'Overview' },
  { to: '/participant', label: 'Participant Portal', icon: <LayoutDashboard className="w-4 h-4" />, roles: ['participant'], section: 'Overview' },

  // Workflow modules
  { to: '/participants/register', label: 'Register Participants', icon: <UserPlus className="w-4 h-4" />, roles: ['admin', 'program_assistant', 'ict'], section: 'Participant Registry' },
  { to: '/participants', label: 'Participant Management', icon: <Users className="w-4 h-4" />, roles: ['admin', 'program_assistant', 'ict', 'director'], section: 'Participant Registry' },

  { to: '/academic-clearance', label: 'Academic Clearance', icon: <ClipboardCheck className="w-4 h-4" />, roles: ['admin', 'lecturer'], section: 'Clearances' },
  { to: '/financial-clearance', label: 'Financial Clearance', icon: <CreditCard className="w-4 h-4" />, roles: ['admin', 'finance'], section: 'Clearances' },

  { to: '/certificates/generate', label: 'Certificate Generation', icon: <Sparkles className="w-4 h-4" />, roles: ['admin', 'ict'], section: 'Certificates' },
  { to: '/certificates/templates', label: 'Certificate Templates', icon: <FileBadge2 className="w-4 h-4" />, roles: ['admin', 'ict'], section: 'Certificates' },
  { to: '/director/approvals', label: 'Campus Director Approvals', icon: <FileCheck2 className="w-4 h-4" />, roles: ['director'], section: 'Certificates' },
  { to: '/certificates/history', label: 'Certificate History', icon: <FileClock className="w-4 h-4" />, roles: ['admin', 'director', 'ict', 'program_assistant', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Certificates' },
  { to: '/certificates/download', label: 'Download Certificates', icon: <Download className="w-4 h-4" />, roles: ['participant', 'admin', 'director', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Certificates' },

  // Lower Kabete National Headquarters — 3-Stage Dual-Signature Pipeline
  { to: '/lower-kabete', label: 'Lower Kabete HQ Hub', icon: <Building2 className="w-4 h-4" />, roles: ['admin', 'director', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Lower Kabete HQ' },
  { to: '/lower-kabete/certificate-head', label: 'LK Certificate Head', icon: <FileBadge2 className="w-4 h-4" />, roles: ['admin', 'lk_certificate_head'], section: 'Lower Kabete HQ' },
  { to: '/lower-kabete/senior-director-academic', label: 'Senior Dir. Academic', icon: <GraduationCap className="w-4 h-4" />, roles: ['admin', 'senior_director_academic'], section: 'Lower Kabete HQ' },
  { to: '/lower-kabete/director-general', label: 'Director General', icon: <UserCheck className="w-4 h-4" />, roles: ['admin', 'director_general'], section: 'Lower Kabete HQ' },

  // Analytics & Administration
  { to: '/reports', label: 'Reports & Analytics', icon: <BarChart3 className="w-4 h-4" />, roles: ['admin', 'director', 'ict', 'finance', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Governance' },
  { to: '/admin/users', label: 'Users & Roles', icon: <Users className="w-4 h-4" />, roles: ['admin'], section: 'Governance' },
  { to: '/admin/classes', label: 'Class Assignments', icon: <GraduationCap className="w-4 h-4" />, roles: ['admin'], section: 'Governance' },
  { to: '/admin/campuses', label: 'Campus Management', icon: <Building2 className="w-4 h-4" />, roles: ['admin'], section: 'Governance' },
  { to: '/admin/settings', label: 'System Settings', icon: <Settings className="w-4 h-4" />, roles: ['admin'], section: 'Governance' },
  { to: '/admin/audit-logs', label: 'Audit Logs', icon: <FileSpreadsheet className="w-4 h-4" />, roles: ['admin', 'director', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Governance' },

  // Public verification shortcut
  { to: '/verify', label: 'Verify Certificate', icon: <ShieldCheck className="w-4 h-4" />, roles: ['admin', 'director', 'program_assistant', 'lecturer', 'finance', 'ict', 'participant', 'lk_certificate_head', 'senior_director_academic', 'director_general'], section: 'Verification' },
];

export function AppShell() {
  const { user, logout, notifications, unreadCount, refreshNotifications, hasRole } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  if (!user) return null;

  const visibleItems = NAV_ITEMS.filter((item) => item.roles.some((r) => hasRole(r)));
  const groupedSections = Array.from(new Set(visibleItems.map((i) => i.section)));

  async function handleLogout() {
    await logout();
    navigate('/login');
  }

  async function handleMarkAllRead() {
    await api.markAllNotificationsRead();
    await refreshNotifications();
  }

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
      {groupedSections.map((section) => {
        const items = visibleItems.filter((i) => i.section === section);
        return (
          <div key={section}>
            {!collapsed || isMobile ? (
              <p className="px-3 mb-1.5 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                {section}
              </p>
            ) : null}
            <div className="space-y-1">
              {items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/admin' || item.to === '/director' || item.to === '/ict' || item.to === '/participants' || item.to === '/lower-kabete'}
                  onClick={() => isMobile && setMobileOpen(false)}
                  onMouseEnter={() => preloadRoute(item.to)}
                  onFocus={() => preloadRoute(item.to)}
                  title={collapsed && !isMobile ? item.label : undefined}
                  className={({ isActive }) =>
                    `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                      isActive
                        ? 'bg-[#156E36] text-white shadow-xs border-l-[3px] border-[#F5D03B]'
                        : 'text-emerald-100/85 hover:text-white hover:bg-white/10'
                    }`
                  }
                >
                  <span className="shrink-0">{item.icon}</span>
                  {!collapsed || isMobile ? <span className="truncate">{item.label}</span> : null}
                </NavLink>
              ))}
            </div>
          </div>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8F7]">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden lg:flex flex-col bg-[#0A4320] text-white shrink-0 transition-all duration-200 border-r border-[#C89B2B]/30 ${
          collapsed ? 'w-20' : 'w-68'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
          <Link to={ROLE_META[user.role]?.homeRoute || '/'} className="flex items-center gap-2.5 min-w-0">
            <div className="bg-white rounded-lg px-2 py-1 shrink-0 shadow-xs flex items-center justify-center">
              <img
                src="/images/ksg-logo.png"
                alt="Kenya School of Government"
                className={collapsed ? 'h-6 w-auto object-contain' : 'h-7 w-auto object-contain'}
              />
            </div>
            {!collapsed ? (
              <div className="min-w-0">
                <p className="text-xs font-bold tracking-tight truncate">Certificates</p>
                <p className="text-[10px] text-[#F5D03B] truncate">{user.campus_name || 'Embu Campus'}</p>
              </div>
            ) : null}
          </Link>
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10"
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>

        {renderNavLinks(false)}

        <div className="p-3 border-t border-white/10">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-rose-200 hover:text-white hover:bg-rose-500/20 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            {!collapsed ? <span>Sign Out</span> : null}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/60" onClick={() => setMobileOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] bg-[#0A4320] text-white flex flex-col z-10">
            <div className="h-16 px-4 flex items-center justify-between border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <div className="bg-white rounded-md px-2 py-1">
                  <img src="/images/ksg-logo.png" alt="KSG" className="h-6 w-auto object-contain" />
                </div>
                <span className="font-bold text-xs">Certificate Portal</span>
              </div>
              <button type="button" onClick={() => setMobileOpen(false)} className="p-1.5 text-slate-300">
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderNavLinks(true)}
            <div className="p-3 border-t border-white/10">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-rose-200 hover:bg-rose-500/20"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          </aside>
        </div>
      ) : null}

      {/* Main Content Wrapper */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar with Signature KSG Gold Bottom Accent Border */}
        <header className="sticky top-0 z-30 h-16 bg-white border-b-[3px] border-[#C89B2B] px-4 sm:px-6 flex items-center justify-between gap-4 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden sm:flex items-center gap-2 text-xs font-medium text-slate-600">
              <span className="px-2.5 py-1 rounded-md bg-[#E6F4EC] text-[#0E5528] font-bold border border-[#CBE7D6]">
                {user.campus_name || 'KSG Embu Campus'}
              </span>
              <span className={`px-2.5 py-1 rounded-md font-semibold ${ROLE_META[user.role]?.badgeClass || 'bg-slate-100 text-slate-800'}`}>
                {ROLE_META[user.role]?.label || user.role}
              </span>
              {api.provider === 'local' ? (
                <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FBF6E8] text-[#8E6710] border border-[#E5C97B] text-[11px] font-semibold">
                  Embu Pilot Local DB
                </span>
              ) : (
                <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold">
                  Supabase Cloud Live
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                className="relative p-2 rounded-lg text-slate-600 hover:bg-slate-100 transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 ? (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                ) : null}
              </button>

              {notifOpen ? (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden z-40">
                  <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                    <span className="text-sm font-bold text-slate-900">Notifications ({unreadCount} unread)</span>
                    {unreadCount > 0 ? (
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="text-xs font-semibold text-[#0E5528] hover:underline"
                      >
                        Mark all read
                      </button>
                    ) : null}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-6 text-center text-sm text-slate-500">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={async () => {
                            if (!n.is_read) {
                              await api.markNotificationRead(n.id);
                              await refreshNotifications();
                            }
                            setNotifOpen(false);
                            if (n.portal_link) navigate(n.portal_link);
                          }}
                          className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                            !n.is_read ? 'bg-sky-50/50' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-semibold text-slate-900">{n.title}</p>
                            {!n.is_read ? <span className="w-2 h-2 rounded-full bg-sky-600 mt-1 shrink-0" /> : null}
                          </div>
                          <p className="text-xs text-slate-600 mt-1 line-clamp-2">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1.5">
                            {formatDateTime(n.created_at)} • via {n.channel.toUpperCase()}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              ) : null}
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2.5 pl-2 pr-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors"
              >
                <div className="w-8 h-8 rounded-full bg-[#0E5528] text-[#F5D03B] flex items-center justify-center text-xs font-bold">
                  {user.full_name
                    .split(' ')
                    .slice(0, 2)
                    .map((w) => w[0])
                    .join('')
                    .toUpperCase()}
                </div>
                <div className="hidden md:block text-left">
                  <p className="text-xs font-semibold text-slate-900 leading-tight max-w-40 truncate">{user.full_name}</p>
                  <p className="text-[11px] text-slate-500 leading-tight max-w-40 truncate">{user.email}</p>
                </div>
              </button>

              {profileOpen ? (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-xl border border-slate-200 p-3 z-40">
                  <div className="pb-2.5 border-b border-slate-100">
                    <p className="text-sm font-bold text-slate-900">{user.full_name}</p>
                    <p className="text-xs text-slate-500">{user.designation || user.role_name}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{user.staff_number || user.email}</p>
                  </div>
                  <div className="pt-2 space-y-1">
                    <Link
                      to="/verify"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 rounded-lg"
                    >
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" /> Public Verification Portal
                    </Link>
                    <button
                      type="button"
                      onClick={handleLogout}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 rounded-lg"
                    >
                      <LogOut className="w-4 h-4" /> Sign Out
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {/* Page Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>

        {/* Footer matching Landing Page */}
        <footer className="border-t-2 border-[#C89B2B] bg-[#0A4320] text-emerald-100/90 px-6 py-3 text-xs flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>© {new Date().getFullYear()} Kenya School of Government — Embu Campus Pilot. All Rights Reserved.</span>
          <span className="text-[#F5D03B] font-semibold">Online Certificate Management System</span>
        </footer>
      </div>
    </div>
  );
}
