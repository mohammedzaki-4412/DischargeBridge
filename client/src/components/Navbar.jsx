import { Link } from 'react-router-dom';
import { Activity, Building2, HeartPulse, Menu } from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';

export default function Navbar({ onOpenMenu, apiStatus }) {
  const { role } = useAuth();
  const isStaff = ['clinician', 'coordinator', 'admin'].includes(role);

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open navigation menu"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 lg:hidden"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0 lg:hidden">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="truncate text-base font-bold tracking-tight text-slate-900">
              DischargeBridge
            </span>
          </Link>

          <div className="hidden lg:flex items-center gap-2 text-xs font-medium text-slate-500">
            <span
              className={`h-2 w-2 rounded-full ${
                apiStatus === 'online'
                  ? 'bg-emerald-500'
                  : apiStatus === 'offline'
                  ? 'bg-amber-500'
                  : 'bg-slate-300'
              }`}
              aria-hidden="true"
            />
            <span>
              {apiStatus === 'online'
                ? 'Hospital Integration API connected'
                : apiStatus === 'offline'
                ? 'API offline'
                : 'Checking API...'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isStaff ? (
            <Link
              to="/discharges"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
            >
              <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Hospital Discharges</span>
              <span className="sm:hidden">Discharges</span>
            </Link>
          ) : (
            <Link
              to="/check-in"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-600 px-3.5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-teal-700"
            >
              <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">Daily Check-In</span>
              <span className="sm:hidden">Check-In</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
