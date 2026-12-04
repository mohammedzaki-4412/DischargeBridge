import { Link, Navigate, useLocation } from 'react-router-dom';
import { Loader2, ShieldAlert } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';

/**
 * Enforces an authenticated Supabase session for protected routes.
 * When `allowedRoles` is provided, also enforces role-based access.
 */
export default function ProtectedRoute({ children, allowedRoles = null }) {
  const { user, role, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm font-medium text-slate-700 shadow-2xs">
          <Loader2 className="h-5 w-5 animate-spin text-teal-600" aria-hidden="true" />
          <span>Checking session...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(role)) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-200 bg-red-50 p-6 text-red-950">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
          <div className="space-y-2">
            <h2 className="text-base font-bold">Hospital Staff Access Required</h2>
            <p className="text-sm leading-relaxed">
              Your current account role is <span className="font-semibold uppercase">{role}</span>.
              This portal requires one of: {allowedRoles.join(', ')}.
            </p>
            <Link
              to="/dashboard"
              className="inline-flex min-h-[40px] items-center rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Return to Patient Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
