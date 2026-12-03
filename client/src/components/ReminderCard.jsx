import { Bell, CalendarClock, CheckCircle2, Circle, Trash2 } from 'lucide-react';

export default function ReminderCard({ reminder, onToggle, onDelete, busy = false }) {
  const isCompleted = reminder.status === 'completed';
  const isDue =
    !isCompleted &&
    !Number.isNaN(new Date(reminder.dueAt).getTime()) &&
    new Date(reminder.dueAt).getTime() <= Date.now();

  return (
    <div
      className={`flex flex-col gap-3 rounded-xl border p-4 transition sm:flex-row sm:items-center sm:justify-between ${
        isCompleted
          ? 'border-slate-200 bg-slate-50 text-slate-500'
          : isDue
          ? 'border-amber-300 bg-amber-50/40 text-slate-900 shadow-2xs'
          : 'border-slate-200 bg-white text-slate-900 shadow-2xs'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <span
          className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
            reminder.type === 'appointment'
              ? 'bg-indigo-50 text-indigo-700'
              : 'bg-teal-50 text-teal-700'
          }`}
        >
          {reminder.type === 'appointment' ? (
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Bell className="h-4 w-4" aria-hidden="true" />
          )}
        </span>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className={`text-sm font-semibold wrap-anywhere ${isCompleted ? 'line-through' : ''}`}>
              {reminder.title}
            </p>
            {isDue && (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                Due now
              </span>
            )}
          </div>
          {reminder.scheduleLabel && (
            <p className="mt-0.5 text-xs text-slate-600 wrap-anywhere">
              {reminder.scheduleLabel}
            </p>
          )}
          <p className="mt-1 text-[11px] font-medium uppercase tracking-wide text-slate-500">
            {reminder.type} • Due {new Date(reminder.dueAt).toLocaleString()}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 shrink-0">
        {onToggle && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onToggle(reminder)}
            className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-lg border px-3.5 py-2 text-xs font-semibold transition disabled:opacity-60 sm:w-auto ${
              isCompleted
                ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                : 'border-teal-600 bg-teal-600 text-white hover:bg-teal-700'
            }`}
          >
            {isCompleted ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Completed (Self-reported)</span>
              </>
            ) : (
              <>
                <Circle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Mark Taken / Done</span>
              </>
            )}
          </button>
        )}

        {onDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onDelete(reminder.reminderId)}
            aria-label={`Delete reminder ${reminder.title}`}
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
          >
            <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
}
