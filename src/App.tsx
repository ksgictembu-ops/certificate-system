import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import type { RoleCode } from './types';

// Keep landing page eager for instant First Contentful Paint under 1M+ visitor load
import { LandingPage } from './pages/LandingPage';

// Lazy-load all secondary & portal pages so visitors download only the code for their route
const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const ForgotPasswordPage = lazy(() => import('./pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage })));
const PublicVerificationPage = lazy(() => import('./pages/PublicVerificationPage').then((m) => ({ default: m.PublicVerificationPage })));

const LowerKabetePortalPage = lazy(() => import('./pages/LowerKabetePortalPage').then((m) => ({ default: m.LowerKabetePortalPage })));
const LkCertificateHeadPage = lazy(() => import('./pages/LkCertificateHeadPage').then((m) => ({ default: m.LkCertificateHeadPage })));
const SeniorDirectorAcademicPage = lazy(() => import('./pages/SeniorDirectorAcademicPage').then((m) => ({ default: m.SeniorDirectorAcademicPage })));
const DirectorGeneralPage = lazy(() => import('./pages/DirectorGeneralPage').then((m) => ({ default: m.DirectorGeneralPage })));

const AdminDashboardPage = lazy(() => import('./pages/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage })));
const DirectorDashboardPage = lazy(() => import('./pages/DirectorDashboardPage').then((m) => ({ default: m.DirectorDashboardPage })));
const ProgramAssistantDashboardPage = lazy(() => import('./pages/ProgramAssistantDashboardPage').then((m) => ({ default: m.ProgramAssistantDashboardPage })));
const LecturerDashboardPage = lazy(() => import('./pages/LecturerDashboardPage').then((m) => ({ default: m.LecturerDashboardPage })));
const FinanceDashboardPage = lazy(() => import('./pages/FinanceDashboardPage').then((m) => ({ default: m.FinanceDashboardPage })));
const IctDashboardPage = lazy(() => import('./pages/IctDashboardPage').then((m) => ({ default: m.IctDashboardPage })));
const ParticipantDashboardPage = lazy(() => import('./pages/ParticipantDashboardPage').then((m) => ({ default: m.ParticipantDashboardPage })));

const ParticipantRegistrationPage = lazy(() => import('./pages/ParticipantRegistrationPage').then((m) => ({ default: m.ParticipantRegistrationPage })));
const ParticipantManagementPage = lazy(() => import('./pages/ParticipantManagementPage').then((m) => ({ default: m.ParticipantManagementPage })));
const AcademicClearancePage = lazy(() => import('./pages/AcademicClearancePage').then((m) => ({ default: m.AcademicClearancePage })));
const FinancialClearancePage = lazy(() => import('./pages/FinancialClearancePage').then((m) => ({ default: m.FinancialClearancePage })));
const CertificateGenerationPage = lazy(() => import('./pages/CertificateGenerationPage').then((m) => ({ default: m.CertificateGenerationPage })));
const CertificateTemplatesPage = lazy(() => import('./pages/CertificateTemplatesPage').then((m) => ({ default: m.CertificateTemplatesPage })));
const DirectorApprovalPage = lazy(() => import('./pages/DirectorApprovalPage').then((m) => ({ default: m.DirectorApprovalPage })));
const CertificateHistoryPage = lazy(() => import('./pages/CertificateHistoryPage').then((m) => ({ default: m.CertificateHistoryPage })));
const CertificateDownloadPage = lazy(() => import('./pages/CertificateDownloadPage').then((m) => ({ default: m.CertificateDownloadPage })));
const ReportsAnalyticsPage = lazy(() => import('./pages/ReportsAnalyticsPage').then((m) => ({ default: m.ReportsAnalyticsPage })));
const UserRoleManagementPage = lazy(() => import('./pages/UserRoleManagementPage').then((m) => ({ default: m.UserRoleManagementPage })));
const AdminClassManagementPage = lazy(() => import('./pages/AdminClassManagementPage').then((m) => ({ default: m.AdminClassManagementPage })));
const CampusManagementPage = lazy(() => import('./pages/CampusManagementPage').then((m) => ({ default: m.CampusManagementPage })));
const SystemSettingsPage = lazy(() => import('./pages/SystemSettingsPage').then((m) => ({ default: m.SystemSettingsPage })));
const AuditLogsPage = lazy(() => import('./pages/AuditLogsPage').then((m) => ({ default: m.AuditLogsPage })));

function RouteFallback() {
  return (
    <div className="min-h-[60vh] flex items-center justify-center bg-[#F6F8F7]">
      <div className="text-center space-y-2">
        <div className="w-8 h-8 border-4 border-[#0E5528] border-t-transparent rounded-full animate-spin mx-auto" />
        <p className="text-xs font-semibold text-slate-500">Loading KSG Certificate Portal...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ roles, children }: { roles?: RoleCode[]; children: React.ReactNode }) {
  const { user, loading, hasRole, homeRoute } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8F7]">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-4 border-[#0E5528] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">Verifying Secure Session...</p>
        </div>
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  if (roles && roles.length > 0 && !roles.some((r) => hasRole(r))) {
    return <Navigate to={homeRoute} replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          {/* Public Pages */}
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/verify" element={<PublicVerificationPage />} />
          <Route path="/verify/:serial" element={<PublicVerificationPage />} />
          <Route path="/lower-kabete" element={<LowerKabetePortalPage />} />

          {/* Authenticated Portal Shell */}
          <Route
            element={
              <ProtectedRoute>
                <AppShell />
              </ProtectedRoute>
            }
          >
            {/* 7 Role Dashboards */}
            <Route path="/admin" element={<ProtectedRoute roles={['admin']}><AdminDashboardPage /></ProtectedRoute>} />
            <Route path="/director" element={<ProtectedRoute roles={['director']}><DirectorDashboardPage /></ProtectedRoute>} />
            <Route path="/program-assistant" element={<ProtectedRoute roles={['program_assistant']}><ProgramAssistantDashboardPage /></ProtectedRoute>} />
            <Route path="/lecturer" element={<ProtectedRoute roles={['lecturer']}><LecturerDashboardPage /></ProtectedRoute>} />
            <Route path="/finance" element={<ProtectedRoute roles={['finance']}><FinanceDashboardPage /></ProtectedRoute>} />
            <Route path="/ict" element={<ProtectedRoute roles={['ict']}><IctDashboardPage /></ProtectedRoute>} />
            <Route path="/participant" element={<ProtectedRoute roles={['participant']}><ParticipantDashboardPage /></ProtectedRoute>} />

            {/* Participant Registry */}
            <Route path="/participants/register" element={<ProtectedRoute roles={['admin', 'program_assistant', 'ict']}><ParticipantRegistrationPage /></ProtectedRoute>} />
            <Route path="/participants" element={<ProtectedRoute roles={['admin', 'program_assistant', 'ict', 'director']}><ParticipantManagementPage /></ProtectedRoute>} />

            {/* Independent Academic & Financial Clearances */}
            <Route path="/academic-clearance" element={<ProtectedRoute roles={['admin', 'lecturer']}><AcademicClearancePage /></ProtectedRoute>} />
            <Route path="/financial-clearance" element={<ProtectedRoute roles={['admin', 'finance']}><FinancialClearancePage /></ProtectedRoute>} />

            {/* ICT Generation, Templates, Director Approval, History & Download */}
            <Route path="/certificates/generate" element={<ProtectedRoute roles={['admin', 'ict']}><CertificateGenerationPage /></ProtectedRoute>} />
            <Route path="/certificates/templates" element={<ProtectedRoute roles={['admin', 'ict']}><CertificateTemplatesPage /></ProtectedRoute>} />
            <Route path="/director/approvals" element={<ProtectedRoute roles={['director']}><DirectorApprovalPage /></ProtectedRoute>} />
            <Route path="/certificates/history" element={<ProtectedRoute roles={['admin', 'director', 'ict', 'program_assistant', 'lk_certificate_head', 'senior_director_academic', 'director_general']}><CertificateHistoryPage /></ProtectedRoute>} />
            <Route path="/certificates/download" element={<ProtectedRoute roles={['participant', 'admin', 'director', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general']}><CertificateDownloadPage /></ProtectedRoute>} />

            {/* Lower Kabete HQ — 3-Stage National Certificate Verification & Dual Digital Signing */}
            <Route path="/lower-kabete/certificate-head" element={<ProtectedRoute roles={['admin', 'lk_certificate_head']}><LkCertificateHeadPage /></ProtectedRoute>} />
            <Route path="/lower-kabete/senior-director-academic" element={<ProtectedRoute roles={['admin', 'senior_director_academic']}><SeniorDirectorAcademicPage /></ProtectedRoute>} />
            <Route path="/lower-kabete/director-general" element={<ProtectedRoute roles={['admin', 'director_general']}><DirectorGeneralPage /></ProtectedRoute>} />

            {/* Administration, Analytics & Governance */}
            <Route path="/reports" element={<ProtectedRoute roles={['admin', 'director', 'ict', 'finance', 'lk_certificate_head', 'senior_director_academic', 'director_general']}><ReportsAnalyticsPage /></ProtectedRoute>} />
            <Route path="/admin/users" element={<ProtectedRoute roles={['admin']}><UserRoleManagementPage /></ProtectedRoute>} />
            <Route path="/admin/classes" element={<ProtectedRoute roles={['admin']}><AdminClassManagementPage /></ProtectedRoute>} />
            <Route path="/admin/campuses" element={<ProtectedRoute roles={['admin']}><CampusManagementPage /></ProtectedRoute>} />
            <Route path="/admin/settings" element={<ProtectedRoute roles={['admin']}><SystemSettingsPage /></ProtectedRoute>} />
            <Route path="/admin/audit-logs" element={<ProtectedRoute roles={['admin', 'director', 'ict', 'lk_certificate_head', 'senior_director_academic', 'director_general']}><AuditLogsPage /></ProtectedRoute>} />
          </Route>

          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

export default App;
