import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { PublicLayout } from './layouts/PublicLayout.jsx';
import { AuthLayout } from './layouts/AuthLayout.jsx';
import { DashboardLayout } from './layouts/DashboardLayout.jsx';
import { AdminLayout } from './layouts/AdminLayout.jsx';
import { AdminRoute, ProtectedRoute, FullPageLoader } from './routes/guards.jsx';
import { ScrollToTop } from './routes/ScrollToTop.jsx';
import { ADMIN_PATH } from './config.js';

import { Landing } from './pages/public/Landing.jsx';
import { Docs } from './pages/public/Docs.jsx';
import { Releases } from './pages/public/Releases.jsx';
import { DownloadPage } from './pages/public/Download.jsx';
import { Feedback } from './pages/public/Feedback.jsx';
import { Privacy } from './pages/public/Privacy.jsx';
import { Terms } from './pages/public/Terms.jsx';
import { NotFound } from './pages/public/NotFound.jsx';

import { Login } from './pages/auth/Login.jsx';
import { Register } from './pages/auth/Register.jsx';
import { ForgotPassword } from './pages/auth/ForgotPassword.jsx';
import { ResetPassword } from './pages/auth/ResetPassword.jsx';

import { Overview } from './pages/dashboard/Overview.jsx';
import { Accounts } from './pages/dashboard/Accounts.jsx';
import { Subscription } from './pages/dashboard/Subscription.jsx';
import { Payment } from './pages/dashboard/Payment.jsx';
import { Profile } from './pages/dashboard/Profile.jsx';

const AdminLogin = lazy(() => import('./pages/portal/AdminLogin.jsx').then((m) => ({ default: m.AdminLogin })));
const AdminDashboard = lazy(() =>
  import('./pages/portal/AdminDashboard.jsx').then((m) => ({ default: m.AdminDashboard }))
);
const AdminUsers = lazy(() => import('./pages/portal/AdminUsers.jsx').then((m) => ({ default: m.AdminUsers })));
const AdminPlans = lazy(() => import('./pages/portal/AdminPlans.jsx').then((m) => ({ default: m.AdminPlans })));
const AdminLanding = lazy(() => import('./pages/portal/AdminLanding.jsx').then((m) => ({ default: m.AdminLanding })));
const AdminInviteCodes = lazy(() =>
  import('./pages/portal/AdminInviteCodes.jsx').then((m) => ({ default: m.AdminInviteCodes }))
);
const AdminAds = lazy(() => import('./pages/portal/AdminAds.jsx').then((m) => ({ default: m.AdminAds })));
const AdminFeedback = lazy(() =>
  import('./pages/portal/AdminFeedback.jsx').then((m) => ({ default: m.AdminFeedback }))
);
const AdminAccounts = lazy(() =>
  import('./pages/portal/AdminAccounts.jsx').then((m) => ({ default: m.AdminAccounts }))
);
const AdminReleases = lazy(() =>
  import('./pages/portal/AdminReleases.jsx').then((m) => ({ default: m.AdminReleases }))
);
const AdminDownloads = lazy(() =>
  import('./pages/portal/AdminDownloads.jsx').then((m) => ({ default: m.AdminDownloads }))
);
const AdminAuditLogs = lazy(() =>
  import('./pages/portal/AdminAuditLogs.jsx').then((m) => ({ default: m.AdminAuditLogs }))
);

export function App() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<FullPageLoader />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<Landing />} />
            <Route path="docs" element={<Docs />} />
            <Route path="releases" element={<Releases />} />
            <Route path="download" element={<DownloadPage />} />
            <Route path="feedback" element={<Feedback />} />
            <Route path="privacy" element={<Privacy />} />
            <Route path="terms" element={<Terms />} />
            <Route path="*" element={<NotFound />} />
          </Route>

          <Route element={<AuthLayout />}>
            <Route path="login" element={<Login />} />
            <Route path="register" element={<Register />} />
            <Route path="forgot-password" element={<ForgotPassword />} />
            <Route path="reset-password" element={<ResetPassword />} />
            <Route path={`${ADMIN_PATH}/login`} element={<AdminLogin />} />
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route path="app" element={<DashboardLayout />}>
              <Route index element={<Overview />} />
              <Route path="accounts" element={<Accounts />} />
              <Route path="subscription" element={<Subscription />} />
              <Route path="payment" element={<Payment />} />
              <Route path="profile" element={<Profile />} />
            </Route>
          </Route>

          <Route element={<AdminRoute />}>
            <Route path={ADMIN_PATH} element={<AdminLayout />}>
              <Route index element={<AdminDashboard />} />
              <Route path="users" element={<AdminUsers />} />
              <Route path="plans" element={<AdminPlans />} />
              <Route path="landing" element={<AdminLanding />} />
              <Route path="invite-codes" element={<AdminInviteCodes />} />
              <Route path="ads" element={<AdminAds />} />
              <Route path="feedback" element={<AdminFeedback />} />
              <Route path="accounts" element={<AdminAccounts />} />
              <Route path="releases" element={<AdminReleases />} />
              <Route path="downloads" element={<AdminDownloads />} />
              <Route path="audit-logs" element={<AdminAuditLogs />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </>
  );
}
