// Shared lazy route importers for React.lazy + instant hover/focus/idle chunk prefetching

export const routeLoaders = {
  '/login': () => import('../pages/LoginPage'),
  '/forgot-password': () => import('../pages/ForgotPasswordPage'),
  '/verify': () => import('../pages/PublicVerificationPage'),
  '/lower-kabete': () => import('../pages/LowerKabetePortalPage'),
  '/lower-kabete/certificate-head': () => import('../pages/LkCertificateHeadPage'),
  '/lower-kabete/senior-director-academic': () => import('../pages/SeniorDirectorAcademicPage'),
  '/lower-kabete/director-general': () => import('../pages/DirectorGeneralPage'),
  '/admin': () => import('../pages/AdminDashboardPage'),
  '/director': () => import('../pages/DirectorDashboardPage'),
  '/program-assistant': () => import('../pages/ProgramAssistantDashboardPage'),
  '/lecturer': () => import('../pages/LecturerDashboardPage'),
  '/finance': () => import('../pages/FinanceDashboardPage'),
  '/ict': () => import('../pages/IctDashboardPage'),
  '/participant': () => import('../pages/ParticipantDashboardPage'),
  '/participants/register': () => import('../pages/ParticipantRegistrationPage'),
  '/participants': () => import('../pages/ParticipantManagementPage'),
  '/academic-clearance': () => import('../pages/AcademicClearancePage'),
  '/financial-clearance': () => import('../pages/FinancialClearancePage'),
  '/certificates/generate': () => import('../pages/CertificateGenerationPage'),
  '/certificates/templates': () => import('../pages/CertificateTemplatesPage'),
  '/director/approvals': () => import('../pages/DirectorApprovalPage'),
  '/certificates/history': () => import('../pages/CertificateHistoryPage'),
  '/certificates/download': () => import('../pages/CertificateDownloadPage'),
  '/reports': () => import('../pages/ReportsAnalyticsPage'),
  '/admin/users': () => import('../pages/UserRoleManagementPage'),
  '/admin/classes': () => import('../pages/AdminClassManagementPage'),
  '/admin/campuses': () => import('../pages/CampusManagementPage'),
  '/admin/settings': () => import('../pages/SystemSettingsPage'),
  '/admin/audit-logs': () => import('../pages/AuditLogsPage'),
} as const;

export type PreloadableRoute = keyof typeof routeLoaders;

const preloaded = new Set<string>();

export function preloadRoute(path: string) {
  const clean = path.split('?')[0].replace(/\/+$/, '') || '/';
  const key = (clean.startsWith('/verify/') ? '/verify' : clean) as PreloadableRoute;
  if (preloaded.has(key)) return;
  const loader = routeLoaders[key];
  if (!loader) return;
  preloaded.add(key);
  loader().catch(() => {
    preloaded.delete(key);
  });
}
