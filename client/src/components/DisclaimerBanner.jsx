import { ShieldAlert } from 'lucide-react';

/**
 * Persistent medical safety disclaimer required across patient screens.
 */
export default function DisclaimerBanner({ compact = false }) {
  return (
    <div
      role="note"
      aria-label="Medical disclaimer"
      className={`rounded-xl border border-amber-200 bg-amber-50/90 text-amber-950 ${
        compact ? 'px-3 py-2 text-xs' : 'px-4 py-3 text-xs sm:text-sm'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-semibold">Informational prototype only:</span> DischargeBridge
          organizes clinician-approved instructions received from your hospital discharge record. It
          does not diagnose, prescribe, change dosages, or provide emergency care. Contact your
          clinician, pharmacist, or local emergency services for medical advice or urgent symptoms.
        </p>
      </div>
    </div>
  );
}
