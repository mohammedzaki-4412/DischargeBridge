import { supabaseAdmin } from '../config/supabase.js';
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
export async function getDashboardData({ uid }) {
  const [activePlan, docsRes, remindersRes] = await Promise.all([
    getActivePlan({ uid }),
    supabaseAdmin
      .from('documents')
      .select('id, file_name, mime_type, size_bytes, status, latest_extraction_id, uploaded_at')
      .eq('user_id', uid)
      .order('uploaded_at', { ascending: false })
      .limit(5),
    supabaseAdmin
      .from('reminders')
      .select('*')
      .eq('user_id', uid)
      .order('due_at', { ascending: true })
      .limit(25),
  ]);

  if (docsRes.error) {
    throw createHttpError(500, 'DASHBOARD_DOCS_FAILED', docsRes.error.message);
  }
  if (remindersRes.error) {
    throw createHttpError(500, 'DASHBOARD_REMINDERS_FAILED', remindersRes.error.message);
  }

  const recentDocRow = docsRes.data?.[0] || null;
  const recentDocument = recentDocRow
    ? {
        documentId: recentDocRow.id,
        fileName: recentDocRow.file_name,
        mimeType: recentDocRow.mime_type,
        sizeBytes: recentDocRow.size_bytes,
        status: recentDocRow.status,
        latestExtractionId: recentDocRow.latest_extraction_id || null,
        uploadedAt: recentDocRow.uploaded_at,
      }
    : null;

  const upcomingReminders = (remindersRes.data || []).map(mapReminderRow);
  const pendingRemindersCount = upcomingReminders.filter(
    (r) => r.status === 'pending'
  ).length;

  const confirmedFields = activePlan?.confirmedFields || null;

  return {
    activePlan,
    recentDocument,
    upcomingReminders,
    counts: {
      documentsCount: docsRes.data?.length || 0,
      pendingRemindersCount,
      medicationsCount: confirmedFields?.medications?.length || 0,
      followUpsCount: confirmedFields?.followUps?.length || 0,
    },
  };
}
