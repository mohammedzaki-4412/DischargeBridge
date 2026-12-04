import { supabaseAdmin } from '../config/supabase.js';
import { extractedFieldsSchema } from '../utils/extractionSchema.js';
import { isSchemaMissingError } from '../utils/validation.js';

function createHttpError(statusCode, code, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

function emptyStringsToNull(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (Array.isArray(value)) {
    return value.map(emptyStringsToNull);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = emptyStringsToNull(v);
    }
    return out;
  }
  return value;
}

/**
 * Validates and normalizes patient-reviewed fields before saving as an active plan.
 */
export function validateConfirmedFields(rawFields) {
  const sanitized = emptyStringsToNull(rawFields || {});
  const result = extractedFieldsSchema.safeParse(sanitized);
  if (!result.success) {
    throw createHttpError(
      400,
      'INVALID_CONFIRMED_FIELDS',
      'Confirmed plan fields failed validation.',
      result.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }

  const data = result.data;
  return {
    patientSummary: data.patientSummary,
    medications: data.medications.map((med, idx) => ({
      ...med,
      id: med.id || `med-${idx + 1}`,
      needsReview: false,
      uncertaintyReason: null,
    })),
    followUps: data.followUps.map((fu, idx) => ({
      ...fu,
      id: fu.id || `fu-${idx + 1}`,
      needsReview: false,
    })),
    labSummaries: (data.labSummaries || []).map((lab, idx) => ({
      ...lab,
      id: lab.id || `lab-${idx + 1}`,
      needsReview: false,
    })),
    instructions: {
      diet: data.instructions.diet,
      activity: data.instructions.activity,
      woundCare: data.instructions.woundCare,
      precautions: data.instructions.precautions.filter(
        (p) => p.sourceText || p.plainExplanation
      ),
      emergencyContacts: data.instructions.emergencyContacts.filter(
        (c) => c.label || c.value
      ),
    },
  };
}

function parseFollowUpDueAt(dateStr, timeStr) {
  if (!dateStr) return null;
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!isoDateMatch) {
    const parsed = new Date(dateStr);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
  }

  let hours = 9;
  let minutes = 0;
  if (timeStr) {
    const timeMatch = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(timeStr.trim());
    if (timeMatch) {
      hours = Number(timeMatch[1]);
      minutes = Number(timeMatch[2]);
      const meridiem = timeMatch[3]?.toUpperCase();
      if (meridiem === 'PM' && hours < 12) hours += 12;
      if (meridiem === 'AM' && hours === 12) hours = 0;
    }
  }

  const dt = new Date(
    Number(isoDateMatch[1]),
    Number(isoDateMatch[2]) - 1,
    Number(isoDateMatch[3]),
    hours,
    minutes,
    0
  );
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

/**
 * Builds initial reminder records strictly from patient-confirmed medications and follow-ups.
 */
export function buildRemindersFromConfirmedPlan({
  uid = null,
  patientId = null,
  recoveryCaseId = null,
  planId,
  confirmedFields,
  now = new Date(),
}) {
  const reminders = [];

  confirmedFields.medications.forEach((med, idx) => {
    if (!med.name) return;
    const titleParts = [med.name, med.strength, med.dose ? `— ${med.dose}` : null].filter(
      Boolean
    );
    const dueAt = new Date(now.getTime() + (idx + 1) * 60 * 60 * 1000).toISOString();
    reminders.push({
      user_id: uid,
      ...(patientId ? { patient_id: patientId } : {}),
      ...(recoveryCaseId ? { recovery_case_id: recoveryCaseId } : {}),
      plan_id: planId,
      title: titleParts.join(' '),
      type: 'medication',
      due_at: dueAt,
      schedule_label: [med.frequency, med.duration].filter(Boolean).join(' • ') || 'As directed in confirmed plan',
      status: 'pending',
      source_field: `medications[${idx}]`,
    });
  });

  confirmedFields.followUps.forEach((fu, idx) => {
    const dueAt = parseFollowUpDueAt(fu.date, fu.time);
    if (!dueAt) return;
    reminders.push({
      user_id: uid,
      ...(patientId ? { patient_id: patientId } : {}),
      ...(recoveryCaseId ? { recovery_case_id: recoveryCaseId } : {}),
      plan_id: planId,
      title: fu.specialtyOrDoctor
        ? `${fu.specialtyOrDoctor} Follow-Up`
        : 'Hospital Follow-Up Appointment',
      type: 'appointment',
      due_at: dueAt,
      schedule_label:
        [fu.date, fu.time, fu.location].filter(Boolean).join(' • ') || 'Confirmed follow-up',
      status: 'pending',
      source_field: `followUps[${idx}]`,
    });
  });

  return reminders;
}

/**
 * Confirms an unverified draft extraction, activates the recovery plan, and generates
 * initial reminders from confirmed fields.
 */
export async function confirmExtractionPlan({ uid, patientId = null, extractionId, confirmedFields: rawFields }) {
  const confirmedFields = validateConfirmedFields(rawFields);

  const { data: extRow, error: extError } = await supabaseAdmin
    .from('extractions')
    .select('*')
    .eq('id', extractionId)
    .eq('user_id', uid)
    .maybeSingle();

  if (extError) {
    throw createHttpError(500, 'EXTRACTION_FETCH_FAILED', extError.message);
  }
  if (!extRow) {
    throw createHttpError(404, 'EXTRACTION_NOT_FOUND', 'Draft extraction not found.');
  }

  if (extRow.recovery_case_id) {
    throw createHttpError(
      403,
      'CLINICIAN_APPROVAL_REQUIRED',
      'Hospital-imported discharge instructions require clinician review and approval before activation.'
    );
  }

  const confirmedAt = new Date().toISOString();

  // Archive previous active plans so the patient has one clear current recovery plan.
  await supabaseAdmin
    .from('plans')
    .update({ status: 'archived' })
    .eq('user_id', uid)
    .eq('status', 'active');

  const resolvedPatientId = extRow.patient_id || patientId || null;

  let { data: planRow, error: planError } = await supabaseAdmin
    .from('plans')
    .insert({
      user_id: uid,
      ...(resolvedPatientId ? { patient_id: resolvedPatientId } : {}),
      source_document_id: extRow.source_document_id,
      source_extraction_id: extRow.id,
      status: 'active',
      origin: 'patient_upload',
      approval_status: 'patient_attested',
      clinician_approved: false,
      patient_attested: true,
      patient_attested_at: confirmedAt,
      confirmed_fields: confirmedFields,
      confirmed_at: confirmedAt,
    })
    .select('*')
    .single();

  if (planError && isSchemaMissingError(planError)) {
    // Fallback for pre-migration Supabase schema without hospital integration columns
    const fallbackRes = await supabaseAdmin
      .from('plans')
      .insert({
        user_id: uid,
        source_document_id: extRow.source_document_id,
        source_extraction_id: extRow.id,
        status: 'active',
        confirmed_fields: confirmedFields,
        confirmed_at: confirmedAt,
      })
      .select('*')
      .single();
    planRow = fallbackRes.data;
    planError = fallbackRes.error;
  }

  if (planError || !planRow) {
    throw createHttpError(
      500,
      'PLAN_SAVE_FAILED',
      planError?.message || 'Unable to save confirmed recovery plan.'
    );
  }

  await supabaseAdmin
    .from('extractions')
    .update({ status: 'confirmed' })
    .eq('id', extractionId)
    .eq('user_id', uid);

  await supabaseAdmin
    .from('documents')
    .update({ status: 'confirmed' })
    .eq('id', extRow.source_document_id)
    .eq('user_id', uid);

  let remindersToInsert = buildRemindersFromConfirmedPlan({
    uid,
    patientId: resolvedPatientId,
    planId: planRow.id,
    confirmedFields,
  });

  let createdRemindersCount = 0;
  if (remindersToInsert.length > 0) {
    let { data: remRows, error: remError } = await supabaseAdmin
      .from('reminders')
      .insert(remindersToInsert)
      .select('id');

    if (remError && isSchemaMissingError(remError)) {
      const legacyReminders = remindersToInsert.map(({ patient_id: _p, recovery_case_id: _rc, ...rest }) => rest);
      const retry = await supabaseAdmin.from('reminders').insert(legacyReminders).select('id');
      remRows = retry.data;
      remError = retry.error;
    }

    if (!remError && remRows) {
      createdRemindersCount = remRows.length;
    }
  }

  return {
    planId: planRow.id,
    sourceDocumentId: planRow.source_document_id,
    sourceExtractionId: planRow.source_extraction_id,
    status: planRow.status,
    origin: planRow.origin || 'patient_upload',
    approvalStatus: planRow.approval_status || 'patient_attested',
    clinicianApproved: Boolean(planRow.clinician_approved),
    patientAttested: Boolean(planRow.patient_attested ?? true),
    confirmedFields: planRow.confirmed_fields,
    confirmedAt: planRow.confirmed_at,
    createdRemindersCount,
  };
}

/**
 * Fetches the patient's active confirmed plan along with source document metadata.
 */
export async function getActivePlan({ uid, patientId = null }) {
  let query = supabaseAdmin
    .from('plans')
    .select('*')
    .eq('status', 'active')
    .order('confirmed_at', { ascending: false })
    .limit(5);

  if (patientId) {
    query = query.or(`user_id.eq.${uid},patient_id.eq.${patientId}`);
  } else {
    query = query.eq('user_id', uid);
  }

  const { data: planRows, error: planError } = await query;

  if (planError) {
    throw createHttpError(500, 'PLAN_FETCH_FAILED', planError.message);
  }

  const planRow = (planRows || []).find((row) => row.approval_status !== 'rejected') || null;

  if (!planRow) {
    return null;
  }

  const { data: docRow } = await supabaseAdmin
    .from('documents')
    .select('*')
    .eq('id', planRow.source_document_id)
    .maybeSingle();

  return {
    planId: planRow.id,
    recoveryCaseId: planRow.recovery_case_id || null,
    sourceDocumentId: planRow.source_document_id,
    sourceExtractionId: planRow.source_extraction_id,
    status: planRow.status,
    origin: planRow.origin || 'patient_upload',
    approvalStatus: planRow.approval_status || 'patient_attested',
    clinicianApproved: Boolean(planRow.clinician_approved),
    clinicianApprovedAt: planRow.clinician_approved_at || null,
    clinicianNotes: planRow.clinician_notes || null,
    patientAttested: Boolean(planRow.patient_attested ?? (planRow.origin !== 'hospital_integration')),
    patientAttestedAt: planRow.patient_attested_at || null,
    confirmedFields: planRow.confirmed_fields,
    confirmedAt: planRow.confirmed_at,
    sourceDocument: docRow
      ? {
          documentId: docRow.id,
          fileName: docRow.file_name,
          mimeType: docRow.mime_type,
          uploadedAt: docRow.uploaded_at,
          sourceType: docRow.source_type || 'patient_upload',
        }
      : null,
  };
}
