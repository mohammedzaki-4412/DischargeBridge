import { AlertTriangle, Pill } from 'lucide-react';

export default function MedicationCard({ medication }) {
  const {
    name,
    strength,
    dose,
    frequency,
    duration,
    sourceText,
    plainExplanation,
    needsReview,
    uncertaintyReason,
  } = medication;

  return (
    <article
      className={`rounded-xl border bg-white p-4 shadow-2xs ${
        needsReview ? 'border-amber-300 ring-1 ring-amber-200' : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
            <Pill className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base font-bold text-slate-900 wrap-anywhere">
              {name || 'Unspecified medicine'}{' '}
              {strength && <span className="font-semibold text-slate-600">{strength}</span>}
            </h3>
            <p className="mt-0.5 text-sm font-medium text-slate-700 wrap-anywhere">
              {[dose, frequency, duration || 'Duration not specified'].filter(Boolean).join(' • ')}
            </p>
          </div>
        </div>

        {needsReview && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Needs review
          </span>
        )}
      </div>

      {uncertaintyReason && (
        <p className="mt-2.5 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900 wrap-anywhere">
          Flagged: {uncertaintyReason}
        </p>
      )}

      <div className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs sm:text-sm">
        <div>
          <span className="font-semibold text-slate-700">Plain explanation: </span>
          <span className="text-slate-700 wrap-anywhere">
            {plainExplanation || 'Not specified in uploaded document'}
          </span>
        </div>
        <div>
          <span className="font-semibold text-slate-500">Source wording: </span>
          <span className="font-mono text-xs text-slate-600 wrap-anywhere">
            {sourceText || 'Not specified in uploaded document'}
          </span>
        </div>
      </div>
    </article>
  );
}
