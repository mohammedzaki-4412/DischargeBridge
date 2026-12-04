import { supabaseAdmin } from '../config/supabase.js';
import {
  AI_TREND_DISCLAIMER,
  PRIORITY_MODEL_DISCLAIMER,
  runMonitoringAssessmentForCase,
} from './monitoring.service.js';

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Loads real-time Supabase metrics, ranked recovery cases, active alerts,
 * latest patient check-ins, AI summaries, and staff follow-up actions.
 */
export async function getCoordinatorDashboardData() {
  const [patientsCountRes, casesRes, alertsRes, checkInsRes, actionsRes] =
    await Promise.all([
      supabaseAdmin.from('patients').select('id', { count: 'exact', head: true }),
      supabaseAdmin
        .from('recovery_cases')
        .select(
          `
          *,
          patients ( id, full_name, age, email, phone )
        `
        )
        .order('priority_score', { ascending: false })
        .order('updated_at', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from('recovery_alerts')
        .select(
          `
          *,
          patients ( id, full_name, phone ),
          recovery_cases ( id, case_code, diagnosis, hospital_id )
        `
        )
        .order('created_at', { ascending: false })
        .limit(100),
      supabaseAdmin
        .from('recovery_check_ins')
        .select('*')
        .order('submitted_at', { ascending: false })
        .limit(200),
      supabaseAdmin
        .from('staff_actions')
        .select('*, recovery_cases ( id, case_code )')
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

  if (casesRes.error) {
    throw createHttpError(500, 'COORDINATOR_CASES_FAILED', casesRes.error.message);
  }
  if (alertsRes.error) {
    throw createHttpError(500, 'COORDINATOR_ALERTS_FAILED', alertsRes.error.message);
  }

  const cases = casesRes.data || [];
  const alerts = alertsRes.data || [];
  const checkIns = checkInsRes.data || [];
  const actions = actionsRes.data || [];

  const latestCheckInByCase = new Map();
  checkIns.forEach((ci) => {
    if (!latestCheckInByCase.has(ci.recovery_case_id)) {
      latestCheckInByCase.set(ci.recovery_case_id, ci);
    }
  });

  const activeAlertsByCase = new Map();
  alerts.forEach((al) => {
    if (al.status === 'active') {
      activeAlertsByCase.set(
        al.recovery_case_id,
        (activeAlertsByCase.get(al.recovery_case_id) || 0) + 1
      );
    }
  });

  const nowMs = Date.now();
  const rankedCases = cases.map((c) => {
    const latestCi = latestCheckInByCase.get(c.id) || null;
    const referenceMs = latestCi
      ? new Date(latestCi.submitted_at).getTime()
      : c.approved_plan_id
      ? new Date(c.updated_at).getTime()
      : null;

    const hoursSinceCheckIn =
      c.status === 'active_monitoring' && referenceMs
        ? Math.max(0, Math.round(((nowMs - referenceMs) / (1000 * 60 * 60)) * 10) / 10)
        : null;

    return {
      recoveryCaseId: c.id,
      caseCode: c.case_code,
      hospitalId: c.hospital_id,
      externalPatientId: c.external_patient_id,
      externalEncounterId: c.external_encounter_id,
      diagnosis: c.diagnosis,
      dischargeDate: c.discharge_date,
      followUpDate: c.follow_up_date,
      status: c.status,
      priorityScore: c.priority_score,
      priorityLevel: c.priority_level,
      priorityReasons: Array.isArray(c.priority_reasons) ? c.priority_reasons : [],
      activeAlertsCount: activeAlertsByCase.get(c.id) || 0,
      lastCheckInAt: c.last_check_in_at,
      nextCheckInDueAt: c.next_check_in_due_at,
      hoursSinceCheckIn,
      isCheckInMissed: Boolean(hoursSinceCheckIn !== null && hoursSinceCheckIn > 24),
      aiTrendSummary: c.ai_trend_summary,
      aiTrendSummaryAt: c.ai_trend_summary_at,
      patient: c.patients
        ? {
            patientId: c.patients.id,
            name: c.patients.full_name,
            age: c.patients.age,
            email: c.patients.email,
            phone: c.patients.phone,
          }
        : null,
      latestCheckIn: latestCi
        ? {
            checkInId: latestCi.id,
            painLevel: latestCi.pain_level,
            overallFeeling: latestCi.overall_feeling,
            medicationsTaken: latestCi.medications_taken,
            temperatureCelsius: latestCi.temperature_celsius,
            symptoms: latestCi.symptoms || [],
            notes: latestCi.notes,
            submittedAt: latestCi.submitted_at,
          }
        : null,
    };
  });

  const activeAlerts = alerts.filter((a) => a.status === 'active');
  const missedCheckInsCount = rankedCases.filter((c) => c.isCheckInMissed).length;

  return {
    disclaimers: {
      priorityModel: PRIORITY_MODEL_DISCLAIMER,
      aiTrendSummary: AI_TREND_DISCLAIMER,
    },
    metrics: {
      totalEnrolledPatients: patientsCountRes.count ?? cases.length,
      totalCases: cases.length,
      patientsRequiringReview: cases.filter((c) => c.status === 'pending_clinician_review').length,
      activeMonitoringCases: cases.filter((c) => c.status === 'active_monitoring').length,
      activeAlertsCount: activeAlerts.length,
      criticalAlertsCount: activeAlerts.filter((a) => a.severity === 'critical').length,
      missedCheckInsCount,
    },
    rankedCases,
    alerts: alerts.map((a) => ({
      alertId: a.id,
      recoveryCaseId: a.recovery_case_id,
      caseCode: a.recovery_cases?.case_code || null,
      diagnosis: a.recovery_cases?.diagnosis || null,
      hospitalId: a.recovery_cases?.hospital_id || null,
      patientName: a.patients?.full_name || 'Unknown Patient',
      patientPhone: a.patients?.phone || null,
      alertType: a.alert_type,
      severity: a.severity,
      title: a.title,
      description: a.description,
      ruleCode: a.rule_code,
      status: a.status,
      acknowledgedAt: a.acknowledged_at,
      resolvedAt: a.resolved_at,
      createdAt: a.created_at,
    })),
    recentActions: actions.map((act) => ({
      actionId: act.id,
      recoveryCaseId: act.recovery_case_id,
      caseCode: act.recovery_cases?.case_code || null,
      alertId: act.alert_id,
      actorRole: act.actor_role,
      actorName: act.actor_name,
      actionType: act.action_type,
      notes: act.notes,
      createdAt: act.created_at,
    })),
  };
}

/**
 * Re-evaluates all active monitoring recovery cases to catch missed check-ins and update scores.
 */
export async function reassessAllActiveCases({ actor }) {
  const { data: activeCases, error } = await supabaseAdmin
    .from('recovery_cases')
    .select('id')
    .eq('status', 'active_monitoring');

  if (error) {
    throw createHttpError(500, 'REASSESS_FETCH_FAILED', error.message);
  }

  let reassessedCount = 0;
  let newAlertsCount = 0;

  for (const row of activeCases || []) {
    const res = await runMonitoringAssessmentForCase({
      recoveryCaseId: row.id,
      refreshAiSummary: false,
    });
    reassessedCount += 1;
    newAlertsCount += res.newlyCreatedAlertsCount || 0;
  }

  return {
    reassessedCount,
    newAlertsCount,
    assessedBy: actor.displayName || actor.email,
    assessedAt: new Date().toISOString(),
  };
}

export async function refreshCaseAiSummary({ caseId }) {
  const res = await runMonitoringAssessmentForCase({
    recoveryCaseId: caseId,
    refreshAiSummary: true,
  });
  return {
    recoveryCaseId: caseId,
    aiTrendSummary: res.aiTrendSummary,
    priorityScore: res.priorityScore,
    priorityLevel: res.priorityLevel,
  };
}

export async function updateAlertStatus({
  alertId,
  nextStatus,
  actor,
  notes = null,
}) {
  const { data: existing, error: findErr } = await supabaseAdmin
    .from('recovery_alerts')
    .select('*')
    .eq('id', alertId)
    .maybeSingle();

  if (findErr) {
    throw createHttpError(500, 'ALERT_LOOKUP_FAILED', findErr.message);
  }
  if (!existing) {
    throw createHttpError(404, 'ALERT_NOT_FOUND', 'Recovery alert not found.');
  }

  const now = new Date().toISOString();
  const updatePayload =
    nextStatus === 'acknowledged'
      ? {
          status: 'acknowledged',
          acknowledged_by: actor.uid,
          acknowledged_at: now,
        }
      : {
          status: 'resolved',
          acknowledged_by: existing.acknowledged_by || actor.uid,
          acknowledged_at: existing.acknowledged_at || now,
          resolved_at: now,
        };

  const { data: updated, error: updateErr } = await supabaseAdmin
    .from('recovery_alerts')
    .update(updatePayload)
    .eq('id', alertId)
    .select('*')
    .single();

  if (updateErr || !updated) {
    throw createHttpError(500, 'ALERT_UPDATE_FAILED', updateErr?.message || 'Unable to update alert.');
  }

  await supabaseAdmin.from('staff_actions').insert({
    recovery_case_id: existing.recovery_case_id,
    alert_id: alertId,
    actor_user_id: actor.uid,
    actor_role: actor.role,
    actor_name: actor.displayName || actor.email,
    action_type: nextStatus === 'acknowledged' ? 'alert_acknowledged' : 'alert_resolved',
    notes: notes?.trim() || `${nextStatus === 'acknowledged' ? 'Acknowledged' : 'Resolved'} alert: ${existing.title}`,
  });

  return updated;
}

const ALLOWED_STAFF_FOLLOWUPS = new Set(['follow_up_call', 'follow_up_note']);

export async function logStaffFollowUpAction({ caseId, actor, actionType, notes }) {
  const normalizedType = ALLOWED_STAFF_FOLLOWUPS.has(actionType)
    ? actionType
    : 'follow_up_note';
  const trimmedNotes = typeof notes === 'string' ? notes.trim() : '';

  if (!trimmedNotes) {
    throw createHttpError(400, 'MISSING_NOTES', 'Please enter follow-up action notes.');
  }

  const { data: caseRow } = await supabaseAdmin
    .from('recovery_cases')
    .select('id')
    .eq('id', caseId)
    .maybeSingle();

  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }

  const { data: actionRow, error } = await supabaseAdmin
    .from('staff_actions')
    .insert({
      recovery_case_id: caseId,
      actor_user_id: actor.uid,
      actor_role: actor.role,
      actor_name: actor.displayName || actor.email,
      action_type: normalizedType,
      notes: trimmedNotes,
    })
    .select('*')
    .single();

  if (error || !actionRow) {
    throw createHttpError(500, 'ACTION_LOG_FAILED', error?.message || 'Unable to log staff action.');
  }

  return actionRow;
}
