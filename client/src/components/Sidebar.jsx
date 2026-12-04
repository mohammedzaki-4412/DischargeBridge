import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  HeartHandshake,
  BellRing,
  MessageSquareText,
  LogOut,
  HeartPulse,
  X,
  Activity,
  Building2,
  Stethoscope,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../hooks/useAuth.jsx';

const PATIENT_NAV_ITEMS = [
  { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/check-in', label: 'Daily Check-In', icon: Activity },
  { to: '/plan', label: 'Recovery Plan', icon: HeartHandshake },
  { to: '/reminders', label: 'Reminders', icon: BellRing },
  { to: '/chat', label: 'Document Chatbot', icon: MessageSquareText },
];

const STAFF_NAV_ITEMS = [
  { to: '/discharges', label: 'Hospital Discharges', icon: Building2 },
  { to: '/clinician', label: 'Clinician Review', icon: Stethoscope },
  { to: '/coordinator', label: 'Coordinator Hub', icon: ShieldCheck },
];

export default function Sidebar({ isOpen, onClose }) {
  const { user, role, demoRoleSwitchEnabled, switchDemoRole, signOut } = useAuth();
  const navigate = useNavigate();
  const [switchingRole, setSwitchingRole] = useState(false);

  const displayName =
    user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'Patient';
  const isStaff = ['clinician', 'coordinator', 'admin'].includes(role);

  async function handleSignOut() {
    await signOut();
    onClose();
    navigate('/login', { replace: true });
  }

  async function handleRoleChange(nextRole) {
    if (switchingRole || nextRole === role) return;
    setSwitchingRole(true);
    try {
      await switchDemoRole(nextRole);
      if (nextRole === 'clinician') navigate('/clinician');
      else if (nextRole === 'coordinator') navigate('/coordinator');
      else navigate('/dashboard');
      onClose();
    } catch {
      // ignore if disabled
    } finally {
      setSwitchingRole(false);
    }
  }

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 flex w-72 max-w-[85vw] flex-col border-r border-slate-200 bg-white transition-transform duration-200 lg:static lg:z-auto lg:w-64 lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
          <Link to="/dashboard" onClick={onClose} className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
              <HeartPulse className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-base font-bold tracking-tight text-slate-900">
                DischargeBridge
              </p>
              <p className="truncate text-[11px] font-medium text-slate-500">
                Hospital-Connected Care
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto p-3">
          <div className="space-y-1">
            <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Patient Recovery
            </p>
            {PATIENT_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                    isActive
                      ? 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{label}</span>
              </NavLink>
            ))}
          </div>

          {isStaff && (
            <div className="space-y-1 border-t border-slate-200 pt-4">
              <p className="px-3 text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                Hospital Staff Portals
              </p>
              {STAFF_NAV_ITEMS.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  onClick={onClose}
                  className={({ isActive }) =>
                    `flex min-h-[42px] items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-900 ring-1 ring-indigo-200'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </div>
          )}
        </nav>

        <div className="border-t border-slate-200 p-3 space-y-2.5">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <div className="flex items-center justify-between gap-2">
              <p className="truncate font-semibold text-slate-800">{displayName}</p>
              <span className="shrink-0 rounded-full bg-teal-100 px-2 py-0.5 text-[10px] font-bold uppercase text-teal-900">
                {role}
              </span>
            </div>
            {user?.email && <p className="mt-0.5 truncate text-slate-500">{user.email}</p>}

            {demoRoleSwitchEnabled && (
              <div className="mt-2.5 border-t border-slate-200 pt-2">
                <label
                  htmlFor="demo-role-select"
                  className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500"
                >
                  Local Demo Role
                </label>
                <select
                  id="demo-role-select"
                  disabled={switchingRole}
                  value={role}
                  onChange={(e) => handleRoleChange(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-800"
                >
                  <option value="patient">Patient</option>
                  <option value="clinician">Clinician</option>
                  <option value="coordinator">Coordinator</option>
                </select>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
