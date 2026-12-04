import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  HeartPulse,
  PhoneCall,
  Send,
  ShieldAlert,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import { getRecoveryOverview, submitRecoveryCheckIn } from '../services/api.js';

const FEELING_OPTIONS = [
  { value: 'better', label: 'Better', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' },
  { value: 'same', label: 'About the same', tone: 'border-sky-300 bg-sky-50 text-sky-900' },
  { value: 'worse', label: 'Worse', tone: 'border-red-300 bg-red-50 text-red-900' },
];

export default function DailyCheckIn() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [painLevel, setPainLevel] = useState(2);
  const [overallFeeling, setOverallFeeling] = useState('same');
  const [medicationsTaken, setMedicationsTaken] = useState(true);
  const [temperatureCelsius, setTemperatureCelsius] = useState('');
  const [selectedSymptoms, setSelectedSymptoms] = useState([]);
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState(null);

  async function loadOverview() {
    setLoading(true);
    setError('');
    try {
      const data = await getRecoveryOverview();
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Unable to load recovery monitoring overview.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  function toggleSymptom(code) {
    setSelectedSymptoms((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!overview?.hospitalCase?.recoveryCaseId || submitting) return;

    setSubmitting(true);
    setError('');
    setSubmitResult(null);

    try {
      const tempParsed =
        temperatureCelsius.trim() !== '' ? Number(temperatureCelsius.trim()) : null;

      const res = await submitRecoveryCheckIn({
        recoveryCaseId: overview.hospitalCase.recoveryCaseId,
        painLevel: Number(painLevel),
        overallFeeling,
        medicationsTaken,
        temperatureCelsius: tempParsed,
        symptoms: selectedSymptoms,
        notes: notes.trim() || null,
      });

      setSubmitResult(res);
      setNotes('');
      setSelectedSymptoms([]);
      await loadOverview();
    } catch (err) {
      setError(err.message || 'Unable to submit recovery check-in.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <StatePanel variant="loading" title="Loading daily recovery check-in..." />;
  }

  const hospitalCase = overview?.hospitalCase;
  const redFlagCatalog = overview?.redFlagCatalog || [];
  const checkIns = overview?.checkIns || [];
  const emergencyGuidance = overview?.emergencyGuidance;

  const criticalSelected = redFlagCatalog.some(
    (s) => s.severity === 'critical' && selectedSymptoms.includes(s.code)
  );

  return (
    <div className="space-y-6">
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-teal-700">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>Post-Discharge Daily Recovery Monitoring</span>
          </div>
          {hospitalCase && (
            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
              {hospitalCase.hospitalId} • Case {hospitalCase.caseCode}
            </span>
          )}
        </div>
        <h1 className="mt-1.5 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
          Daily Recovery Check-In
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Share how you are feeling today so your hospital care coordinator can monitor your recovery.
          For urgent or severe symptoms, do not wait for a check-in response—seek emergency care immediately.
        </p>
      </header>

      {error && <StatePanel variant="error" title="Check-in issue" message={error} />}

      {submitResult && (
        <div
          role="status"
          className={`rounded-2xl border p-4 sm:p-5 ${
            submitResult.emergencyGuidance
              ? 'border-red-300 bg-red-50 text-red-950'
              : 'border-teal-200 bg-teal-50 text-teal-950'
          }`}
        >
          <div className="flex items-start gap-3">
            {submitResult.emergencyGuidance ? (
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
            )}
            <div className="space-y-1 text-sm">
              <p className="font-bold">
                {submitResult.emergencyGuidance
                  ? 'Urgent Warning Symptoms Reported'
                  : 'Daily check-in recorded'}
              </p>
              <p>
                {submitResult.emergencyGuidance ||
                  'Your care coordinator dashboard has been updated with today’s check-in.'}
              </p>
            </div>
          </div>
        </div>
      )}

      {!hospitalCase && (
        <StatePanel
          variant="empty"
          title="No hospital-connected recovery case yet"
          message="Daily recovery check-ins start once your hospital sends a discharge record to DischargeBridge and a hospital clinician approves your recovery plan."
          action={
            <Link
              to="/dashboard"
              className="inline-flex min-h-[44px] items-center rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              Back to Dashboard
            </Link>
          }
        />
      )}

      {hospitalCase && overview?.pendingClinicianReview && (
        <StatePanel
          variant="empty"
          title="Awaiting hospital clinician approval"
          message={`Your hospital discharge (${hospitalCase.diagnosis || hospitalCase.externalEncounterId}) has been received and processed as an unverified draft. Daily check-ins begin once the hospital clinician approves your recovery plan.`}
        />
      )}

      {hospitalCase && hospitalCase.status === 'active_monitoring' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <form
            onSubmit={handleSubmit}
            className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs lg:col-span-7"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900">Today&apos;s Check-In</h2>
              <span className="text-xs font-medium text-slate-500">
                Diagnosis: {hospitalCase.diagnosis || 'Post-discharge care'}
              </span>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800">
                How are you feeling overall compared to yesterday?
              </label>
              <div className="mt-2 grid grid-cols-3 gap-2.5">
                {FEELING_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setOverallFeeling(opt.value)}
                    className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                      overallFeeling === opt.value
                        ? `${opt.tone} ring-2 ring-teal-600/30`
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="pain-slider" className="text-sm font-semibold text-slate-800">
                  Pain level today (0 = none, 10 = severe)
                </label>
                <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-sm font-bold text-slate-900">
                  {painLevel} / 10
                </span>
              </div>
              <input
                id="pain-slider"
                type="range"
                min={0}
                max={10}
                value={painLevel}
                onChange={(e) => setPainLevel(Number(e.target.value))}
                className="mt-2 w-full accent-teal-600"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <span className="block text-sm font-semibold text-slate-800">
                  Did you take your scheduled medications?
                </span>
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => setMedicationsTaken(true)}
                    className={`min-h-[44px] flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      medicationsTaken
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    Yes, all taken
                  </button>
                  <button
                    type="button"
                    onClick={() => setMedicationsTaken(false)}
                    className={`min-h-[44px] flex-1 rounded-xl border px-3 py-2 text-xs font-semibold ${
                      !medicationsTaken
                        ? 'border-amber-500 bg-amber-50 text-amber-950'
                        : 'border-slate-200 text-slate-700'
                    }`}
                  >
                    Missed dose(s)
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="temp-input"
                  className="block text-sm font-semibold text-slate-800"
                >
                  Temperature (°C, optional)
                </label>
                <input
                  id="temp-input"
                  type="number"
                  step="0.1"
                  min="34"
                  max="43"
                  value={temperatureCelsius}
                  onChange={(e) => setTemperatureCelsius(e.target.value)}
                  placeholder="e.g., 37.0"
                  className="mt-2 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div>
              <span className="block text-sm font-semibold text-slate-800">
                Are you experiencing any of these warning symptoms?
              </span>
              <p className="mt-0.5 text-xs text-slate-500">
                Leave unchecked if you have none of these symptoms.
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {redFlagCatalog.map((symptom) => {
                  const checked = selectedSymptoms.includes(symptom.code);
                  return (
                    <label
                      key={symptom.code}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 text-xs transition ${
                        checked
                          ? symptom.severity === 'critical'
                            ? 'border-red-400 bg-red-50 text-red-950'
                            : 'border-amber-400 bg-amber-50 text-amber-950'
                          : 'border-slate-200 bg-slate-50/70 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSymptom(symptom.code)}
                        className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                      />
                      <span className="leading-snug font-medium">{symptom.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {criticalSelected && (
              <div className="rounded-xl border border-red-300 bg-red-50 p-3.5 text-xs text-red-950">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
                  <p className="font-semibold">
                    You selected an urgent warning symptom. Please call emergency services or go to
                    the nearest emergency department immediately.
                  </p>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="ci-notes" className="block text-sm font-semibold text-slate-800">
                Additional notes for your care team (optional)
              </label>
              <textarea
                id="ci-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Share questions, appetite/sleep updates, or wound observations..."
                className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:opacity-60"
            >
              <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{submitting ? 'Submitting Check-In...' : 'Submit Daily Check-In'}</span>
            </button>
          </form>

          <div className="space-y-5 lg:col-span-5">
            <section className="rounded-2xl border border-red-200 bg-red-50/70 p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-red-900">
                <PhoneCall className="h-5 w-5 shrink-0 text-red-600" aria-hidden="true" />
                <h2 className="text-base font-bold">Emergency Guidance</h2>
              </div>
              <p className="text-xs leading-relaxed text-red-950 sm:text-sm">
                {emergencyGuidance?.instructions}
              </p>
              {emergencyGuidance?.contacts?.length > 0 && (
                <ul className="space-y-1.5 text-xs">
                  {emergencyGuidance.contacts.map((c, idx) => (
                    <li
                      key={idx}
                      className="flex items-center justify-between rounded-lg bg-white/80 px-3 py-2 font-medium text-slate-800"
                    >
                      <span>{c.label}</span>
                      <span className="font-bold">{c.value}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Clock className="h-4 w-4 text-teal-700" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900">
                    Previous Check-Ins ({checkIns.length})
                  </h2>
                </div>
              </div>

              {checkIns.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No check-ins recorded yet. Submit your first daily update on the left.
                </p>
              ) : (
                <ul className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                  {checkIns.map((ci) => (
                    <li
                      key={ci.checkInId}
                      className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 capitalize">
                          Feeling {ci.overallFeeling} • Pain {ci.painLevel}/10
                        </span>
                        <span className="text-slate-500">
                          {new Date(ci.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2 text-[11px]">
                        <span
                          className={`rounded-full px-2 py-0.5 font-semibold ${
                            ci.medicationsTaken
                              ? 'bg-emerald-100 text-emerald-900'
                              : 'bg-amber-100 text-amber-900'
                          }`}
                        >
                          {ci.medicationsTaken ? 'Meds taken' : 'Missed meds'}
                        </span>
                        {ci.temperatureCelsius !== null && ci.temperatureCelsius !== undefined && (
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold text-slate-800">
                            Temp {ci.temperatureCelsius}°C
                          </span>
                        )}
                      </div>
                      {ci.symptoms?.length > 0 && (
                        <p className="text-red-800 font-medium">
                          Symptoms: {ci.symptoms.join(', ')}
                        </p>
                      )}
                      {ci.notes && <p className="text-slate-700 italic">“{ci.notes}”</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
