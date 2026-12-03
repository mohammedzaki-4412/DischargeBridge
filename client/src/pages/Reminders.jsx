import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, BellOff, BellRing, Plus, UploadCloud } from 'lucide-react';
import ReminderCard from '../components/ReminderCard.jsx';
import StatePanel from '../components/StatePanel.jsx';
import { useNotifications } from '../hooks/useNotifications.js';
import {
  createReminder,
  deleteReminder,
  getActivePlan,
  listReminders,
  updateReminderStatus,
} from '../services/api.js';

function defaultDueAtInput() {
  const dt = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours()
  )}:${pad(dt.getMinutes())}`;
}

export default function Reminders() {
  const [reminders, setReminders] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const [selectedSourceIndex, setSelectedSourceIndex] = useState('custom');
  const [title, setTitle] = useState('');
  const [type, setType] = useState('medication');
  const [dueAtInput, setDueAtInput] = useState(defaultDueAtInput);
  const [scheduleLabel, setScheduleLabel] = useState('');
  const [creating, setCreating] = useState(false);

  const { supported, permission, requestPermission, dueReminders } = useNotifications(reminders);

  async function loadData() {
    setLoading(true);
    setError('');
    try {
      const [remData, planData] = await Promise.all([listReminders(), getActivePlan()]);
      setReminders(remData.reminders || []);
      setActivePlan(planData.plan || null);
    } catch (err) {
      setError(err.message || 'Unable to load reminders.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
  }, []);

  const confirmedPresets = [];
  if (activePlan?.confirmedFields?.medications) {
    activePlan.confirmedFields.medications.forEach((med, idx) => {
      if (!med.name) return;
      confirmedPresets.push({
        key: `med-${idx}`,
        type: 'medication',
        title: [med.name, med.strength, med.dose ? `— ${med.dose}` : null]
          .filter(Boolean)
          .join(' '),
        scheduleLabel: [med.frequency, med.duration].filter(Boolean).join(' • '),
        sourceField: `medications[${idx}]`,
      });
    });
  }
  if (activePlan?.confirmedFields?.followUps) {
    activePlan.confirmedFields.followUps.forEach((fu, idx) => {
      confirmedPresets.push({
        key: `fu-${idx}`,
        type: 'appointment',
        title: fu.specialtyOrDoctor
          ? `${fu.specialtyOrDoctor} Follow-Up`
          : 'Follow-Up Appointment',
        scheduleLabel: [fu.date, fu.time, fu.location].filter(Boolean).join(' • '),
        sourceField: `followUps[${idx}]`,
      });
    });
  }

  function handlePresetChange(key) {
    setSelectedSourceIndex(key);
    if (key === 'custom') return;
    const preset = confirmedPresets.find((p) => p.key === key);
    if (preset) {
      setType(preset.type);
      setTitle(preset.title);
      setScheduleLabel(preset.scheduleLabel || '');
    }
  }

  async function handleCreate(e) {
    e.preventDefault();
    if (!activePlan?.planId || creating) return;

    setCreating(true);
    setError('');
    try {
      const preset = confirmedPresets.find((p) => p.key === selectedSourceIndex);
      const result = await createReminder({
        planId: activePlan.planId,
        title,
        type,
        dueAt: new Date(dueAtInput).toISOString(),
        scheduleLabel,
        sourceField: preset?.sourceField || 'confirmedPlan',
      });
      setReminders((prev) =>
        [...prev, result.reminder].sort(
          (a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime()
        )
      );
      setTitle('');
      setScheduleLabel('');
      setSelectedSourceIndex('custom');
    } catch (err) {
      setError(err.message || 'Unable to create reminder.');
    } finally {
      setCreating(false);
    }
  }

  async function handleToggle(reminder) {
    const nextStatus = reminder.status === 'completed' ? 'pending' : 'completed';
    setBusyId(reminder.reminderId);
    try {
      const result = await updateReminderStatus(reminder.reminderId, nextStatus);
      setReminders((prev) =>
        prev.map((item) =>
          item.reminderId === reminder.reminderId ? result.reminder : item
        )
      );
    } catch (err) {
      setError(err.message || 'Unable to update reminder.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(reminderId) {
    setBusyId(reminderId);
    try {
      await deleteReminder(reminderId);
      setReminders((prev) => prev.filter((item) => item.reminderId !== reminderId));
    } catch (err) {
      setError(err.message || 'Unable to delete reminder.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <StatePanel variant="loading" title="Loading reminders..." />;
  }

  const pendingReminders = reminders.filter((r) => r.status === 'pending');
  const completedReminders = reminders.filter((r) => r.status === 'completed');

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Medication &amp; Appointment Reminders
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            In-app reminders track schedules from your confirmed plan. Marking an item complete is self-reported.
          </p>
        </div>

        <div className="shrink-0">
          {!supported ? (
            <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600">
              <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Browser alerts unsupported</span>
            </span>
          ) : permission === 'granted' ? (
            <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800">
              <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Browser alerts active (while open)</span>
            </span>
          ) : permission === 'denied' ? (
            <span className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-medium text-slate-600">
              <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Browser alerts blocked — using in-app list</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={requestPermission}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-600 bg-white px-4 py-2 text-xs font-semibold text-teal-700 hover:bg-teal-50"
            >
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Enable Browser Notifications</span>
            </button>
          )}
        </div>
      </header>

      {error && <StatePanel variant="error" title="Reminder issue" message={error} />}

      {dueReminders.length > 0 && (
        <StatePanel
          variant="error"
          title={`${dueReminders.length} reminder(s) currently due`}
          message={dueReminders.map((d) => d.title).join(' • ')}
        />
      )}

      {!activePlan ? (
        <StatePanel
          variant="empty"
          title="Confirm a discharge plan before scheduling reminders"
          message="Reminders are created only from verified, patient-confirmed instructions."
          action={
            <Link
              to="/upload"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Upload Document</span>
            </Link>
          }
        />
      ) : (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5"
        >
          <h2 className="text-base font-bold text-slate-900">
            Add Reminder from Confirmed Plan
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {confirmedPresets.length > 0 && (
              <div className="sm:col-span-2">
                <label
                  htmlFor="reminder-preset"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Choose confirmed item (optional)
                </label>
                <select
                  id="reminder-preset"
                  value={selectedSourceIndex}
                  onChange={(e) => handlePresetChange(e.target.value)}
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                >
                  <option value="custom">Custom from confirmed plan</option>
                  {confirmedPresets.map((preset) => (
                    <option key={preset.key} value={preset.key}>
                      {preset.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label
                htmlFor="reminder-type"
                className="block text-xs font-semibold text-slate-700"
              >
                Category
              </label>
              <select
                id="reminder-type"
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              >
                <option value="medication">Medication</option>
                <option value="appointment">Appointment</option>
                <option value="care">Care Instruction</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="reminder-due"
                className="block text-xs font-semibold text-slate-700"
              >
                Due date &amp; time
              </label>
              <input
                id="reminder-due"
                type="datetime-local"
                required
                value={dueAtInput}
                onChange={(e) => setDueAtInput(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="reminder-title"
                className="block text-xs font-semibold text-slate-700"
              >
                Reminder title
              </label>
              <input
                id="reminder-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Amoxicillin 500 mg — 1 capsule"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="reminder-schedule"
                className="block text-xs font-semibold text-slate-700"
              >
                Confirmed schedule note
              </label>
              <input
                id="reminder-schedule"
                type="text"
                value={scheduleLabel}
                onChange={(e) => setScheduleLabel(e.target.value)}
                placeholder="e.g., Every 8 hours with food"
                className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-60 sm:w-auto"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{creating ? 'Adding...' : 'Add Reminder'}</span>
            </button>
          </div>
        </form>
      )}

      <section className="space-y-3">
        <h2 className="text-lg font-bold text-slate-900">
          Pending ({pendingReminders.length})
        </h2>
        {pendingReminders.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No pending reminders"
            message="All scheduled items are completed, or add a new reminder above from your confirmed plan."
          />
        ) : (
          <div className="space-y-3">
            {pendingReminders.map((rem) => (
              <ReminderCard
                key={rem.reminderId}
                reminder={rem}
                busy={busyId === rem.reminderId}
                onToggle={handleToggle}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}
      </section>

      {completedReminders.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            Completed ({completedReminders.length})
          </h2>
          <div className="space-y-3">
            {completedReminders.map((rem) => (
              <ReminderCard
                key={rem.reminderId}
                reminder={rem}
                busy={busyId === rem.reminderId}
                onToggle={handleToggle}
                onDelete={handleDelete}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
