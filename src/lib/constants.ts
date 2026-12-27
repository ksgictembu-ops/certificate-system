import type { RoleCode } from '../types';

export const ROLE_META: Record<
  RoleCode,
  { label: string; shortLabel: string; homeRoute: string; description: string; badgeClass: string }
> = {
  admin: {
    label: 'System Administrator',
    shortLabel: 'Admin',
    homeRoute: '/admin',
    description: 'Multi-campus governance, user & role control, analytics, and audit logs',
    badgeClass: 'bg-[#0A4320] text-[#F5D03B]',
  },
  director: {
    label: 'Campus Director',
    shortLabel: 'Director',
    homeRoute: '/director',
    description: 'Final certificate approval authority & exclusive digital signing',
    badgeClass: 'bg-[#0E5528] text-white',
  },
  program_assistant: {
    label: 'Program Assistant',
    shortLabel: 'Program Asst',
    homeRoute: '/program-assistant',
    description: 'Individual & bulk participant registration, corrections, and tracking',
    badgeClass: 'bg-[#1565B8]/10 text-[#1565B8]',
  },
  lecturer: {
    label: 'Lecturer',
    shortLabel: 'Lecturer',
    homeRoute: '/lecturer',
    description: 'Attendance verification, course completion, and academic clearance',
    badgeClass: 'bg-[#4A1C6B]/10 text-[#4A1C6B]',
  },
  finance: {
    label: 'Finance Officer',
    shortLabel: 'Finance',
    homeRoute: '/finance',
    description: 'Programme fee ledger, payment receipts, balance calculation & clearance',
    badgeClass: 'bg-[#DF6D09]/10 text-[#B85605]',
  },
  ict: {
    label: 'ICT Officer',
    shortLabel: 'ICT',
    homeRoute: '/ict',
    description: 'Eligibility checks, template management, generation & Director submission',
    badgeClass: 'bg-[#059678]/10 text-[#04785F]',
  },
  participant: {
    label: 'Student / Participant',
    shortLabel: 'Participant',
    homeRoute: '/participant',
    description: 'Track academic & financial clearance and download signed certificates',
    badgeClass: 'bg-[#E6F4EC] text-[#0E5528]',
  },
  lk_certificate_head: {
    label: 'Lower Kabete — Certificate Head',
    shortLabel: 'LK Cert Head',
    homeRoute: '/lower-kabete/certificate-head',
    description: 'Verifies certificates from Campus Directors across Kenya and submits to Senior Director Academic Affairs',
    badgeClass: 'bg-[#059678] text-white',
  },
  senior_director_academic: {
    label: 'Lower Kabete — Senior Director Academic Affairs',
    shortLabel: 'Senior Dir. Academic',
    homeRoute: '/lower-kabete/senior-director-academic',
    description: 'Approves certificates, embeds Senior Director Academic Affairs signature, and forwards to Director General',
    badgeClass: 'bg-[#4A1C6B] text-white',
  },
  director_general: {
    label: 'Lower Kabete — Director General',
    shortLabel: 'Director General',
    homeRoute: '/lower-kabete/director-general',
    description: 'Final approving authority; embeds Director General signature alongside SDAA signature and releases to Participant Portal',
    badgeClass: 'bg-[#0A4320] text-[#F5D03B]',
  },
};

export const WORKFLOW_STATUSES = [
  'Participant Registered',
  'Awaiting Academic Clearance',
  'Academic Clearance Rejected',
  'Awaiting Financial Clearance',
  'Financial Clearance Rejected',
  'Awaiting ICT Processing',
  'Eligible for Certificate Generation',
  'Certificate Draft',
  'Awaiting Director Approval',
  'Director Rejected',
  'Awaiting Lower Kabete Verification',
  'Lower Kabete Rejected',
  'Awaiting Senior Director Academic Affairs',
  'Senior Director Academic Rejected',
  'Awaiting Director General Approval',
  'Director General Rejected',
  'Approved and Digitally Signed',
  'Certificate Available for Download',
] as const;

export const DEMO_ACCOUNTS: Array<{
  role: RoleCode;
  label: string;
  email: string;
  regNo?: string;
  password: string;
  notes: string;
}> = [
  {
    role: 'admin',
    label: 'System Administrator [DEMO]',
    email: 'admin.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Full Embu Campus + Multi-Campus Admin',
  },
  {
    role: 'director',
    label: 'Campus Director — Embu [DEMO]',
    email: 'director.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Campus Approval -> Forwards to Lower Kabete HQ',
  },
  {
    role: 'lk_certificate_head',
    label: 'Lower Kabete — Certificate Head [DEMO]',
    email: 'lk.head.demo@ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Checks certificates from all Campus Directors -> Forwards to SDAA',
  },
  {
    role: 'senior_director_academic',
    label: 'Lower Kabete — Senior Director Academic Affairs [DEMO]',
    email: 'sdaa.demo@ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Approves & Adds SDAA Signature -> Forwards to Director General',
  },
  {
    role: 'director_general',
    label: 'Lower Kabete — Director General [DEMO]',
    email: 'dg.demo@ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Final Approval + Dual-Signed PDF (SDAA + DG) -> Participant Portal',
  },
  {
    role: 'program_assistant',
    label: 'Program Assistant 1 — Class A [DEMO]',
    email: 'pa.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Assigned to SLDP-A, SMC-A, PFM-A, M&E-A classes',
  },
  {
    role: 'program_assistant',
    label: 'Program Assistant 2 — SLDP Class B [DEMO]',
    email: 'pa2.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Assigned strictly to SLDP-2026-B class',
  },
  {
    role: 'lecturer',
    label: 'Lecturer 1 — SLDP & SMC [DEMO]',
    email: 'lecturer1.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Assigned to SLDP & SMC only',
  },
  {
    role: 'lecturer',
    label: 'Lecturer 2 — PFM & M&E [DEMO]',
    email: 'lecturer2.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Assigned to PFM & M&E only',
  },
  {
    role: 'finance',
    label: 'Finance Officer [DEMO]',
    email: 'finance.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Fees, Payments & Financial Clearance',
  },
  {
    role: 'ict',
    label: 'ICT Officer [DEMO]',
    email: 'ict.demo@embu.ksg.ac.ke',
    password: 'KsgPilot@2026!',
    notes: 'Eligibility, Generation & Templates',
  },
  {
    role: 'participant',
    label: 'Participant — Signed Cert [DEMO]',
    email: 'amina.hassan.demo@participants.ksg.ac.ke',
    regNo: 'KSG/EMB/2026/001',
    password: 'KsgPilot@2026!',
    notes: 'Downloadable Signed SLDP Certificate',
  },
];

export function formatKes(amount: number | undefined | null): string {
  if (amount === undefined || amount === null || Number.isNaN(Number(amount))) return 'KES 0.00';
  return `KES ${Number(amount).toLocaleString('en-KE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDate(value: string | undefined | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-KE', { year: 'numeric', month: 'short', day: '2-digit' });
}

export function formatDateTime(value: string | undefined | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-KE', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function statusBadgeStyle(status: string | undefined | null): string {
  switch (status) {
    case 'Approved':
    case 'Fully Paid':
    case 'Approved and Digitally Signed':
    case 'Certificate Available for Download':
    case 'valid':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Eligible for Certificate Generation':
      return 'bg-teal-50 text-teal-800 border-teal-200';
    case 'Awaiting Director Approval':
    case 'Awaiting Lower Kabete Verification':
    case 'Awaiting Senior Director Academic Affairs':
    case 'Awaiting Director General Approval':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'Certificate Draft':
    case 'Awaiting ICT Processing':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    case 'Partially Paid':
    case 'Pending':
    case 'Participant Registered':
    case 'Awaiting Academic Clearance':
    case 'Awaiting Financial Clearance':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Rejected':
    case 'Academic Clearance Rejected':
    case 'Financial Clearance Rejected':
    case 'Director Rejected':
    case 'Lower Kabete Rejected':
    case 'Senior Director Academic Rejected':
    case 'Director General Rejected':
    case 'invalid':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}
