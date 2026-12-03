import { supabaseAdmin } from '../config/supabase.js';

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

export async function listReminders({ uid }) {
  const { data, error } = await supabaseAdmin
    .from('reminders')
    .select('*')
    .eq('user_id', uid)
    .order('due_at', { ascending: true });

  if (error) {
    throw createHttpError(500, 'REMINDER_LIST_FAILED', error.message);
  }

  return (data || []).map(mapReminderRow);
}

/**
 * Creates a reminder linked to a confirmed active plan belonging to the user.
 */
export async function createReminder({ uid, body }) {
  const input = validateCreateReminderInput(body);

  const { data: planRow, error: planError } = await supabaseAdmin
    .from('plans')
    .select('id, status')
    .eq('id', input.planId)
    .eq('user_id', uid)
    .eq('status', 'active')
    .maybeSingle();

  if (planError) {
    throw createHttpError(500, 'PLAN_LOOKUP_FAILED', planError.message);
  }
  if (!planRow) {
    throw createHttpError(
      400,
      'ACTIVE_PLAN_REQUIRED',
      'Reminders can only be created from an active confirmed recovery plan.'
    );
  }

  const { data: row, error } = await supabaseAdmin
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

  if (error || !row) {
    throw createHttpError(500, 'REMINDER_CREATE_FAILED', error?.message || 'Unable to create reminder.');
  }

  return mapReminderRow(row);
}

export async function updateReminderStatus({ uid, reminderId, status }) {
  if (!VALID_STATUSES.has(status)) {
    throw createHttpError(400, 'INVALID_STATUS', 'Status must be pending or completed.');
  }

  const completedAt = status === 'completed' ? new Date().toISOString() : null;

  const { data: row, error } = await supabaseAdmin
    .from('reminders')
    .update({ status, completed_at: completedAt })
    .eq('id', reminderId)
    .eq('user_id', uid)
    .select('*')
    .maybeSingle();

  if (error) {
    throw createHttpError(500, 'REMINDER_UPDATE_FAILED', error.message);
  }
  if (!row) {
    throw createHttpError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  return mapReminderRow(row);
}

export async function deleteReminder({ uid, reminderId }) {
  const { data, error } = await supabaseAdmin
    .from('reminders')
    .delete()
    .eq('id', reminderId)
    .eq('user_id', uid)
    .select('id')
    .maybeSingle();

  if (error) {
    throw createHttpError(500, 'REMINDER_DELETE_FAILED', error.message);
  }
  if (!data) {
    throw createHttpError(404, 'REMINDER_NOT_FOUND', 'Reminder not found.');
  }

  return { deleted: true, reminderId };
}
