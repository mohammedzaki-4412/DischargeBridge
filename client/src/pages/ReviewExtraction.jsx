import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import {
  confirmPlan,
  extractDocument,
  getDocument,
  listDocuments,
} from '../services/api.js';

export default function ReviewExtraction() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const documentId = searchParams.get('documentId');

  const [documentInfo, setDocumentInfo] = useState(null);
  const [extraction, setExtraction] = useState(null);
  const [fields, setFields] = useState(null);
  const [warnings, setWarnings] = useState([]);

  const [loading, setLoading] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [patientAttested, setPatientAttested] = useState(false);
  const [error, setError] = useState('');
  const [confirmSuccess, setConfirmSuccess] = useState(null);

  async function loadTargetDocument(targetId) {
    setLoading(true);
    setError('');
    setConfirmSuccess(null);
    setPatientAttested(false);

    try {
      let activeId = targetId;
      if (!activeId) {
        const list = await listDocuments();
        const latest = list.documents?.[0];
        if (!latest) {
          setDocumentInfo(null);
          setExtraction(null);
          setFields(null);
          setWarnings([]);
          setLoading(false);
          return;
        }
        activeId = latest.documentId;
        setSearchParams({ documentId: activeId }, { replace: true });
      }

      const data = await getDocument(activeId);
      setDocumentInfo(data.document);
      if (data.latestExtraction) {
        setExtraction(data.latestExtraction);
        setFields(data.latestExtraction.extractedFields);
        setWarnings(data.latestExtraction.warnings || []);
      } else {
        setExtraction(null);
        setFields(null);
        setWarnings([]);
      }
    } catch (err) {
      setError(err.message || 'Unable to load discharge document.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadTargetDocument(documentId);
  }, [documentId]);

  async function handleRunExtraction() {
    if (!documentInfo?.documentId || extracting) return;
    setExtracting(true);
    setError('');
    setPatientAttested(false);
    setConfirmSuccess(null);

    try {
      const result = await extractDocument(documentInfo.documentId);
      setExtraction(result);
      setFields(result.extractedFields);
      setWarnings(result.warnings || []);
      setDocumentInfo((prev) =>
        prev
          ? {
              ...prev,
              status: 'needs_review',
              latestExtractionId: result.extractionId,
            }
          : prev
      );
    } catch (err) {
      setError(err.message || 'AI extraction failed. Please try again.');
    } finally {
      setExtracting(false);
    }
  }

  function updateMedication(index, key, value) {
    setFields((prev) => ({
      ...prev,
      medications: prev.medications.map((med, idx) =>
        idx === index ? { ...med, [key]: value } : med
      ),
    }));
  }

  function addMedication() {
    setFields((prev) => ({
      ...prev,
      medications: [
        ...prev.medications,
        {
          id: `med-${Date.now()}`,
          name: '',
          strength: '',
          dose: '',
          frequency: '',
          duration: '',
          sourceText: '',
          plainExplanation: '',
          needsReview: false,
          uncertaintyReason: null,
        },
      ],
    }));
  }

  function removeMedication(index) {
    setFields((prev) => ({
      ...prev,
      medications: prev.medications.filter((_, idx) => idx !== index),
    }));
  }

  function updateFollowUp(index, key, value) {
    setFields((prev) => ({
      ...prev,
      followUps: prev.followUps.map((fu, idx) =>
        idx === index ? { ...fu, [key]: value } : fu
      ),
    }));
  }

  function addFollowUp() {
    setFields((prev) => ({
      ...prev,
      followUps: [
        ...prev.followUps,
        {
          id: `fu-${Date.now()}`,
          specialtyOrDoctor: '',
          date: '',
          time: '',
          location: '',
          sourceText: '',
          needsReview: false,
        },
      ],
    }));
  }

  function removeFollowUp(index) {
    setFields((prev) => ({
      ...prev,
      followUps: prev.followUps.filter((_, idx) => idx !== index),
    }));
  }

  function updateInstruction(sectionKey, fieldKey, value) {
    setFields((prev) => ({
      ...prev,
      instructions: {
        ...prev.instructions,
        [sectionKey]: {
          ...prev.instructions?.[sectionKey],
          [fieldKey]: value,
        },
      },
    }));
  }

  async function handleConfirmPlan(e) {
    e.preventDefault();
    if (!extraction?.extractionId || !fields || !patientAttested || confirming) return;

    setConfirming(true);
    setError('');
    try {
      const result = await confirmPlan(extraction.extractionId, fields);
      setConfirmSuccess(result);
      setExtraction((prev) => (prev ? { ...prev, status: 'confirmed' } : prev));
      setDocumentInfo((prev) => (prev ? { ...prev, status: 'confirmed' } : prev));
      setTimeout(() => navigate('/plan'), 600);
    } catch (err) {
      setError(err.message || 'Unable to confirm recovery plan.');
    } finally {
      setConfirming(false);
    }
  }

  if (loading) {
    return <StatePanel variant="loading" title="Loading discharge document..." />;
  }

  if (!documentInfo) {
    return (
      <StatePanel
        variant="empty"
        title="No uploaded document selected"
        message="Upload a synthetic discharge PDF or image first, then run extraction to review it."
        action={
          <Link
            to="/upload"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <UploadCloud className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Upload Document</span>
          </Link>
        }
      />
    );
  }

  const isConfirmed = extraction?.status === 'confirmed';

  return (
    <div className="space-y-6">
      <header
        className={`flex flex-col gap-4 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${
          isConfirmed
            ? 'border-emerald-200 bg-emerald-50/70'
            : 'border-amber-200 bg-amber-50/80'
        }`}
      >
        <div className="flex items-start gap-3 min-w-0">
          {isConfirmed ? (
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" />
          ) : (
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
          )}
          <div className="min-w-0">
            <span
              className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide ${
                isConfirmed
                  ? 'bg-emerald-200/80 text-emerald-950'
                  : 'bg-amber-200/80 text-amber-950'
              }`}
            >
              {isConfirmed
                ? 'Confirmed Plan'
                : extraction
                ? 'Unverified Draft'
                : `Status: ${documentInfo.status}`}
            </span>
            <h1 className="mt-1 text-lg font-bold text-slate-900 sm:text-xl">
              Review &amp; Confirm Extracted Instructions
            </h1>
            <p className="mt-0.5 text-xs text-slate-700 wrap-anywhere sm:text-sm">
              Document: <span className="font-semibold">{documentInfo.fileName}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={extracting || confirming}
          onClick={handleRunExtraction}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {extracting ? (
            <RefreshCw className="h-4 w-4 animate-spin shrink-0" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {extracting
              ? 'Extracting with Gemini...'
              : extraction
              ? 'Re-run Extraction'
              : 'Run AI Extraction'}
          </span>
        </button>
      </header>

      {error && <StatePanel variant="error" title="Review issue" message={error} />}

      {extracting && (
        <StatePanel
          variant="loading"
          title="Analyzing uploaded discharge document..."
          message="Extracting structured medications, follow-ups, and precautions without guessing missing details."
        />
      )}

      {!extracting && !fields && (
        <StatePanel
          variant="empty"
          title="Ready to extract instructions"
          message="Click 'Run AI Extraction' above to extract medications, follow-up appointments, and recovery guidance as an unverified draft."
        />
      )}

      {warnings.length > 0 && !isConfirmed && (
        <StatePanel
          variant="error"
          title="Flagged uncertainties requiring your review"
          message={warnings.join(' • ')}
        />
      )}

      {confirmSuccess && (
        <StatePanel
          variant="success"
          title="Recovery plan confirmed and saved"
          message={`Activated plan ${confirmSuccess.planId} with ${confirmSuccess.createdRemindersCount} initial reminder(s). Opening your Recovery Plan...`}
        />
      )}

      {fields && (
        <form onSubmit={handleConfirmPlan} className="space-y-6">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5">
            <h2 className="text-base font-bold text-slate-900">Discharge Summary Details</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="discharge-date"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Discharge date
                </label>
                <input
                  id="discharge-date"
                  type="text"
                  value={fields.patientSummary?.dischargeDate || ''}
                  placeholder="Not specified in document"
                  onChange={(e) =>
                    setFields((prev) => ({
                      ...prev,
                      patientSummary: {
                        ...prev.patientSummary,
                        dischargeDate: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="discharge-dept"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Department / Clinician
                </label>
                <input
                  id="discharge-dept"
                  type="text"
                  value={fields.patientSummary?.departmentOrClinician || ''}
                  placeholder="Not specified in document"
                  onChange={(e) =>
                    setFields((prev) => ({
                      ...prev,
                      patientSummary: {
                        ...prev.patientSummary,
                        departmentOrClinician: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label
                  htmlFor="discharge-overview"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Plain-language overview
                </label>
                <textarea
                  id="discharge-overview"
                  rows={2}
                  value={fields.patientSummary?.plainLanguageOverview || ''}
                  placeholder="Not specified in document"
                  onChange={(e) =>
                    setFields((prev) => ({
                      ...prev,
                      patientSummary: {
                        ...prev.patientSummary,
                        plainLanguageOverview: e.target.value,
                      },
                    }))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                Medications ({fields.medications.length})
              </h2>
              <button
                type="button"
                onClick={addMedication}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Add Medicine</span>
              </button>
            </div>

            {fields.medications.length === 0 ? (
              <StatePanel
                variant="empty"
                title="No medications listed"
                message="If your paper document lists medicines, click Add Medicine or verify with your clinician."
              />
            ) : (
              <div className="space-y-4">
                {fields.medications.map((med, index) => (
                  <div
                    key={med.id || index}
                    className={`rounded-2xl border bg-white p-4 shadow-2xs sm:p-5 ${
                      med.needsReview
                        ? 'border-amber-300 ring-1 ring-amber-200'
                        : 'border-slate-200'
                    }`}
                  >
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-slate-500 wrap-anywhere">
                        Item #{index + 1} • Source:{' '}
                        <span className="font-mono text-slate-700">
                          {med.sourceText || 'Manual / not captured'}
                        </span>
                      </p>
                      <div className="flex items-center gap-2">
                        {med.needsReview && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {med.uncertaintyReason || 'Needs verification'}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => removeMedication(index)}
                          aria-label={`Remove medicine ${index + 1}`}
                          className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      <div>
                        <label
                          htmlFor={`med-name-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Medicine name
                        </label>
                        <input
                          id={`med-name-${index}`}
                          type="text"
                          value={med.name || ''}
                          placeholder="Unknown — check document"
                          onChange={(e) => updateMedication(index, 'name', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`med-strength-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Strength
                        </label>
                        <input
                          id={`med-strength-${index}`}
                          type="text"
                          value={med.strength || ''}
                          placeholder="Not specified"
                          onChange={(e) => updateMedication(index, 'strength', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`med-dose-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Dose
                        </label>
                        <input
                          id={`med-dose-${index}`}
                          type="text"
                          value={med.dose || ''}
                          placeholder="Not specified"
                          onChange={(e) => updateMedication(index, 'dose', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`med-freq-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Frequency
                        </label>
                        <input
                          id={`med-freq-${index}`}
                          type="text"
                          value={med.frequency || ''}
                          placeholder="Not specified"
                          onChange={(e) => updateMedication(index, 'frequency', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label
                          htmlFor={`med-duration-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Duration
                        </label>
                        <input
                          id={`med-duration-${index}`}
                          type="text"
                          value={med.duration || ''}
                          placeholder="Not specified in document"
                          onChange={(e) => updateMedication(index, 'duration', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 sm:text-lg">
                Follow-Up Appointments ({fields.followUps.length})
              </h2>
              <button
                type="button"
                onClick={addFollowUp}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Add Follow-Up</span>
              </button>
            </div>

            {fields.followUps.length === 0 ? (
              <StatePanel
                variant="empty"
                title="No follow-up appointments listed"
                message="Not specified in uploaded document."
              />
            ) : (
              <div className="space-y-3">
                {fields.followUps.map((fu, index) => (
                  <div
                    key={fu.id || index}
                    className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-500">
                        Appointment #{index + 1}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFollowUp(index)}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-semibold text-red-700 hover:bg-red-50"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                      <div>
                        <label
                          htmlFor={`fu-doc-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Clinic / Doctor
                        </label>
                        <input
                          id={`fu-doc-${index}`}
                          type="text"
                          value={fu.specialtyOrDoctor || ''}
                          onChange={(e) =>
                            updateFollowUp(index, 'specialtyOrDoctor', e.target.value)
                          }
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`fu-date-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Date (YYYY-MM-DD)
                        </label>
                        <input
                          id={`fu-date-${index}`}
                          type="text"
                          value={fu.date || ''}
                          placeholder="2026-12-10"
                          onChange={(e) => updateFollowUp(index, 'date', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`fu-time-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Time
                        </label>
                        <input
                          id={`fu-time-${index}`}
                          type="text"
                          value={fu.time || ''}
                          placeholder="10:00 AM"
                          onChange={(e) => updateFollowUp(index, 'time', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor={`fu-loc-${index}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Location
                        </label>
                        <input
                          id={`fu-loc-${index}`}
                          type="text"
                          value={fu.location || ''}
                          placeholder="Not specified"
                          onChange={(e) => updateFollowUp(index, 'location', e.target.value)}
                          className="mt-1 min-h-[44px] w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Diet, Activity &amp; Wound Care Guidance
            </h2>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                { key: 'diet', label: 'Diet instructions' },
                { key: 'activity', label: 'Activity instructions' },
                { key: 'woundCare', label: 'Wound / care instructions' },
              ].map(({ key, label }) => (
                <div key={key}>
                  <label
                    htmlFor={`inst-${key}`}
                    className="block text-xs font-semibold text-slate-700"
                  >
                    {label}
                  </label>
                  <textarea
                    id={`inst-${key}`}
                    rows={3}
                    value={fields.instructions?.[key]?.plainExplanation || ''}
                    placeholder="Not specified in uploaded document"
                    onChange={(e) => updateInstruction(key, 'plainExplanation', e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-teal-600 focus:outline-none"
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 space-y-4">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={patientAttested}
                onChange={(e) => setPatientAttested(e.target.checked)}
                className="mt-1 h-5 w-5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
              />
              <span className="text-sm text-slate-800 leading-relaxed">
                I have reviewed these extracted fields against my clinician-issued discharge
                document and confirm they accurately reflect my instructions. Any unverified or
                missing details should be confirmed with my clinician or pharmacist.
              </span>
            </label>

            <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">
                Confirming activates your Recovery Plan, Dashboard, Reminders, and Chatbot context.
              </p>
              <button
                type="submit"
                disabled={!patientAttested || confirming}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
              >
                {confirmSuccess ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ClipboardCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{confirming ? 'Saving Plan...' : 'Confirm & Activate Plan'}</span>
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
