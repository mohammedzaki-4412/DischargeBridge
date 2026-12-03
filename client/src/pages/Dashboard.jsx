import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellRing,
  CalendarCheck,
  ClipboardCheck,
  FileText,
  MessageSquareText,
  Pill,
  UploadCloud,
} from 'lucide-react';
import MedicationCard from '../components/MedicationCard.jsx';
import ReminderCard from '../components/ReminderCard.jsx';
import StatePanel from '../components/StatePanel.jsx';
import { useNotifications } from '../hooks/useNotifications.js';
import { getDashboard, updateReminderStatus } from '../services/api.js';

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

  const activePlan = dashboard?.activePlan;
  const recentDocument = dashboard?.recentDocument;
  const counts = dashboard?.counts || {};
  const confirmedFields = activePlan?.confirmedFields;
  const nextFollowUp = confirmedFields?.followUps?.[0];
  const hasPendingDraft =
    recentDocument && ['uploaded', 'needs_review', 'processing'].includes(recentDocument.status);

  return (
    <div className="space-y-6">
      <section className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="min-w-0 space-y-1">
          <span className="inline-flex items-center rounded-full bg-teal-50 px-2.5 py-1 text-xs font-semibold text-teal-800">
            {activePlan ? 'Active Confirmed Plan' : 'Getting Started'}
          </span>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Patient Recovery Dashboard
          </h1>
          <p className="text-sm text-slate-600 wrap-anywhere">
            {activePlan?.sourceDocument
              ? `Active source: ${activePlan.sourceDocument.fileName}`
              : recentDocument
              ? `Latest uploaded file: ${recentDocument.fileName}`
              : 'Upload a synthetic discharge summary to begin your verified recovery plan.'}
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:shrink-0">
          {recentDocument && (
            <Link
              to={`/review?documentId=${recentDocument.documentId}`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-900 transition hover:bg-amber-100"
            >
              <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{hasPendingDraft ? 'Review Draft' : 'Review Document'}</span>
            </Link>
          )}
          <Link
            to="/upload"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Upload Document</span>
          </Link>
        </div>
      </section>

      {hasPendingDraft && (
        <StatePanel
          variant="empty"
          title="You have an unconfirmed discharge document"
          message={`"${recentDocument.fileName}" is currently "${recentDocument.status.replace('_', ' ')}". Review and confirm its instructions before activating reminders.`}
          action={
            <Link
              to={`/review?documentId=${recentDocument.documentId}`}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700"
            >
              <span>Open Review</span>
            </Link>
          }
        />
      )}

      {!activePlan && !recentDocument ? (
        <StatePanel
          variant="empty"
          title="No discharge plan on file yet"
          message="Step 1: Upload a synthetic PDF or image discharge summary. Step 2: Review the AI extraction. Step 3: Activate your dashboard, reminders, and chatbot."
          action={
            <Link
              to="/upload"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Upload First Document</span>
            </Link>
          }
        />
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
              <div className="flex items-center gap-2.5 text-teal-700">
                <Pill className="h-5 w-5 shrink-0" aria-hidden="true" />
                <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                  Confirmed Medicines
                </h2>
              </div>
              <p className="mt-2 text-2xl font-bold text-slate-900">
                {counts.medicationsCount ?? 0}
              </p>
              <p className="mt-1 text-xs text-slate-600">
                {activePlan ? 'Verified against source document' : 'Awaiting plan confirmation'}
              </p>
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
                  : 'Not specified in confirmed plan'}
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

          {activePlan && (
            <>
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
                      title="No medications in confirmed plan"
                      message="Not specified in uploaded document."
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
                      message="Reminders will appear here once scheduled from your confirmed plan."
                    />
                  )}

                  <StatePanel
                    variant="empty"
                    title="Questions about your instructions?"
                    message="Ask the document-grounded assistant about items listed in your confirmed plan."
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
                      Confirmed Discharge Overview
                    </h2>
                    <p className="mt-1 text-sm text-slate-700 leading-relaxed wrap-anywhere">
                      {confirmedFields.patientSummary?.plainLanguageOverview ||
                        'Not specified in uploaded document'}
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
