import { supabaseAdmin } from '../config/supabase.js';
import { isSchemaMissingError } from '../utils/validation.js';
import {
  CONFIGURED_RED_FLAG_SYMPTOMS,
  checkInInputSchema,
  runMonitoringAssessmentForCase,
} from './monitoring.service.js';
import { getActivePlan } from './plan.service.js';

function createHttpError(statusCode, code, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

function mapCheckInRow(row) {
  return {
    checkInId: row.id,
    recoveryCaseId: row.recovery_case_id,
    painLevel: row.pain_level,
    overallFeeling: row.overall_feeling,
    medicationsTaken: row.medications_taken,
    temperatureCelsius: row.temperature_celsius,
    symptoms: Array.isArray(row.symptoms) ? row.symptoms : [],
    notes: row.notes,
    submittedAt: row.submitted_at,
  };
}

/**
 * Loads the patient's hospital recovery overview: hospital discharge context,
 * clinician-approved plan (never unverified drafts), check-in history, and emergency guidance.
 */
export async function getPatientRecoveryOverview({ uid, patientId = null }) {
  const caseQuery = patientId
    ? supabaseAdmin
        .from('recovery_cases')
        .select('*')
        .or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
        .order('created_at', { ascending: false })
        .limit(5)
    : supabaseAdmin
        .from('recovery_cases')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(5);

  const [activePlan, caseRes] = await Promise.all([
    getActivePlan({ uid, patientId }),
    caseQuery,
  ]);

  if (caseRes.error && !isSchemaMissingError(caseRes.error)) {
    throw createHttpError(500, 'RECOVERY_OVERVIEW_FAILED', caseRes.error.message);
  }

  const cases = caseRes.error ? [] : caseRes.data || [];
  const primaryCase =
    cases.find((c) => c.status === 'active_monitoring') || cases[0] || null;

  let checkIns = [];
  let activeAlerts = [];
  let consentRecord = null;

  if (primaryCase) {
    const [ciRes, alertRes, consentRes] = await Promise.all([
      supabaseAdmin
        .from('recovery_check_ins')
        .select('*')
        .eq('recovery_case_id', primaryCase.id)
        .order('submitted_at', { ascending: false })
        .limit(30),
      supabaseAdmin
        .from('recovery_alerts')
        .select('id, alert_type, severity, title, description, status, created_at')
        .eq('recovery_case_id', primaryCase.id)
        .in('status', ['active', 'acknowledged'])
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('consent_records')
        .select('status, recorded_at, hospital_id')
        .eq('patient_id', primaryCase.patient_id)
        .order('recorded_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    checkIns = (ciRes.data || []).map(mapCheckInRow);
    activeAlerts = alertRes.data || [];
    consentRecord = consentRes.data || null;
  }

  const confirmedEmergencyContacts =
    activePlan?.confirmedFields?.instructions?.emergencyContacts || [];
  const confirmedPrecautions =
    activePlan?.confirmedFields?.instructions?.precautions || [];

  return {
    activePlan,
    hospitalCase: primaryCase
      ? {
          recoveryCaseId: primaryCase.id,
          caseCode: primaryCase.case_code,
          hospitalId: primaryCase.hospital_id,
          externalPatientId: primaryCase.external_patient_id,
          externalEncounterId: primaryCase.external_encounter_id,
          diagnosis: primaryCase.diagnosis,
          dischargeDate: primaryCase.discharge_date,
          followUpDate: primaryCase.follow_up_date,
          labReports: primaryCase.lab_reports_payload || [],
          status: primaryCase.status,
          approvedPlanId: primaryCase.approved_plan_id,
          lastCheckInAt: primaryCase.last_check_in_at,
          nextCheckInDueAt: primaryCase.next_check_in_due_at,
        }
      : null,
    pendingClinicianReview: Boolean(
      primaryCase && primaryCase.status === 'pending_clinician_review'
    ),
    consentRecord,
    checkIns,
    activeAlerts,
    redFlagCatalog: CONFIGURED_RED_FLAG_SYMPTOMS.map((item) => ({
      code: item.code,
      label: item.label,
      severity: item.severity,
      emergencyGuidance: item.emergencyGuidance,
    })),
    emergencyGuidance: {
      instructions:
        'If you experience chest pain, trouble breathing, severe bleeding, fainting, confusion, or high fever (>38.5°C), seek emergency care immediately.',
      precautions: confirmedPrecautions,
      contacts: confirmedEmergencyContacts,
    },
  };
}

/**
 * Submits a patient's daily recovery check-in and triggers the deterministic monitoring engine.
 */
export async function submitPatientCheckIn({ uid, patientId = null, body }) {
  const parsed = checkInInputSchema.safeParse(body || {});
  if (!parsed.success) {
    throw createHttpError(
      400,
      'INVALID_CHECK_IN',
      'Check-in submission failed validation.',
      parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }

  const input = parsed.data;

  let caseQuery = supabaseAdmin
    .from('recovery_cases')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1);

  if (input.recoveryCaseId) {
    caseQuery = caseQuery.eq('id', input.recoveryCaseId);
  } else {
    caseQuery = caseQuery.eq('status', 'active_monitoring');
  }

  caseQuery = patientId
    ? caseQuery.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : caseQuery.eq('user_id', uid);

  const { data: caseRow, error: caseErr } = await caseQuery.maybeSingle();

  if (caseErr) {
    throw createHttpError(500, 'CASE_LOOKUP_FAILED', caseErr.message);
  }
  if (!caseRow) {
    throw createHttpError(
      400,
      'NO_ACTIVE_MONITORING_CASE',
      'Daily check-ins become available once a hospital clinician approves your recovery plan.'
    );
  }
  if (caseRow.status === 'pending_clinician_review') {
    throw createHttpError(
      400,
      'CLINICIAN_APPROVAL_PENDING',
      'Your hospital recovery plan is still awaiting clinician approval before daily monitoring begins.'
    );
  }

  const { data: ciRow, error: ciErr } = await supabaseAdmin
    .from('recovery_check_ins')
    .insert({
      recovery_case_id: caseRow.id,
      patient_id: caseRow.patient_id,
      user_id: uid,
      pain_level: input.painLevel,
      overall_feeling: input.overallFeeling,
      medications_taken: input.medicationsTaken,
      temperature_celsius: input.temperatureCelsius,
      symptoms: input.symptoms,
      notes: input.notes,
    })
    .select('*')
    .single();

  if (ciErr || !ciRow) {
    throw createHttpError(500, 'CHECK_IN_SAVE_FAILED', ciErr?.message || 'Unable to save check-in.');
  }

  const assessment = await runMonitoringAssessmentForCase({
    recoveryCaseId: caseRow.id,
    triggerCheckInId: ciRow.id,
    refreshAiSummary: true,
  });

  return {
    checkIn: mapCheckInRow(ciRow),
    assessment: {
      priorityScore: assessment.priorityScore,
      priorityLevel: assessment.priorityLevel,
      triggeredRedFlags: assessment.triggeredRedFlags,
      hasEmergencyRedFlag: assessment.hasEmergencyRedFlag,
      newlyCreatedAlertsCount: assessment.newlyCreatedAlertsCount,
    },
    emergencyGuidance: assessment.hasEmergencyRedFlag
      ? 'You reported urgent warning symptoms. Please contact emergency services or your hospital care team immediately.'
      : null,
  };
}

/**
 * Records separate patient acknowledgment/self-attestation on a clinician-approved plan.
 */
export async function recordPatientPlanAttestation({ uid, patientId = null, planId }) {
  let query = supabaseAdmin
    .from('plans')
    .update({
      patient_attested: true,
      patient_attested_at: new Date().toISOString(),
    })
    .eq('id', planId);

  query = patientId
    ? query.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : query.eq('user_id', uid);

  const { data, error } = await query.select('id, patient_attested, patient_attested_at, clinician_approved').maybeSingle();

  if (error) {
    throw createHttpError(500, 'ATTESTATION_FAILED', error.message);
  }
  if (!data) {
    throw createHttpError(404, 'PLAN_NOT_FOUND', 'Recovery plan not found.');
  }

  return {
    planId: data.id,
    patientAttested: data.patient_attested,
    patientAttestedAt: data.patient_attested_at,
    clinicianApproved: data.clinician_approved,
  };
}
