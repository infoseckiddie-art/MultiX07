import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { ADMIN_PATH } from '../config.js';
import { Spinner } from '../components/ui.jsx';
import { Link } from 'react-router-dom';

export function FullPageLoader() {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

export function ProtectedRoute() {
  const { user, initializing } = useAuth();
  const location = useLocation();
  if (initializing) return <FullPageLoader />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  return <Outlet />;
}

export function AdminRoute() {
  const { user, initializing } = useAuth();
  const location = useLocation();
  if (initializing) return <FullPageLoader />;
  if (!user) return <Navigate to={`${ADMIN_PATH}/login`} replace state={{ from: location.pathname }} />;
  if (user.role !== 'admin') {
    return (
      <div className="mx-auto flex min-h-[70vh] max-w-lg flex-col items-center justify-center px-4 text-center">
        <div className="mb-4 rounded-2xl bg-danger/10 p-3 text-danger">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <h1 className="text-2xl font-bold text-ink">403 — Not available</h1>
        <p className="mt-2 text-sm text-muted">This area is not available for your account.</p>
        <Link to="/app" className="btn-outline mt-6">
          Back to dashboard
        </Link>
      </div>
    );
  }
  return <Outlet />;
}
