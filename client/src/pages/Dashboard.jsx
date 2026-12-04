import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  BellRing,
  Building2,
  CalendarCheck,
  Clock,
  FileText,
  MessageSquareText,
  Pill,
  ShieldCheck,
} from 'lucide-react';
import MedicationCard from '../components/MedicationCard.jsx';
import ReminderCard from '../components/ReminderCard.jsx';
import StatePanel from '../components/StatePanel.jsx';
import { useNotifications } from '../hooks/useNotifications.js';
import { getDashboard, updateReminderStatus } from '../services/api.js';

const STATE_MESSAGES = {
  NO_DISCHARGE: {
    variant: 'empty',
    title: 'Awaiting hospital discharge',
    message:
      'Your hospital discharge information has not been received yet. Once your hospital completes your discharge process, your recovery information will appear here.',
  },
  PREPARING_PLAN: {
    variant: 'loading',
    title: 'Hospital discharge received',
    message:
      'Your hospital has successfully sent your discharge information. We are preparing your recovery plan.',
  },
  AWAITING_APPROVAL: {
    variant: 'empty',
    title: 'Awaiting clinician approval',
    message: 'Your recovery plan is being reviewed by your care team.',
  },
  APPROVED: {
    variant: 'success',
    title: 'Recovery plan approved',
    message:
      'Your recovery plan has been approved. You can now access your instructions, medication schedule and follow-up information.',
  },
  REJECTED: {
    variant: 'error',
    title: 'Recovery plan under clinical revision',
    message:
      'Your hospital care team is revising your discharge instructions. Only clinician-approved plans are shown here.',
  },
};

export default function Dashboard() {
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyReminderId, setBusyReminderId] = useState(null);

  const reminders = dashboard?.upcomingReminders || [];
  const { dueReminders } = useNotifications(reminders);

  async function handleToggleReminder(reminder) {
    const nextStatus = reminder.status === 'completed' ? 'pending' : 'completed';
    setBusyReminderId(reminder.reminderId);
    try {
      const result = await updateReminderStatus(reminder.reminderId, nextStatus);
      setDashboard((prev) => {
        if (!prev) return prev;
        const nextList = prev.upcomingReminders.map((item) =>
          item.reminderId === reminder.reminderId ? result.reminder : item
        );
        return {
          ...prev,
          upcomingReminders: nextList,
          counts: {
            ...prev.counts,
            pendingRemindersCount: nextList.filter((r) => r.status === 'pending').length,
          },
        };
      });
    } catch (err) {
      setError(err.message || 'Unable to update reminder status.');
    } finally {
      setBusyReminderId(null);
    }
  }

  async function loadDashboard() {
    setLoading(true);
    setError('');
    try {
      const data = await getDashboard();
      setDashboard(data);
    } catch (err) {
      setError(err.message || 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  if (loading) {
    return <StatePanel variant="loading" title="Loading your recovery dashboard..." />;
  }

  if (error) {
    return (
      <StatePanel
        variant="error"
        title="Could not load dashboard"
        message={error}
        action={
          <button
            type="button"
            onClick={loadDashboard}
            className="min-h-[44px] rounded-xl bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800"
          >
            Retry
          </button>
        }
      />
    );
  }

  const dashboardState = dashboard?.dashboardState || 'NO_DISCHARGE';
  const stateBanner = STATE_MESSAGES[dashboardState] || STATE_MESSAGES.NO_DISCHARGE;
  const activePlan = dashboard?.activePlan;
  const hospitalCase = dashboard?.hospitalCase;
  const counts = dashboard?.counts || {};
  const confirmedFields = activePlan?.confirmedFields;
  const nextFollowUp = confirmedFields?.followUps?.[0];
  const isApproved = dashboardState === 'APPROVED' && Boolean(activePlan);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                isApproved
                  ? 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-900 ring-1 ring-amber-200'
              }`}
            >
              {isApproved ? (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isApproved
                ? 'Hospital Clinician-Approved Plan'
                : dashboardState === 'AWAITING_APPROVAL'
                ? 'Awaiting Clinician Review'
                : dashboardState === 'PREPARING_PLAN'
                ? 'Preparing Recovery Plan'
                : 'Awaiting Hospital Discharge'}
            </span>
            {hospitalCase && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-800">
                <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                {hospitalCase.hospitalId} • {hospitalCase.caseCode}
              </span>
            )}
          </div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Patient Recovery Dashboard
          </h1>
          <p className="text-sm text-slate-600 wrap-anywhere">
            {hospitalCase
              ? `Hospital encounter ${hospitalCase.externalEncounterId}${
                  hospitalCase.diagnosis ? ` — ${hospitalCase.diagnosis}` : ''
                }`
              : 'Connected to your hospital care team for post-discharge monitoring.'}
          </p>
        </div>

        {isApproved && (
          <div className="flex flex-col gap-2.5 sm:flex-row sm:shrink-0">
            <Link
              to="/check-in"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
            >
              <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Daily Check-In</span>
            </Link>
            <Link
              to="/plan"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Full Recovery Plan</span>
            </Link>
          </div>
        )}
      </section>

      <StatePanel
        variant={stateBanner.variant}
        title={stateBanner.title}
        message={stateBanner.message}
      />

      {isApproved && (
        <>
          {hospitalCase && (
            <section className="rounded-2xl border border-indigo-200 bg-indigo-50/60 p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-bold uppercase tracking-wide text-indigo-800">
                  Hospital-Connected Post-Discharge Monitoring
                </p>
                <p className="text-sm font-semibold text-slate-900">
                  Diagnosis: {hospitalCase.diagnosis || 'Post-discharge recovery'} • Discharged{' '}
                  {hospitalCase.dischargeDate || 'recently'}
                </p>
                <p className="text-xs text-slate-600">
                  {hospitalCase.lastCheckInAt
                    ? `Last daily check-in: ${new Date(hospitalCase.lastCheckInAt).toLocaleString()}`
                    : 'No daily check-ins submitted yet. Complete today’s check-in to update your care team.'}
                </p>
              </div>
              <Link
                to="/check-in"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Activity className="h-4 w-4" aria-hidden="true" />
                <span>Open Daily Check-In</span>
              </Link>
            </section>
          )}

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
              <div className="flex items-center gap-2.5 text-teal-700">
                <Pill className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  Approved Medicines
                </h2>
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {counts.medicationsCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-600">Verified by hospital clinician</p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
              <div className="flex items-center gap-2.5 text-indigo-700">
                <CalendarCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  Next Follow-Up
                </h2>
              </div>
              <p className="mt-2 text-lg font-bold text-slate-900 wrap-anywhere">
                {nextFollowUp
                  ? [nextFollowUp.date || 'Date not specified', nextFollowUp.time]
                      .filter(Boolean)
                      .join(' • ')
                  : 'Not specified'}
              </p>
              <p className="mt-1 text-xs text-slate-600 wrap-anywhere">
                {nextFollowUp
                  ? [nextFollowUp.specialtyOrDoctor, nextFollowUp.location]
                      .filter(Boolean)
                      .join(' — ')
                  : 'Not specified in approved plan'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 md:col-span-2 xl:col-span-1">
              <div className="flex items-center gap-2.5 text-teal-700">
                <BellRing className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  Active Reminders
                </h2>
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {counts.pendingRemindersCount ?? 0} pending
              </p>
              <p className="mt-1 text-xs text-slate-600">
                In-app baseline active • Browser alerts optional
              </p>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section className="space-y-4 lg:col-span-7">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">Medication Schedule</h2>
                <Link to="/plan" className="text-sm font-semibold text-teal-700 hover:underline">
                  Full recovery plan
                </Link>
              </div>
              {confirmedFields.medications?.length > 0 ? (
                <div className="space-y-3">
                  {confirmedFields.medications.map((med, idx) => (
                    <MedicationCard key={med.id || idx} medication={med} />
                  ))}
                </div>
              ) : (
                <StatePanel
                  variant="empty"
                  title="No medications in approved plan"
                  message="Not specified in hospital discharge record."
                />
              )}
            </section>

            <section className="space-y-4 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">Upcoming Reminders</h2>
                <Link
                  to="/reminders"
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  Manage all ({reminders.length})
                </Link>
              </div>

              {dueReminders.length > 0 && (
                <StatePanel
                  variant="error"
                  title={`${dueReminders.length} reminder(s) due now`}
                  message={dueReminders.map((d) => d.title).join(' • ')}
                />
              )}

              {reminders.length > 0 ? (
                <div className="space-y-3">
                  {reminders.slice(0, 5).map((rem) => (
                    <ReminderCard
                      key={rem.reminderId}
                      reminder={rem}
                      busy={busyReminderId === rem.reminderId}
                      onToggle={handleToggleReminder}
                    />
                  ))}
                </div>
              ) : (
                <StatePanel
                  variant="empty"
                  title="No reminders scheduled"
                  message="Reminders appear here once scheduled from your approved plan."
                />
              )}

              <StatePanel
                variant="empty"
                title="Questions about your instructions?"
                message="Ask the document-grounded assistant about items listed in your approved plan."
                action={
                  <Link
                    to="/chat"
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Open Chatbot</span>
                  </Link>
                }
              />
            </section>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <FileText className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">
                  Approved Discharge Overview
                </h2>
                <p className="mt-1 text-sm text-slate-700 leading-relaxed wrap-anywhere">
                  {confirmedFields.patientSummary?.plainLanguageOverview ||
                    'Not specified in hospital discharge record'}
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
