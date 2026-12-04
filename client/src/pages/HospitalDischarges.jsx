import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  RefreshCw,
  Send,
  Sparkles,
  XCircle,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import {
  getHospitalIntegrationStatus,
  retryCaseExtraction,
  simulateHospitalDischarge,
} from '../services/api.js';

const EVENT_BADGE = {
  processed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  duplicate_ignored: 'bg-slate-100 text-slate-700 border-slate-200',
  rejected: 'bg-red-50 text-red-800 border-red-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
};

export default function HospitalDischarges() {
  const [statusData, setStatusData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [busyKey, setBusyKey] = useState(null);

  async function loadStatus() {
    setLoading(true);
    setError('');
    try {
      const data = await getHospitalIntegrationStatus();
      setStatusData(data);
    } catch (err) {
      setError(err.message || 'Unable to load hospital integration status.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStatus();
  }, []);

  async function handleRetryExtraction(caseId) {
    if (!caseId || busyKey) return;
    setBusyKey(`retry-${caseId}`);
    setError('');
    setBanner('');
    try {
      const res = await retryCaseExtraction(caseId);
      setBanner(
        `AI extraction re-run completed (${res.model}, state: ${res.extractionStatus}, conflicts: ${res.conflictsCount}).`
      );
      await loadStatus();
    } catch (err) {
      setError(err.message || 'Unable to retry AI extraction.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSimulateDischarge() {
    if (busyKey) return;
    setBusyKey('simulate');
    setError('');
    setBanner('');
    try {
      const res = await simulateHospitalDischarge({});
      setBanner(
        `Received hospital discharge event ${res.event_id} (${res.recovery_case_code || res.recovery_case_id}).`
      );
      await loadStatus();
    } catch (err) {
      setError(err.message || 'Simulation failed.');
    } finally {
      setBusyKey(null);
    }
  }

  if (loading) {
    return <StatePanel variant="loading" title="Loading hospital integration status..." />;
  }

  const hospital = statusData?.connectedHospital || {};
  const metrics = statusData?.metrics || {};
  const recentEvents = statusData?.recentEvents || [];
  const isConnected = hospital.connectionStatus === 'connected';

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-800">
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{hospital.hospitalName || hospital.hospitalId}</span>
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                isConnected
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {isConnected ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{isConnected ? 'Integration Connected' : 'Secret Inactive'}</span>
            </span>
          </div>

          <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Hospital Discharge Integration Status
          </h1>
          <p className="text-sm text-slate-600">
            DischargeBridge receives patient discharges exclusively from the connected HMS webhook (
            <code className="font-mono text-xs">{hospital.webhookPath}</code>).
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyKey === 'simulate'}
            onClick={handleSimulateDischarge}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{busyKey === 'simulate' ? 'Sending...' : 'Simulate HMS Discharge'}</span>
          </button>

          <button
            type="button"
            onClick={loadStatus}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Refresh</span>
          </button>
        </div>
      </header>

      {error && <StatePanel variant="error" title="Integration status error" message={error} />}
      {banner && <StatePanel variant="success" title="Integration update" message={banner} />}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Total Events Received
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {metrics.totalEventsReceived ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Pending AI Extraction
          </p>
          <p className="mt-2 text-2xl font-bold text-indigo-700">
            {metrics.pendingAiExtraction ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Pending Clinician Review
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-700">
            {metrics.pendingClinicianReview ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Approved Plans
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {metrics.approvedRecoveryPlans ?? 0}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Failed Events
          </p>
          <p className="mt-2 text-2xl font-bold text-red-700">
            {metrics.failedIntegrationEvents ?? 0}
          </p>
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
            Recent Incoming Hospital Discharge Events ({recentEvents.length})
          </h2>
          <Link to="/clinician" className="text-xs font-semibold text-indigo-700 hover:underline">
            Open Clinician Review Queue →
          </Link>
        </div>

        {recentEvents.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No hospital discharge events received yet"
            message="When hospital staff click 'Discharge Patient' in HMS, incoming events and AI extraction drafts will appear here automatically."
          />
        ) : (
          <ul className="space-y-3">
            {recentEvents.map((ev) => (
              <li
                key={ev.id}
                className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">
                      {ev.eventId}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase ${
                        EVENT_BADGE[ev.processingStatus] || 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {ev.processingStatus} (HTTP {ev.httpStatus})
                    </span>
                    {ev.hasUnresolvedConflicts && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-[11px] font-bold text-red-900">
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        Conflict Flagged
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-semibold text-slate-900">
                    {ev.patientName || 'Patient'} {ev.caseCode ? `• ${ev.caseCode}` : ''}
                    {ev.diagnosis ? ` — ${ev.diagnosis}` : ''}
                  </p>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>Hospital: {ev.hospitalId}</span>
                    {ev.externalPatientId && <span>Ext Patient: {ev.externalPatientId}</span>}
                    <span className="inline-flex items-center gap-1">
                      <Sparkles className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                      AI Extraction: {ev.extractionStatus || 'pending'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      {new Date(ev.receivedAt).toLocaleString()}
                    </span>
                  </div>

                  {ev.errorMessage && (
                    <p className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                      <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {ev.errorCode}: {ev.errorMessage}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {ev.recoveryCaseId && (
                    <>
                      <button
                        type="button"
                        disabled={busyKey === `retry-${ev.recoveryCaseId}`}
                        onClick={() => handleRetryExtraction(ev.recoveryCaseId)}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            busyKey === `retry-${ev.recoveryCaseId}` ? 'animate-spin' : ''
                          }`}
                          aria-hidden="true"
                        />
                        <span>Retry AI Extraction</span>
                      </button>

                      <Link
                        to={`/clinician?caseId=${ev.recoveryCaseId}`}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        <span>Review Case</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
