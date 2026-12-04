import { supabaseAdmin } from '../config/supabase.js';
import { isSchemaMissingError } from '../utils/validation.js';

const VALID_TYPES = new Set(['medication', 'appointment', 'care']);
const VALID_STATUSES = new Set(['pending', 'completed']);

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

export function mapReminderRow(row) {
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

export function validateCreateReminderInput(body) {
  const planId = typeof body?.planId === 'string' ? body.planId.trim() : '';
  const title = typeof body?.title === 'string' ? body.title.trim() : '';
  const type = typeof body?.type === 'string' ? body.type.trim() : 'medication';
  const dueAtRaw = typeof body?.dueAt === 'string' ? body.dueAt.trim() : '';
  const scheduleLabel =
    typeof body?.scheduleLabel === 'string' && body.scheduleLabel.trim()
      ? body.scheduleLabel.trim()
      : null;
  const sourceField =
    typeof body?.sourceField === 'string' && body.sourceField.trim()
      ? body.sourceField.trim()
      : null;

  if (!planId) {
    throw createHttpError(400, 'MISSING_PLAN_ID', 'A confirmed planId is required to create a reminder.');
  }
  if (!title) {
    throw createHttpError(400, 'MISSING_TITLE', 'Reminder title is required.');
  }
  if (!VALID_TYPES.has(type)) {
    throw createHttpError(
      400,
      'INVALID_REMINDER_TYPE',
      'Reminder type must be medication, appointment, or care.'
    );
  }
  const parsedDueAt = new Date(dueAtRaw);
  if (!dueAtRaw || Number.isNaN(parsedDueAt.getTime())) {
    throw createHttpError(400, 'INVALID_DUE_AT', 'A valid ISO date/time dueAt is required.');
  }

  return {
    planId,
    title: title.slice(0, 180),
    type,
    dueAt: parsedDueAt.toISOString(),
    scheduleLabel: scheduleLabel ? scheduleLabel.slice(0, 180) : null,
    sourceField: sourceField ? sourceField.slice(0, 120) : null,
  };
}

export async function listReminders({ uid, patientId = null }) {
  let query = supabaseAdmin
    .from('reminders')
    .select('*')
    .order('due_at', { ascending: true });

  query = patientId
    ? query.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : query.eq('user_id', uid);

  const { data, error } = await query;

  if (error) {
    throw createHttpError(500, 'REMINDER_LIST_FAILED', error.message);
  }

  return (data || []).map(mapReminderRow);
}

/**
 * Creates a reminder linked to a confirmed active plan belonging to the user.
 */
export async function createReminder({ uid, patientId = null, body }) {
  const input = validateCreateReminderInput(body);

  let planQuery = supabaseAdmin
    .from('plans')
    .select('*')
    .eq('id', input.planId)
    .eq('status', 'active');

  planQuery = patientId
    ? planQuery.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : planQuery.eq('user_id', uid);

  const { data: planRow, error: planError } = await planQuery.maybeSingle();

  if (planError) {
    throw createHttpError(500, 'PLAN_LOOKUP_FAILED', planError.message);
  }
  if (!planRow || planRow.approval_status === 'rejected') {
    throw createHttpError(
      400,
      'ACTIVE_PLAN_REQUIRED',
      'Reminders can only be created from an active confirmed recovery plan.'
    );
  }

  const resolvedPatientId = planRow.patient_id || patientId || null;
  let { data: row, error } = await supabaseAdmin
    .from('reminders')
    .insert({
      user_id: uid,
      ...(resolvedPatientId ? { patient_id: resolvedPatientId } : {}),
      ...(planRow.recovery_case_id ? { recovery_case_id: planRow.recovery_case_id } : {}),
      plan_id: input.planId,
      title: input.title,
      type: input.type,
      due_at: input.dueAt,
      schedule_label: input.scheduleLabel,
      status: 'pending',
      source_field: input.sourceField,
    })
    .select('*')
    .single();

  if (error && isSchemaMissingError(error)) {
    const retry = await supabaseAdmin
      .from('reminders')
      .insert({
        user_id: uid,
        plan_id: input.planId,
        title: input.title,
        type: input.type,
        due_at: input.dueAt,
        schedule_label: input.scheduleLabel,
        status: 'pending',
        source_field: input.sourceField,
      })
      .select('*')
      .single();
    row = retry.data;
    error = retry.error;
  }

  if (error || !row) {
    throw createHttpError(500, 'REMINDER_CREATE_FAILED', error?.message || 'Unable to create reminder.');
  }

  return mapReminderRow(row);
}

export async function updateReminderStatus({ uid, patientId = null, reminderId, status }) {
  if (!VALID_STATUSES.has(status)) {
    throw createHttpError(400, 'INVALID_STATUS', 'Status must be pending or completed.');
  }

  const completedAt = status === 'completed' ? new Date().toISOString() : null;

  let query = supabaseAdmin
    .from('reminders')
    .update({ status, completed_at: completedAt })
    .eq('id', reminderId);

  query = patientId
    ? query.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : query.eq('user_id', uid);

  const { data: row, error } = await query.select('*').maybeSingle();

  if (error) {
    throw createHttpError(500, 'REMINDER_UPDATE_FAILED', error.message);
  }
  if (!row) {
    throw createHttpError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  return mapReminderRow(row);
}

export async function deleteReminder({ uid, patientId = null, reminderId }) {
  let query = supabaseAdmin
    .from('reminders')
    .delete()
    .eq('id', reminderId);

  query = patientId
    ? query.or(`user_id.eq.${uid},patient_id.eq.${patientId}`)
    : query.eq('user_id', uid);

  const { data, error } = await query.select('id').maybeSingle();

  if (error) {
    throw createHttpError(500, 'REMINDER_DELETE_FAILED', error.message);
  }
  if (!data) {
    throw createHttpError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  return { deleted: true, reminderId };
}
