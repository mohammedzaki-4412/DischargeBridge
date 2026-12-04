import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileText,
  FlaskConical,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Stethoscope,
  Trash2,
  XCircle,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import {
  approveClinicianPlan,
  getClinicianCase,
  listClinicianCases,
  rejectClinicianPlan,
  resolveCaseConflict,
  retryCaseExtraction,
  saveClinicianDraft,
} from '../services/api.js';

const FILTER_TABS = [
  { key: 'pending_clinician_review', label: 'Pending Approval' },
  { key: 'active_monitoring', label: 'Approved' },
  { key: 'plan_rejected', label: 'Rejected' },
  { key: 'all', label: 'All Cases' },
];

const STATUS_BADGE = {
  pending_clinician_review: 'bg-amber-100 text-amber-950 border-amber-300',
  active_monitoring: 'bg-emerald-100 text-emerald-950 border-emerald-300',
  plan_rejected: 'bg-red-100 text-red-900 border-red-300',
};

export default function ClinicianPortal() {
  const [searchParams] = useSearchParams();
  const initialCaseId = searchParams.get('caseId');
  const [statusFilter, setStatusFilter] = useState(
    initialCaseId ? 'all' : 'pending_clinician_review'
  );
  const [cases, setCases] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [selectedCaseId, setSelectedCaseId] = useState(initialCaseId || null);

  const [detail, setDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [draftFields, setDraftFields] = useState(null);
  const [clinicianNotes, setClinicianNotes] = useState('');
  const [rejectionReason, setRejectionReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [conflictDrafts, setConflictDrafts] = useState({});

  const [error, setError] = useState('');
  const [actionBanner, setActionBanner] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadCases(targetFilter = statusFilter) {
    setLoadingList(true);
    setError('');
    try {
      const data = await listClinicianCases(targetFilter);
      const list = data.cases || [];
      setCases(list);
      if (list.length > 0 && (!selectedCaseId || !list.some((c) => c.recoveryCaseId === selectedCaseId))) {
        setSelectedCaseId(list[0].recoveryCaseId);
      } else if (list.length === 0) {
        setSelectedCaseId(null);
        setDetail(null);
        setDraftFields(null);
      }
    } catch (err) {
      setError(err.message || 'Unable to load hospital discharge cases.');
    } finally {
      setLoadingList(false);
    }
  }

  async function loadDetail(caseId) {
    if (!caseId) return;
    setLoadingDetail(true);
    setError('');
    setShowRejectBox(false);
    setRejectionReason('');
    try {
      const data = await getClinicianCase(caseId);
      setDetail(data);
      const fieldsSource =
        data.latestExtraction?.extractedFields || data.approvedPlan?.confirmedFields || null;
      setDraftFields(fieldsSource ? JSON.parse(JSON.stringify(fieldsSource)) : null);
      setClinicianNotes(data.approvedPlan?.clinicianNotes || '');
    } catch (err) {
      setError(err.message || 'Unable to load case details.');
    } finally {
      setLoadingDetail(false);
    }
  }

  useEffect(() => {
    loadCases(statusFilter);
  }, [statusFilter]);

  useEffect(() => {
    if (selectedCaseId) {
      loadDetail(selectedCaseId);
    }
  }, [selectedCaseId]);

  function updateMedication(idx, key, val) {
    setDraftFields((prev) => ({
      ...prev,
      medications: prev.medications.map((m, i) => (i === idx ? { ...m, [key]: val } : m)),
    }));
  }

  function addMedication() {
    setDraftFields((prev) => ({
      ...prev,
      medications: [
        ...(prev.medications || []),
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

  function removeMedication(idx) {
    setDraftFields((prev) => ({
      ...prev,
      medications: prev.medications.filter((_, i) => i !== idx),
    }));
  }

  function updateFollowUp(idx, key, val) {
    setDraftFields((prev) => ({
      ...prev,
      followUps: prev.followUps.map((f, i) => (i === idx ? { ...f, [key]: val } : f)),
    }));
  }

  function addFollowUp() {
    setDraftFields((prev) => ({
      ...prev,
      followUps: [
        ...(prev.followUps || []),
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

  function removeFollowUp(idx) {
    setDraftFields((prev) => ({
      ...prev,
      followUps: prev.followUps.filter((_, i) => i !== idx),
    }));
  }

  function updateInstruction(sectionKey, fieldKey, val) {
    setDraftFields((prev) => ({
      ...prev,
      instructions: {
        ...prev.instructions,
        [sectionKey]: {
          ...prev.instructions?.[sectionKey],
          [fieldKey]: val,
        },
      },
    }));
  }

  async function handleSaveDraft() {
    if (!selectedCaseId || !draftFields || busy) return;
    setBusy(true);
    setError('');
    setActionBanner('');
    try {
      await saveClinicianDraft(selectedCaseId, draftFields, clinicianNotes);
      setActionBanner('Draft edits saved. Plan remains unverified until approved.');
      await loadDetail(selectedCaseId);
    } catch (err) {
      setError(err.message || 'Unable to save draft edits.');
    } finally {
      setBusy(false);
    }
  }

  async function handleApprove() {
    if (!selectedCaseId || !draftFields || busy) return;
    setBusy(true);
    setError('');
    setActionBanner('');
    try {
      const res = await approveClinicianPlan(selectedCaseId, draftFields, clinicianNotes);
      setActionBanner(
        `Recovery plan approved! Official hospital plan ${res.planId} is now visible to the patient with ${res.createdRemindersCount} reminder(s), and daily monitoring is active.`
      );
      await loadCases(statusFilter);
      await loadDetail(selectedCaseId);
    } catch (err) {
      setError(err.message || 'Unable to approve recovery plan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleReject() {
    if (!selectedCaseId || !rejectionReason.trim() || busy) return;
    setBusy(true);
    setError('');
    setActionBanner('');
    try {
      await rejectClinicianPlan(selectedCaseId, rejectionReason);
      setActionBanner('Draft plan rejected and withheld from patient view.');
      setShowRejectBox(false);
      await loadCases(statusFilter);
      await loadDetail(selectedCaseId);
    } catch (err) {
      setError(err.message || 'Unable to reject draft plan.');
    } finally {
      setBusy(false);
    }
  }

  async function handleResolveConflict(conflictId) {
    if (!selectedCaseId || busy) return;
    const draft = conflictDrafts[conflictId] || {};
    const resolutionChoice = draft.choice || 'use_hospital_record';
    const resolutionNote = (draft.note || '').trim();
    if (!resolutionNote) {
      setError('Please enter a clinical verification note before resolving the conflict.');
      return;
    }

    setBusy(true);
    setError('');
    setActionBanner('');
    try {
      await resolveCaseConflict(selectedCaseId, conflictId, resolutionChoice, resolutionNote);
      setActionBanner('Data conflict marked as resolved.');
      await loadCases(statusFilter);
      await loadDetail(selectedCaseId);
    } catch (err) {
      setError(err.message || 'Unable to resolve data conflict.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryExtraction() {
    if (!selectedCaseId || busy) return;
    setBusy(true);
    setError('');
    setActionBanner('');
    try {
      const res = await retryCaseExtraction(selectedCaseId);
      setActionBanner(
        `AI extraction re-run complete (${res.model}, conflicts: ${res.conflictsCount}).`
      );
      await loadCases(statusFilter);
      await loadDetail(selectedCaseId);
    } catch (err) {
      setError(err.message || 'Unable to retry AI extraction.');
    } finally {
      setBusy(false);
    }
  }

  const recoveryCase = detail?.recoveryCase;
  const patient = detail?.patient;
  const extraction = detail?.latestExtraction;
  const sourceDoc = detail?.sourceDocument;
  const dataConflicts = recoveryCase?.dataConflicts || [];
  const hasUnresolvedConflicts = Boolean(recoveryCase?.hasUnresolvedConflicts);

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-indigo-700">
            <Stethoscope className="h-4 w-4" aria-hidden="true" />
            <span>Hospital Clinician Verification Portal</span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Clinician Plan Review &amp; Approval
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Compare AI-extracted drafts against original hospital discharge records. Only clinician-approved plans become official patient instructions.
          </p>
        </div>

        <button
          type="button"
          onClick={() => loadCases(statusFilter)}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          <span>Refresh Queue</span>
        </button>
      </header>

      <div className="flex flex-wrap gap-2">
        {FILTER_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`min-h-[40px] rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
              statusFilter === tab.key
                ? 'bg-indigo-600 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error && <StatePanel variant="error" title="Clinician portal error" message={error} />}
      {actionBanner && <StatePanel variant="success" title="Status updated" message={actionBanner} />}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="space-y-3 lg:col-span-4">
          <h2 className="text-sm font-bold uppercase tracking-wide text-slate-500">
            Imported Discharges ({cases.length})
          </h2>

          {loadingList ? (
            <StatePanel variant="loading" title="Loading cases..." />
          ) : cases.length === 0 ? (
            <StatePanel
              variant="empty"
              title="No cases in this queue"
              message="Hospital discharges sent to POST /api/integrations/hospital/discharge will appear here."
            />
          ) : (
            <ul className="space-y-2.5">
              {cases.map((c) => {
                const isSelected = c.recoveryCaseId === selectedCaseId;
                return (
                  <li key={c.recoveryCaseId}>
                    <button
                      type="button"
                      onClick={() => setSelectedCaseId(c.recoveryCaseId)}
                      className={`w-full rounded-2xl border p-4 text-left transition ${
                        isSelected
                          ? 'border-indigo-500 bg-indigo-50/70 ring-1 ring-indigo-300'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-sm font-bold text-slate-900">
                          {c.patient?.name || 'Unnamed Patient'}
                        </p>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            STATUS_BADGE[c.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {c.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-700">
                        {c.diagnosis || 'Post-discharge care'}
                      </p>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                        <span>{c.hospitalId}</span>
                        <span>Ext ID: {c.externalPatientId}</span>
                        <span>Discharged: {c.dischargeDate || 'N/A'}</span>
                      </div>
                      {c.hasUnresolvedConflicts && (
                        <p className="mt-2 mr-1.5 inline-flex items-center gap-1 rounded-md bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-900">
                          <ShieldAlert className="h-3 w-3" aria-hidden="true" />
                          {c.unresolvedConflictsCount} conflict(s)
                        </p>
                      )}
                      {c.extractionSummary?.warningsCount > 0 && (
                        <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          {c.extractionSummary.warningsCount} AI warning(s)
                        </p>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section className="space-y-5 lg:col-span-8">
          {loadingDetail && <StatePanel variant="loading" title="Loading case details..." />}

          {!loadingDetail && !recoveryCase && (
            <StatePanel
              variant="empty"
              title="Select a discharged patient"
              message="Choose a case from the left queue to inspect the source record and approve the recovery plan."
            />
          )}

          {!loadingDetail && recoveryCase && (
            <>
              <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-2xs space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-indigo-700">
                      {recoveryCase.hospitalId} • {recoveryCase.caseCode} • Encounter{' '}
                      {recoveryCase.externalEncounterId}
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">
                      {patient?.name} {patient?.age !== null && patient?.age !== undefined ? `(${patient.age} yrs)` : ''}
                    </h2>
                    <p className="text-xs text-slate-600">
                      External Patient ID: <span className="font-mono">{recoveryCase.externalPatientId}</span>{' '}
                      • Internal ID: <span className="font-mono">{recoveryCase.patientId}</span>
                    </p>
                  </div>

                  <div className="text-right text-xs">
                    <span
                      className={`inline-flex rounded-full border px-2.5 py-1 font-bold uppercase ${
                        STATUS_BADGE[recoveryCase.status] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {recoveryCase.status.replace(/_/g, ' ')}
                    </span>
                    {detail.consent && (
                      <p className="mt-1 text-emerald-700 font-semibold">
                        Consent: {detail.consent.status} ({new Date(detail.consent.recorded_at).toLocaleDateString()})
                      </p>
                    )}
                  </div>
                </div>

                {extraction?.warnings?.length > 0 && (
                  <StatePanel
                    variant="error"
                    title="AI Extraction Uncertainties Flagged for Clinician Review"
                    message={extraction.warnings.join(' • ')}
                  />
                )}

                {dataConflicts.length > 0 && (
                  <div className="rounded-2xl border-2 border-red-300 bg-red-50/80 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-red-900">
                        <ShieldAlert className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
                        <h3 className="text-sm font-bold">
                          Patient / Document Data Conflicts ({dataConflicts.length})
                        </h3>
                      </div>
                      <span className="rounded-full bg-red-200 px-2.5 py-0.5 text-[11px] font-bold uppercase text-red-950">
                        {hasUnresolvedConflicts ? 'Approval Blocked Until Resolved' : 'All Resolved'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {dataConflicts.map((conflict) => {
                        const draft = conflictDrafts[conflict.id] || {};
                        return (
                          <div
                            key={conflict.id}
                            className={`rounded-xl border p-3.5 text-xs space-y-2.5 ${
                              conflict.resolved
                                ? 'border-emerald-300 bg-emerald-50/70'
                                : 'border-red-200 bg-white'
                            }`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-bold text-slate-900">
                                [{conflict.field.toUpperCase()}] {conflict.title}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  conflict.resolved
                                    ? 'bg-emerald-200 text-emerald-950'
                                    : 'bg-red-100 text-red-900'
                                }`}
                              >
                                {conflict.resolved ? 'Resolved' : conflict.severity}
                              </span>
                            </div>

                            <p className="text-slate-700">{conflict.explanation}</p>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                                <p className="text-[10px] font-bold uppercase text-slate-500">
                                  {conflict.hospitalRecordSource}
                                </p>
                                <p className="mt-0.5 font-semibold text-slate-900">
                                  {conflict.hospitalRecordValue}
                                </p>
                              </div>
                              <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-2.5">
                                <p className="text-[10px] font-bold uppercase text-amber-800">
                                  {conflict.dischargeDocumentSource}
                                </p>
                                <p className="mt-0.5 font-semibold text-slate-900">
                                  {conflict.dischargeDocumentValue}
                                </p>
                              </div>
                            </div>

                            {conflict.resolved ? (
                              <p className="text-emerald-900 font-medium">
                                Resolved ({conflict.resolutionChoice}) by {conflict.resolvedBy}: “
                                {conflict.resolutionNote}”
                              </p>
                            ) : (
                              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                                <select
                                  value={draft.choice || 'use_hospital_record'}
                                  onChange={(e) =>
                                    setConflictDrafts((prev) => ({
                                      ...prev,
                                      [conflict.id]: { ...draft, choice: e.target.value },
                                    }))
                                  }
                                  className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                                >
                                  <option value="use_hospital_record">Trust HMS Patient Record</option>
                                  <option value="use_discharge_document">Trust Discharge Narrative</option>
                                  <option value="manual_clinician_override">Manual Clinician Edit</option>
                                </select>
                                <input
                                  type="text"
                                  value={draft.note || ''}
                                  onChange={(e) =>
                                    setConflictDrafts((prev) => ({
                                      ...prev,
                                      [conflict.id]: { ...draft, note: e.target.value },
                                    }))
                                  }
                                  placeholder="Clinician verification note (required)..."
                                  className="min-h-[38px] flex-1 rounded-lg border border-slate-300 px-3 py-1 text-xs"
                                />
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleResolveConflict(conflict.id)}
                                  className="min-h-[38px] rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                                >
                                  Mark Resolved
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Side-by-side comparison: Source Record vs Editable Extraction */}
              <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <div className="space-y-4 xl:col-span-5">
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <FileText className="h-4 w-4 text-slate-600" aria-hidden="true" />
                      <h3>Original Hospital Source Record</h3>
                    </div>
                    <pre className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-xl bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
                      {sourceDoc?.sourceText || recoveryCase.dischargeSummaryText || 'No source text.'}
                    </pre>
                  </div>

                  {recoveryCase.labReportsPayload?.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-2.5">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                        <FlaskConical className="h-4 w-4 text-indigo-700" aria-hidden="true" />
                        <h3>Hospital Lab Reports</h3>
                      </div>
                      <ul className="space-y-2 text-xs">
                        {recoveryCase.labReportsPayload.map((lab, idx) => (
                          <li key={idx} className="rounded-lg bg-slate-50 p-2.5">
                            <div className="flex justify-between font-semibold text-slate-900">
                              <span>{lab.test_name}</span>
                              <span>
                                {lab.result} {lab.unit}
                              </span>
                            </div>
                            {(lab.reference_range || lab.status) && (
                              <p className="mt-0.5 text-slate-600">
                                Ref: {lab.reference_range || 'N/A'} • Status: {lab.status || 'N/A'}
                              </p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {draftFields && (
                  <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 xl:col-span-7">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-base font-bold text-slate-900">
                        Extracted Recovery Plan Draft
                      </h3>
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                        Model: {extraction?.model || 'N/A'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Discharge Date
                        </label>
                        <input
                          type="text"
                          value={draftFields.patientSummary?.dischargeDate || ''}
                          onChange={(e) =>
                            setDraftFields((prev) => ({
                              ...prev,
                              patientSummary: {
                                ...prev.patientSummary,
                                dischargeDate: e.target.value,
                              },
                            }))
                          }
                          className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700">
                          Department / Clinician
                        </label>
                        <input
                          type="text"
                          value={draftFields.patientSummary?.departmentOrClinician || ''}
                          onChange={(e) =>
                            setDraftFields((prev) => ({
                              ...prev,
                              patientSummary: {
                                ...prev.patientSummary,
                                departmentOrClinician: e.target.value,
                              },
                            }))
                          }
                          className="mt-1 min-h-[40px] w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700">
                          Patient Plain-Language Overview
                        </label>
                        <textarea
                          rows={2}
                          value={draftFields.patientSummary?.plainLanguageOverview || ''}
                          onChange={(e) =>
                            setDraftFields((prev) => ({
                              ...prev,
                              patientSummary: {
                                ...prev.patientSummary,
                                plainLanguageOverview: e.target.value,
                              },
                            }))
                          }
                          className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-1.5 text-sm"
                        />
                      </div>
                    </div>

                    <div className="space-y-3 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-slate-900">
                          Medications ({draftFields.medications?.length || 0})
                        </h4>
                        <button
                          type="button"
                          onClick={addMedication}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Add</span>
                        </button>
                      </div>

                      {(draftFields.medications || []).map((med, idx) => (
                        <div
                          key={med.id || idx}
                          className={`rounded-xl border p-3 space-y-2 ${
                            med.needsReview
                              ? 'border-amber-300 bg-amber-50/40'
                              : 'border-slate-200 bg-slate-50/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-600">
                              Med #{idx + 1}{' '}
                              {med.uncertaintyReason && `• ${med.uncertaintyReason}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => removeMedication(idx)}
                              className="text-xs font-semibold text-red-700 hover:underline"
                            >
                              <Trash2 className="h-3.5 w-3.5 inline" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <input
                              type="text"
                              placeholder="Name"
                              value={med.name || ''}
                              onChange={(e) => updateMedication(idx, 'name', e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Strength (e.g. 500 mg)"
                              value={med.strength || ''}
                              onChange={(e) => updateMedication(idx, 'strength', e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Dose (e.g. 1 tablet)"
                              value={med.dose || ''}
                              onChange={(e) => updateMedication(idx, 'dose', e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Frequency"
                              value={med.frequency || ''}
                              onChange={(e) => updateMedication(idx, 'frequency', e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Duration"
                              value={med.duration || ''}
                              onChange={(e) => updateMedication(idx, 'duration', e.target.value)}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                            <input
                              type="text"
                              placeholder="Plain explanation"
                              value={med.plainExplanation || ''}
                              onChange={(e) =>
                                updateMedication(idx, 'plainExplanation', e.target.value)
                              }
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="space-y-3 border-t border-slate-100 pt-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-sm font-bold text-slate-900">
                          Follow-Up Appointments ({draftFields.followUps?.length || 0})
                        </h4>
                        <button
                          type="button"
                          onClick={addFollowUp}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Add</span>
                        </button>
                      </div>
                      {(draftFields.followUps || []).map((fu, idx) => (
                        <div key={fu.id || idx} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-2.5 sm:grid-cols-4">
                          <input
                            type="text"
                            placeholder="Clinic / Doctor"
                            value={fu.specialtyOrDoctor || ''}
                            onChange={(e) =>
                              updateFollowUp(idx, 'specialtyOrDoctor', e.target.value)
                            }
                            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder="YYYY-MM-DD"
                            value={fu.date || ''}
                            onChange={(e) => updateFollowUp(idx, 'date', e.target.value)}
                            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Time"
                            value={fu.time || ''}
                            onChange={(e) => updateFollowUp(idx, 'time', e.target.value)}
                            className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                          />
                          <div className="flex gap-1">
                            <input
                              type="text"
                              placeholder="Location"
                              value={fu.location || ''}
                              onChange={(e) => updateFollowUp(idx, 'location', e.target.value)}
                              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => removeFollowUp(idx)}
                              className="px-1.5 text-red-700"
                              aria-label="Remove follow-up"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3">
                      {[
                        { key: 'diet', label: 'Diet Guidance' },
                        { key: 'activity', label: 'Activity Limits' },
                        { key: 'woundCare', label: 'Wound Care' },
                      ].map(({ key, label }) => (
                        <div key={key}>
                          <label className="block text-xs font-semibold text-slate-700">
                            {label}
                          </label>
                          <textarea
                            rows={2}
                            value={draftFields.instructions?.[key]?.plainExplanation || ''}
                            onChange={(e) =>
                              updateInstruction(key, 'plainExplanation', e.target.value)
                            }
                            className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-slate-100 pt-3">
                      <label
                        htmlFor="clinician-notes"
                        className="block text-xs font-semibold text-slate-700"
                      >
                        Clinician Verification Notes (optional)
                      </label>
                      <textarea
                        id="clinician-notes"
                        rows={2}
                        value={clinicianNotes}
                        onChange={(e) => setClinicianNotes(e.target.value)}
                        placeholder="Document any corrections made during clinician review..."
                        className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>

                    {showRejectBox && (
                      <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
                        <label className="block text-xs font-bold text-red-900">
                          Rejection Reason (required)
                        </label>
                        <input
                          type="text"
                          value={rejectionReason}
                          onChange={(e) => setRejectionReason(e.target.value)}
                          placeholder="e.g., Missing prescription duration; contact discharging ward."
                          className="w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busy || !rejectionReason.trim()}
                            onClick={handleReject}
                            className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
                          >
                            Confirm Rejection
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowRejectBox(false)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleSaveDraft}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Save className="h-4 w-4" aria-hidden="true" />
                          <span>Save Draft Edits</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleRetryExtraction}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
                        >
                          <RefreshCw className="h-4 w-4" aria-hidden="true" />
                          <span>Retry AI Extraction</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setShowRejectBox((v) => !v)}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                        >
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          <span>Reject Draft</span>
                        </button>

                        <button
                          type="button"
                          disabled={busy || hasUnresolvedConflicts}
                          title={
                            hasUnresolvedConflicts
                              ? 'Resolve all flagged data conflicts before approving'
                              : undefined
                          }
                          onClick={handleApprove}
                          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {recoveryCase.status === 'active_monitoring' ? (
                            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
                          )}
                          <span>
                            {hasUnresolvedConflicts
                              ? 'Resolve Conflicts to Approve'
                              : recoveryCase.status === 'active_monitoring'
                              ? 'Update Approved Plan'
                              : 'Approve Recovery Plan'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
