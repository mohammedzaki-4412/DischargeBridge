import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Info,
  PhoneOutgoing,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import StatePanel from '../components/StatePanel.jsx';
import {
  acknowledgeAlert,
  getCoordinatorDashboard,
  listIntegrationEvents,
  logStaffAction,
  reassessMonitoring,
  refreshCaseAiSummary,
  resolveAlert,
  simulateHospitalDischarge,
} from '../services/api.js';

const PRIORITY_STYLE = {
  critical: 'bg-red-100 text-red-900 border-red-300',
  high: 'bg-orange-100 text-orange-900 border-orange-300',
  moderate: 'bg-amber-100 text-amber-900 border-amber-300',
  low: 'bg-emerald-100 text-emerald-900 border-emerald-300',
};

export default function CoordinatorDashboard() {
  const [data, setData] = useState(null);
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [actionDrafts, setActionDrafts] = useState({});
  const [showIntegrationLog, setShowIntegrationLog] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [dash, evData] = await Promise.all([
        getCoordinatorDashboard(),
        listIntegrationEvents().catch(() => ({ events: [] })),
      ]);
      setData(dash);
      setEvents(evData.events || []);
    } catch (err) {
      setError(err.message || 'Unable to load coordinator dashboard.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function handleReassess() {
    setBusyId('reassess');
    setError('');
    setBanner('');
    try {
      const res = await reassessMonitoring();
      setBanner(
        `Reassessed ${res.reassessedCount} active monitoring case(s); ${res.newAlertsCount} new alert(s) triggered.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message || 'Reassessment failed.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleSimulateDischarge() {
    setBusyId('simulate');
    setError('');
    setBanner('');
    try {
      const res = await simulateHospitalDischarge({});
      setBanner(
        `Simulated hospital discharge event ${res.event_id} (${res.recovery_case_code || res.recovery_case_id}). Open Clinician Review to verify and approve.`
      );
      await loadAll();
    } catch (err) {
      setError(err.message || 'Simulation failed. Ensure HOSPITAL_INTEGRATION_SECRET is set in server/.env.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleRefreshAiSummary(caseId) {
    setBusyId(`ai-${caseId}`);
    setError('');
    try {
      await refreshCaseAiSummary(caseId);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Unable to refresh AI recovery trend summary.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleAcknowledge(alertId) {
    setBusyId(`ack-${alertId}`);
    setError('');
    try {
      await acknowledgeAlert(alertId);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Unable to acknowledge alert.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleResolve(alertId) {
    setBusyId(`res-${alertId}`);
    setError('');
    try {
      await resolveAlert(alertId);
      await loadAll();
    } catch (err) {
      setError(err.message || 'Unable to resolve alert.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleLogFollowUp(caseId, actionType = 'follow_up_call') {
    const note = (actionDrafts[caseId] || '').trim();
    if (!note) return;
    setBusyId(`act-${caseId}`);
    setError('');
    try {
      await logStaffAction(caseId, actionType, note);
      setActionDrafts((prev) => ({ ...prev, [caseId]: '' }));
      setBanner('Staff follow-up action logged.');
      await loadAll();
    } catch (err) {
      setError(err.message || 'Unable to log staff follow-up.');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return <StatePanel variant="loading" title="Loading coordinator monitoring hub..." />;
  }

  const metrics = data?.metrics || {};
  const rankedCases = data?.rankedCases || [];
  const alerts = data?.alerts || [];
  const recentActions = data?.recentActions || [];

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-indigo-200 bg-white p-5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-indigo-700">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            <span>Hospital Post-Discharge Operations</span>
          </div>
          <h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
            Care Coordinator Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Real-time Supabase monitoring powered by deterministic red-flag rules and check-in adherence.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busyId === 'simulate'}
            onClick={handleSimulateDischarge}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs font-semibold text-indigo-900 hover:bg-indigo-100 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {busyId === 'simulate' ? 'Dispatching...' : 'Simulate Mock Hospital Discharge'}
            </span>
          </button>

          <button
            type="button"
            disabled={busyId === 'reassess'}
            onClick={handleReassess}
            className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-4 w-4 ${busyId === 'reassess' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Run Missed Check-In Audit</span>
          </button>
        </div>
      </header>

      <div className="rounded-xl border border-slate-200 bg-slate-100/80 px-4 py-3 text-xs text-slate-700 flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />
        <p className="leading-relaxed">
          <span className="font-semibold">Transparent Rule-Based Triage:</span>{' '}
          {data?.disclaimers?.priorityModel} {data?.disclaimers?.aiTrendSummary}
        </p>
      </div>

      {error && <StatePanel variant="error" title="Coordinator error" message={error} />}
      {banner && <StatePanel variant="success" title="Update" message={banner} />}

      {/* KPI Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-2 text-teal-700">
            <Users className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Enrolled Patients
            </h2>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {metrics.totalEnrolledPatients ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.activeMonitoringCases ?? 0} actively monitored
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-2 text-amber-700">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Patients Requiring Review
            </h2>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {metrics.patientsRequiringReview ?? 0}
          </p>
          <Link to="/clinician" className="mt-1 inline-block text-xs font-semibold text-indigo-700 hover:underline">
            Open Clinician Review →
          </Link>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-2 text-red-700">
            <BellRing className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Active Alerts
            </h2>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {metrics.activeAlertsCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-red-700 font-medium">
            {metrics.criticalAlertsCount ?? 0} critical red-flag alert(s)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
          <div className="flex items-center gap-2 text-orange-700">
            <Clock className="h-5 w-5" aria-hidden="true" />
            <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Missed Check-Ins
            </h2>
          </div>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {metrics.missedCheckInsCount ?? 0}
          </p>
          <p className="mt-1 text-xs text-slate-500">&gt;24h without check-in update</p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Ranked Recovery Cases */}
        <section className="space-y-4 xl:col-span-7">
          <h2 className="text-lg font-bold text-slate-900">
            Ranked Recovery Cases ({rankedCases.length})
          </h2>

          {rankedCases.length === 0 ? (
            <StatePanel
              variant="empty"
              title="No hospital recovery cases yet"
              message="Click 'Simulate Mock Hospital Discharge' above or send an event to POST /api/integrations/hospital/discharge."
            />
          ) : (
            <div className="space-y-4">
              {rankedCases.map((c) => (
                <article
                  key={c.recoveryCaseId}
                  className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-bold text-slate-900">
                          {c.patient?.name || 'Patient'}
                        </h3>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                          {c.hospitalId} • {c.caseCode}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                          {c.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-600">
                        {c.diagnosis || 'Post-discharge monitoring'} • Discharged:{' '}
                        {c.dischargeDate || 'N/A'} • Phone: {c.patient?.phone || 'N/A'}
                      </p>
                    </div>

                    <div className="text-right">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold uppercase ${
                          PRIORITY_STYLE[c.priorityLevel] || PRIORITY_STYLE.low
                        }`}
                      >
                        Priority {c.priorityScore}/100 ({c.priorityLevel})
                      </span>
                      {c.isCheckInMissed && (
                        <p className="mt-1 text-[11px] font-bold text-red-700">
                          Check-in overdue ({c.hoursSinceCheckIn}h)
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Transparent Rule Explanations */}
                  <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1.5">
                    <p className="font-bold text-slate-700">Prioritization Reasons (Rule-Based):</p>
                    <ul className="space-y-1">
                      {c.priorityReasons.map((reason, idx) => (
                        <li key={idx} className="flex items-start justify-between gap-2 text-slate-700">
                          <span>
                            <span className="font-mono text-[11px] text-slate-500">
                              [{reason.ruleCode}]
                            </span>{' '}
                            {reason.explanation || reason.label}
                          </span>
                          <span className="shrink-0 font-bold text-slate-900">
                            +{reason.points ?? 0}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  {/* Latest Check-In */}
                  {c.latestCheckIn ? (
                    <div className="rounded-xl border border-slate-200 p-3 text-xs space-y-1">
                      <div className="flex flex-wrap justify-between gap-2 font-semibold text-slate-800">
                        <span className="inline-flex items-center gap-1">
                          <Activity className="h-3.5 w-3.5 text-teal-700" aria-hidden="true" />
                          Latest Check-In: Feeling {c.latestCheckIn.overallFeeling} • Pain{' '}
                          {c.latestCheckIn.painLevel}/10
                        </span>
                        <span className="text-slate-500">
                          {new Date(c.latestCheckIn.submittedAt).toLocaleString()}
                        </span>
                      </div>
                      {c.latestCheckIn.symptoms?.length > 0 && (
                        <p className="text-red-800 font-semibold">
                          Symptoms: {c.latestCheckIn.symptoms.join(', ')}
                        </p>
                      )}
                      {c.latestCheckIn.notes && (
                        <p className="text-slate-600 italic">“{c.latestCheckIn.notes}”</p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs italic text-slate-500">
                      No patient daily check-ins submitted yet.
                    </p>
                  )}

                  {/* AI-Generated Decision Support Summary */}
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-3 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-indigo-900">
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        AI Recovery Trend Summary (Staff Decision Support Only)
                      </span>
                      <button
                        type="button"
                        disabled={busyId === `ai-${c.recoveryCaseId}`}
                        onClick={() => handleRefreshAiSummary(c.recoveryCaseId)}
                        className="text-[11px] font-semibold text-indigo-700 hover:underline disabled:opacity-50"
                      >
                        {busyId === `ai-${c.recoveryCaseId}` ? 'Updating...' : 'Refresh Summary'}
                      </button>
                    </div>
                    <p className="text-slate-800 leading-relaxed">
                      {c.aiTrendSummary ||
                        'Summary will appear once patient check-ins are submitted.'}
                    </p>
                  </div>

                  {/* Staff Follow-Up Action Input */}
                  <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row">
                    <input
                      type="text"
                      value={actionDrafts[c.recoveryCaseId] || ''}
                      onChange={(e) =>
                        setActionDrafts((prev) => ({
                          ...prev,
                          [c.recoveryCaseId]: e.target.value,
                        }))
                      }
                      placeholder="Log coordinator call or outreach note..."
                      className="min-h-[38px] flex-1 rounded-xl border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <button
                      type="button"
                      disabled={
                        busyId === `act-${c.recoveryCaseId}` ||
                        !(actionDrafts[c.recoveryCaseId] || '').trim()
                      }
                      onClick={() => handleLogFollowUp(c.recoveryCaseId, 'follow_up_call')}
                      className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <PhoneOutgoing className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Log Call / Follow-Up</span>
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* Alerts & Staff Actions Column */}
        <aside className="space-y-6 xl:col-span-5">
          <section className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">
              Escalation Alerts ({alerts.length})
            </h2>

            {alerts.length === 0 ? (
              <StatePanel
                variant="empty"
                title="No alerts triggered"
                message="Deterministic red-flag and missed check-in alerts will appear here."
              />
            ) : (
              <ul className="space-y-3 max-h-[520px] overflow-y-auto pr-1">
                {alerts.map((al) => (
                  <li
                    key={al.alertId}
                    className={`rounded-2xl border p-4 text-xs space-y-2 ${
                      al.status === 'active'
                        ? al.severity === 'critical'
                          ? 'border-red-300 bg-red-50'
                          : 'border-amber-300 bg-amber-50/70'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-bold text-slate-900 flex items-center gap-1.5">
                          <AlertTriangle
                            className={`h-4 w-4 shrink-0 ${
                              al.severity === 'critical' ? 'text-red-600' : 'text-amber-600'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{al.title}</span>
                        </p>
                        <p className="mt-0.5 font-medium text-slate-700">
                          {al.patientName} ({al.caseCode}) • {al.patientPhone || 'No phone'}
                        </p>
                      </div>
                      <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700 border border-slate-200">
                        {al.status}
                      </span>
                    </div>

                    <p className="text-slate-700 leading-relaxed">{al.description}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-slate-500">
                        {new Date(al.createdAt).toLocaleString()}
                      </span>
                      <div className="flex gap-2">
                        {al.status === 'active' && (
                          <button
                            type="button"
                            disabled={busyId === `ack-${al.alertId}`}
                            onClick={() => handleAcknowledge(al.alertId)}
                            className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-800"
                          >
                            <Check className="h-3 w-3" aria-hidden="true" />
                            <span>Acknowledge</span>
                          </button>
                        )}
                        {al.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busyId === `res-${al.alertId}`}
                            onClick={() => handleResolve(al.alertId)}
                            className="inline-flex items-center gap-1 rounded-lg border border-emerald-600 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-50"
                          >
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            <span>Resolve</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Staff Follow-Up History ({recentActions.length})
            </h2>
            {recentActions.length === 0 ? (
              <p className="text-xs text-slate-500">No staff actions logged yet.</p>
            ) : (
              <ul className="space-y-2 max-h-72 overflow-y-auto pr-1 text-xs">
                {recentActions.map((act) => (
                  <li key={act.actionId} className="rounded-xl bg-slate-50 p-2.5 space-y-0.5">
                    <div className="flex justify-between gap-2 font-semibold text-slate-800">
                      <span>
                        {act.actionType.replace(/_/g, ' ')} • {act.caseCode || 'Case'}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {new Date(act.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="text-slate-700">{act.notes}</p>
                    <p className="text-[11px] text-slate-500">
                      By {act.actorName || 'Staff'} ({act.actorRole})
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Hospital Integration Event Log ({events.length})
              </h2>
              <button
                type="button"
                onClick={() => setShowIntegrationLog((v) => !v)}
                className="text-xs font-semibold text-indigo-700 hover:underline"
              >
                {showIntegrationLog ? 'Hide' : 'Show'}
              </button>
            </div>
            {showIntegrationLog && (
              <ul className="space-y-2 max-h-64 overflow-y-auto text-xs">
                {events.map((ev) => (
                  <li key={ev.id} className="rounded-xl bg-slate-50 p-2.5">
                    <div className="flex justify-between font-semibold text-slate-800">
                      <span>
                        {ev.event_id} ({ev.hospital_id})
                      </span>
                      <span className="uppercase text-[10px] text-teal-800">
                        {ev.processing_status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      HTTP {ev.http_status} • {new Date(ev.received_at).toLocaleString()}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
