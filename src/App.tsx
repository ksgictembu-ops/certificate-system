import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { AppShell } from './components/AppShell';
import type { RoleCode } from './types';

// Public & Auth Pages (1, 2, 3, 20)
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { PublicVerificationPage } from './pages/PublicVerificationPage';

// Lower Kabete National Headquarters Hub & 3 Final Approval Portals
import { LowerKabetePortalPage } from './pages/LowerKabetePortalPage';
import { LkCertificateHeadPage } from './pages/LkCertificateHeadPage';
import { SeniorDirectorAcademicPage } from './pages/SeniorDirectorAcademicPage';
import { DirectorGeneralPage } from './pages/DirectorGeneralPage';

// Role Dashboards (4, 5, 6, 7, 8, 9, 10)
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { DirectorDashboardPage } from './pages/DirectorDashboardPage';
import { ProgramAssistantDashboardPage } from './pages/ProgramAssistantDashboardPage';
import { LecturerDashboardPage } from './pages/LecturerDashboardPage';
import { FinanceDashboardPage } from './pages/FinanceDashboardPage';
import { IctDashboardPage } from './pages/IctDashboardPage';
import { ParticipantDashboardPage } from './pages/ParticipantDashboardPage';

// Core Workflow & Administration Pages (11–19, 21–25)
import { ParticipantRegistrationPage } from './pages/ParticipantRegistrationPage';
import { ParticipantManagementPage } from './pages/ParticipantManagementPage';
import { AcademicClearancePage } from './pages/AcademicClearancePage';
import { FinancialClearancePage } from './pages/FinancialClearancePage';
import { CertificateGenerationPage } from './pages/CertificateGenerationPage';
import { CertificateTemplatesPage } from './pages/CertificateTemplatesPage';
import { DirectorApprovalPage } from './pages/DirectorApprovalPage';
import { CertificateHistoryPage } from './pages/CertificateHistoryPage';
import { CertificateDownloadPage } from './pages/CertificateDownloadPage';
import { ReportsAnalyticsPage } from './pages/ReportsAnalyticsPage';
import { UserRoleManagementPage } from './pages/UserRoleManagementPage';
import { AdminClassManagementPage } from './pages/AdminClassManagementPage';
import { CampusManagementPage } from './pages/CampusManagementPage';
import { SystemSettingsPage } from './pages/SystemSettingsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';

function ProtectedRoute({ roles, children }: { roles?: RoleCode[]; children: React.ReactNode }) {
  const { user, loading, hasRole, homeRoute } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-4 border-[#0E5528] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">Loading KSG Certificate Portal...</p>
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
    </BrowserRouter>
  );
}

export default App;
