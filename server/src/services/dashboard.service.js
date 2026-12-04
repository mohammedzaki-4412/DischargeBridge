import { supabaseAdmin } from '../config/supabase.js';
import { isSchemaMissingError } from '../utils/validation.js';
import { getActivePlan } from './plan.service.js';

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function mapReminderRow(row) {
  return {
    reminderId: row.id,
    planId: row.plan_id,
    title: row.title,
    type: row.type,
    dueAt: row.due_at,
    scheduleLabel: row.schedule_label,
    status: row.status,
    completedAt: row.completed_at,
    sourceField: row.source_field,
  };
}

/**
 * Fetches the patient's active confirmed plan, latest uploaded document,
 * reminders, and summary counts.
 */
export async function getDashboardData({ uid, patientId = null }) {
  const filterExpr = patientId ? `user_id.eq.${uid},patient_id.eq.${patientId}` : null;

  const docsQuery = supabaseAdmin
    .from('documents')
    .select('*')
    .order('uploaded_at', { ascending: false })
    .limit(10);

  const remindersQuery = supabaseAdmin
    .from('reminders')
    .select('*')
    .order('due_at', { ascending: true })
    .limit(25);

  const casesQuery = patientId
    ? supabaseAdmin
        .from('recovery_cases')
        .select('*')
        .or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
    : supabaseAdmin
        .from('recovery_cases')
        .select('*')
        .eq('user_id', uid)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

  const [activePlan, docsRes, remindersRes, caseRes] = await Promise.all([
    getActivePlan({ uid, patientId }),
    filterExpr ? docsQuery.or(filterExpr) : docsQuery.eq('user_id', uid),
    filterExpr ? remindersQuery.or(filterExpr) : remindersQuery.eq('user_id', uid),
    casesQuery.then((res) => res).catch(() => ({ data: null, error: null })),
  ]);

  if (docsRes.error) {
    throw createHttpError(500, 'DASHBOARD_DOCS_FAILED', docsRes.error.message);
  }
  if (remindersRes.error) {
    throw createHttpError(500, 'DASHBOARD_REMINDERS_FAILED', remindersRes.error.message);
  }
  if (caseRes?.error && !isSchemaMissingError(caseRes.error)) {
    throw createHttpError(500, 'DASHBOARD_CASES_FAILED', caseRes.error.message);
  }

  const hospitalDocs = (docsRes.data || []).filter(
    (d) => d.source_type === 'hospital_integration'
  );

  const upcomingReminders = (remindersRes.data || []).map(mapReminderRow);
  const pendingRemindersCount = upcomingReminders.filter(
    (r) => r.status === 'pending'
  ).length;

  const caseRow = caseRes?.data || null;
  const approvedPlan =
    activePlan && activePlan.approvalStatus !== 'rejected' ? activePlan : null;

  const extractionStatus = caseRow
    ? caseRow.extraction_status || (caseRow.latest_extraction_id ? 'completed' : 'pending')
    : null;

  let dashboardState = 'NO_DISCHARGE';
  if (approvedPlan) {
    dashboardState = 'APPROVED';
  } else if (caseRow) {
    if (caseRow.status === 'plan_rejected') {
      dashboardState = 'REJECTED';
    } else if (
      ['pending', 'processing', 'failed'].includes(extractionStatus) ||
      !caseRow.latest_extraction_id
    ) {
      dashboardState = 'PREPARING_PLAN';
    } else {
      dashboardState = 'AWAITING_APPROVAL';
    }
  }

  const confirmedFields = approvedPlan?.confirmedFields || null;

  return {
    dashboardState,
    activePlan: approvedPlan,
    upcomingReminders,
    hospitalCase: caseRow
      ? {
          recoveryCaseId: caseRow.id,
          caseCode: caseRow.case_code,
          hospitalId: caseRow.hospital_id,
          externalEncounterId: caseRow.external_encounter_id,
          diagnosis: caseRow.diagnosis,
          dischargeDate: caseRow.discharge_date,
          followUpDate: caseRow.follow_up_date,
          status: caseRow.status,
          extractionStatus,
          lastCheckInAt: caseRow.last_check_in_at,
          nextCheckInDueAt: caseRow.next_check_in_due_at,
          approvedPlanId: caseRow.approved_plan_id,
        }
      : null,
    counts: {
      documentsCount: hospitalDocs.length,
      pendingRemindersCount,
      medicationsCount: confirmedFields?.medications?.length || 0,
      followUpsCount: confirmedFields?.followUps?.length || 0,
    },
  };
}
