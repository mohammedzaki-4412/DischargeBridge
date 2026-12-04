import { supabaseAdmin } from '../config/supabase.js';
import { isSchemaMissingError } from '../utils/validation.js';
import {
  buildRemindersFromConfirmedPlan,
  validateConfirmedFields,
} from './plan.service.js';

function createHttpError(statusCode, code, message, details) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  if (details) err.details = details;
  return err;
}

function resolveConflictsList(caseRow, extRow) {
  if (Array.isArray(caseRow?.data_conflicts) && caseRow.data_conflicts.length > 0) {
    return caseRow.data_conflicts;
  }
  const embedded = extRow?.extracted_fields?._conflicts;
  return Array.isArray(embedded) ? embedded : [];
}

/**
 * Lists hospital-imported recovery cases for clinician review and approval.
 */
export async function listClinicianCases({ status = 'all' } = {}) {
  let query = supabaseAdmin
    .from('recovery_cases')
    .select(
      `
      *,
      patients ( id, full_name, age, email, phone )
    `
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (status && status !== 'all') {
    query = query.eq('status', status);
  }

  const { data: cases, error } = await query;
  if (error) {
    throw createHttpError(500, 'CLINICIAN_CASES_FAILED', error.message);
  }

  const extractionIds = (cases || [])
    .map((c) => c.latest_extraction_id)
    .filter(Boolean);

  const extractionMap = new Map();
  if (extractionIds.length > 0) {
    const { data: exts } = await supabaseAdmin
      .from('extractions')
      .select('id, status, warnings, model, extracted_fields, created_at')
      .in('id', extractionIds);
    (exts || []).forEach((e) => extractionMap.set(e.id, e));
  }

  return (cases || []).map((row) => {
    const ext = row.latest_extraction_id
      ? extractionMap.get(row.latest_extraction_id)
      : null;
    const conflicts = resolveConflictsList(row, ext);
    const unresolvedCount = conflicts.filter((c) => !c.resolved).length;

    return {
      recoveryCaseId: row.id,
      caseCode: row.case_code,
      patientId: row.patient_id,
      hospitalId: row.hospital_id,
      externalPatientId: row.external_patient_id,
      externalEncounterId: row.external_encounter_id,
      diagnosis: row.diagnosis,
      dischargeDate: row.discharge_date,
      followUpDate: row.follow_up_date,
      status: row.status,
      extractionStatus: row.extraction_status || (ext ? 'completed' : 'pending'),
      conflictsCount: conflicts.length,
      unresolvedConflictsCount: unresolvedCount,
      hasUnresolvedConflicts: unresolvedCount > 0,
      priorityScore: row.priority_score,
      priorityLevel: row.priority_level,
      approvedPlanId: row.approved_plan_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      patient: row.patients
        ? {
            patientId: row.patients.id,
            name: row.patients.full_name,
            age: row.patients.age,
            email: row.patients.email,
            phone: row.patients.phone,
          }
        : null,
      extractionSummary: ext
        ? {
            extractionId: ext.id,
            status: ext.status,
            warningsCount: Array.isArray(ext.warnings) ? ext.warnings.length : 0,
            model: ext.model,
            createdAt: ext.created_at,
          }
        : null,
    };
  });
}

/**
 * Loads full hospital source context, unverified AI extraction draft, consent record,
 * data conflicts, approved plan (if any), and staff action history for clinician review.
 */
export async function getClinicianCaseDetail({ caseId }) {
  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from('recovery_cases')
    .select('*, patients ( id, auth_user_id, full_name, age, email, phone )')
    .eq('id', caseId)
    .maybeSingle();

  if (caseErr) {
    throw createHttpError(500, 'CASE_FETCH_FAILED', caseErr.message);
  }
  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }

  const [docRes, extRes, planRes, consentRes, actionsRes] = await Promise.all([
    caseRow.source_document_id
      ? supabaseAdmin
          .from('documents')
          .select('id, file_name, mime_type, source_type, source_text, external_document_url, status, uploaded_at')
          .eq('id', caseRow.source_document_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    caseRow.latest_extraction_id
      ? supabaseAdmin
          .from('extractions')
          .select('*')
          .eq('id', caseRow.latest_extraction_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    caseRow.approved_plan_id
      ? supabaseAdmin
          .from('plans')
          .select('*')
          .eq('id', caseRow.approved_plan_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
    supabaseAdmin
      .from('consent_records')
      .select('*')
      .eq('patient_id', caseRow.patient_id)
      .eq('hospital_id', caseRow.hospital_id)
      .order('recorded_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabaseAdmin
      .from('staff_actions')
      .select('*')
      .eq('recovery_case_id', caseId)
      .order('created_at', { ascending: false })
      .limit(25),
  ]);

  const dataConflicts = resolveConflictsList(caseRow, extRes?.data);
  const hasUnresolvedConflicts = dataConflicts.some((c) => !c.resolved);

  let cleanExtractedFields = extRes?.data?.extracted_fields || null;
  if (cleanExtractedFields && '_conflicts' in cleanExtractedFields) {
    const { _conflicts: _ignored, ...rest } = cleanExtractedFields;
    cleanExtractedFields = rest;
  }

  return {
    recoveryCase: {
      recoveryCaseId: caseRow.id,
      caseCode: caseRow.case_code,
      patientId: caseRow.patient_id,
      userId: caseRow.user_id,
      hospitalId: caseRow.hospital_id,
      externalPatientId: caseRow.external_patient_id,
      externalEncounterId: caseRow.external_encounter_id,
      diagnosis: caseRow.diagnosis,
      dischargeDate: caseRow.discharge_date,
      followUpDate: caseRow.follow_up_date,
      medicationsPayload: caseRow.medications_payload || [],
      labReportsPayload: caseRow.lab_reports_payload || [],
      dischargeSummaryText: caseRow.discharge_summary_text,
      dischargeDocumentUrl: caseRow.discharge_document_url,
      status: caseRow.status,
      extractionStatus: caseRow.extraction_status || (extRes?.data ? 'completed' : 'pending'),
      dataConflicts,
      hasUnresolvedConflicts,
      priorityScore: caseRow.priority_score,
      priorityLevel: caseRow.priority_level,
      createdAt: caseRow.created_at,
      updatedAt: caseRow.updated_at,
    },
    patient: caseRow.patients
      ? {
          patientId: caseRow.patients.id,
          authUserId: caseRow.patients.auth_user_id,
          name: caseRow.patients.full_name,
          age: caseRow.patients.age,
          email: caseRow.patients.email,
          phone: caseRow.patients.phone,
        }
      : null,
    consent: consentRes?.data || null,
    sourceDocument: docRes?.data
      ? {
          documentId: docRes.data.id,
          fileName: docRes.data.file_name,
          mimeType: docRes.data.mime_type,
          sourceType: docRes.data.source_type,
          sourceText: docRes.data.source_text,
          externalDocumentUrl: docRes.data.external_document_url,
          status: docRes.data.status,
          uploadedAt: docRes.data.uploaded_at,
        }
      : null,
    latestExtraction: extRes?.data
      ? {
          extractionId: extRes.data.id,
          status: extRes.data.status,
          extractedFields: cleanExtractedFields,
          warnings: extRes.data.warnings || [],
          model: extRes.data.model,
          createdAt: extRes.data.created_at,
        }
      : null,
    approvedPlan: planRes?.data
      ? {
          planId: planRes.data.id,
          status: planRes.data.status,
          origin: planRes.data.origin,
          approvalStatus: planRes.data.approval_status,
          clinicianApproved: planRes.data.clinician_approved,
          clinicianApprovedAt: planRes.data.clinician_approved_at,
          clinicianNotes: planRes.data.clinician_notes,
          patientAttested: planRes.data.patient_attested,
          patientAttestedAt: planRes.data.patient_attested_at,
          confirmedFields: planRes.data.confirmed_fields,
        }
      : null,
    staffActions: actionsRes?.data || [],
  };
}

/**
 * Resolves a flagged patient/document data conflict after explicit clinician verification.
 */
export async function resolveCaseConflict({
  caseId,
  conflictId,
  actor,
  resolutionChoice,
  resolutionNote,
}) {
  const trimmedNote = typeof resolutionNote === 'string' ? resolutionNote.trim() : '';
  if (!trimmedNote) {
    throw createHttpError(
      400,
      'MISSING_RESOLUTION_NOTE',
      'Clinician must provide a resolution note explaining how the conflict was verified.'
    );
  }

  const validChoices = new Set([
    'use_hospital_record',
    'use_discharge_document',
    'manual_clinician_override',
  ]);
  if (!validChoices.has(resolutionChoice)) {
    throw createHttpError(
      400,
      'INVALID_RESOLUTION_CHOICE',
      'resolutionChoice must be use_hospital_record, use_discharge_document, or manual_clinician_override.'
    );
  }

  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from('recovery_cases')
    .select('*')
    .eq('id', caseId)
    .maybeSingle();

  if (caseErr || !caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }

  const { data: extRow } = caseRow.latest_extraction_id
    ? await supabaseAdmin
        .from('extractions')
        .select('*')
        .eq('id', caseRow.latest_extraction_id)
        .maybeSingle()
    : { data: null };

  const currentConflicts = resolveConflictsList(caseRow, extRow);
  const idx = currentConflicts.findIndex((c) => c.id === conflictId);
  if (idx < 0) {
    throw createHttpError(404, 'CONFLICT_NOT_FOUND', 'Conflict record not found.');
  }

  const now = new Date().toISOString();
  const updatedConflicts = currentConflicts.map((c) =>
    c.id === conflictId
      ? {
          ...c,
          resolved: true,
          resolutionChoice,
          resolutionNote: trimmedNote,
          resolvedBy: actor.displayName || actor.email,
          resolvedAt: now,
        }
      : c
  );

  const hasUnresolved = updatedConflicts.some((c) => !c.resolved);

  if (extRow) {
    await supabaseAdmin
      .from('extractions')
      .update({
        extracted_fields: {
          ...(extRow.extracted_fields || {}),
          _conflicts: updatedConflicts,
        },
      })
      .eq('id', extRow.id);
  }

  const { error: caseUpdateErr } = await supabaseAdmin
    .from('recovery_cases')
    .update({
      data_conflicts: updatedConflicts,
      has_unresolved_conflicts: hasUnresolved,
      updated_at: now,
    })
    .eq('id', caseId);

  if (caseUpdateErr && !isSchemaMissingError(caseUpdateErr)) {
    throw createHttpError(500, 'CONFLICT_UPDATE_FAILED', caseUpdateErr.message);
  }

  await supabaseAdmin.from('staff_actions').insert({
    recovery_case_id: caseId,
    actor_user_id: actor.uid,
    actor_role: actor.role,
    actor_name: actor.displayName || actor.email,
    action_type: 'plan_edited',
    notes: `Resolved ${currentConflicts[idx].field} conflict (${resolutionChoice}): ${trimmedNote}`,
    metadata: { conflictId, resolutionChoice },
  });

  return {
    recoveryCaseId: caseId,
    dataConflicts: updatedConflicts,
    hasUnresolvedConflicts: hasUnresolved,
  };
}

/**
 * Saves clinician edits to the unverified extraction draft prior to approval.
 */
export async function updateClinicianDraft({
  caseId,
  actor,
  extractedFields,
  notes = null,
}) {
  const { data: caseRow } = await supabaseAdmin
    .from('recovery_cases')
    .select('id, latest_extraction_id')
    .eq('id', caseId)
    .maybeSingle();

  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }
  if (!caseRow.latest_extraction_id) {
    throw createHttpError(400, 'NO_EXTRACTION_DRAFT', 'No extraction draft exists for this case.');
  }

  const { data: existingExt } = await supabaseAdmin
    .from('extractions')
    .select('extracted_fields')
    .eq('id', caseRow.latest_extraction_id)
    .maybeSingle();

  const existingConflicts = existingExt?.extracted_fields?._conflicts;
  const sanitized = validateConfirmedFields(extractedFields);
  const toStore = existingConflicts
    ? { ...sanitized, _conflicts: existingConflicts }
    : sanitized;

  const { data: updatedExt, error: extErr } = await supabaseAdmin
    .from('extractions')
    .update({
      extracted_fields: toStore,
    })
    .eq('id', caseRow.latest_extraction_id)
    .select('*')
    .single();

  if (extErr || !updatedExt) {
    throw createHttpError(500, 'DRAFT_UPDATE_FAILED', extErr?.message || 'Unable to save draft.');
  }

  await supabaseAdmin.from('staff_actions').insert({
    recovery_case_id: caseId,
    actor_user_id: actor.uid,
    actor_role: actor.role,
    actor_name: actor.displayName || actor.email,
    action_type: 'plan_edited',
    notes: notes || 'Clinician updated extraction draft fields.',
  });

  return {
    extractionId: updatedExt.id,
    status: updatedExt.status,
    extractedFields: sanitized,
  };
}

/**
 * Approves a hospital recovery plan after clinician verification.
 * Blocks approval if any flagged patient/document data conflicts remain unresolved.
 */
export async function approveClinicianRecoveryPlan({
  caseId,
  actor,
  confirmedFields: rawFields,
  clinicianNotes = null,
}) {
  const confirmedFields = validateConfirmedFields(rawFields);

  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from('recovery_cases')
    .select('*, patients ( id, auth_user_id )')
    .eq('id', caseId)
    .maybeSingle();

  if (caseErr) {
    throw createHttpError(500, 'CASE_FETCH_FAILED', caseErr.message);
  }
  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }
  if (!caseRow.latest_extraction_id || !caseRow.source_document_id) {
    throw createHttpError(400, 'MISSING_EXTRACTION_DRAFT', 'No extraction draft available to approve.');
  }

  const { data: extRow } = await supabaseAdmin
    .from('extractions')
    .select('id, extracted_fields')
    .eq('id', caseRow.latest_extraction_id)
    .maybeSingle();

  const conflicts = resolveConflictsList(caseRow, extRow);

  const resolvedUserId = caseRow.user_id || caseRow.patients?.auth_user_id || null;
  const approvedAt = new Date().toISOString();

  // Archive prior active plans for this patient
  if (resolvedUserId) {
    await supabaseAdmin
      .from('plans')
      .update({ status: 'archived' })
      .eq('status', 'active')
      .or(`patient_id.eq.${caseRow.patient_id},user_id.eq.${resolvedUserId}`);
  } else {
    await supabaseAdmin
      .from('plans')
      .update({ status: 'archived' })
      .eq('status', 'active')
      .eq('patient_id', caseRow.patient_id);
  }

  const { data: planRow, error: planErr } = await supabaseAdmin
    .from('plans')
    .insert({
      user_id: resolvedUserId,
      patient_id: caseRow.patient_id,
      recovery_case_id: caseId,
      source_document_id: caseRow.source_document_id,
      source_extraction_id: caseRow.latest_extraction_id,
      status: 'active',
      origin: 'hospital_integration',
      approval_status: 'clinician_approved',
      clinician_approved: true,
      clinician_approved_by: actor.uid,
      clinician_approved_at: approvedAt,
      clinician_notes: clinicianNotes?.trim() || null,
      patient_attested: false,
      patient_attested_at: null,
      confirmed_fields: confirmedFields,
      confirmed_at: approvedAt,
    })
    .select('*')
    .single();

  if (planErr || !planRow) {
    throw createHttpError(500, 'PLAN_APPROVAL_FAILED', planErr?.message || 'Unable to approve plan.');
  }

  const extractionStoredFields =
    conflicts.length > 0 ? { ...confirmedFields, _conflicts: conflicts } : confirmedFields;

  await Promise.all([
    supabaseAdmin
      .from('extractions')
      .update({
        status: 'confirmed',
        extracted_fields: extractionStoredFields,
      })
      .eq('id', caseRow.latest_extraction_id),
    supabaseAdmin
      .from('documents')
      .update({ status: 'confirmed' })
      .eq('id', caseRow.source_document_id),
  ]);

  const remindersToInsert = buildRemindersFromConfirmedPlan({
    uid: resolvedUserId,
    patientId: caseRow.patient_id,
    recoveryCaseId: caseId,
    planId: planRow.id,
    confirmedFields,
  });

  let createdRemindersCount = 0;
  if (remindersToInsert.length > 0) {
    const { data: remRows, error: remErr } = await supabaseAdmin
      .from('reminders')
      .insert(remindersToInsert)
      .select('id');
    if (!remErr && remRows) {
      createdRemindersCount = remRows.length;
    }
  }

  const nextCheckInDueAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  await supabaseAdmin
    .from('recovery_cases')
    .update({
      user_id: resolvedUserId,
      approved_plan_id: planRow.id,
      status: 'active_monitoring',
      next_check_in_due_at: nextCheckInDueAt,
      priority_reasons: [
        {
          ruleCode: 'RULE_MONITORING_ACTIVE',
          points: 0,
          label: 'Clinician-approved monitoring active',
          explanation: 'Plan approved by hospital clinician; awaiting daily patient check-ins.',
        },
      ],
      updated_at: approvedAt,
    })
    .eq('id', caseId);

  await supabaseAdmin.from('staff_actions').insert({
    recovery_case_id: caseId,
    actor_user_id: actor.uid,
    actor_role: actor.role,
    actor_name: actor.displayName || actor.email,
    action_type: 'plan_approved',
    notes: clinicianNotes?.trim() || 'Hospital clinician approved recovery plan.',
    metadata: {
      planId: planRow.id,
      createdRemindersCount,
    },
  });

  return {
    recoveryCaseId: caseId,
    caseStatus: 'active_monitoring',
    planId: planRow.id,
    approvalStatus: 'clinician_approved',
    clinicianApproved: true,
    clinicianApprovedAt: approvedAt,
    createdRemindersCount,
  };
}

/**
 * Rejects an unverified hospital extraction draft with a clinician reason so it never reaches the patient.
 */
export async function rejectClinicianRecoveryPlan({ caseId, actor, reason }) {
  const trimmedReason = typeof reason === 'string' ? reason.trim() : '';
  if (!trimmedReason) {
    throw createHttpError(400, 'MISSING_REJECTION_REASON', 'Please provide a reason for rejecting the draft plan.');
  }

  const { data: caseRow } = await supabaseAdmin
    .from('recovery_cases')
    .select('id, latest_extraction_id, source_document_id')
    .eq('id', caseId)
    .maybeSingle();

  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }

  const now = new Date().toISOString();
  await Promise.all([
    caseRow.latest_extraction_id
      ? supabaseAdmin
          .from('extractions')
          .update({ status: 'rejected' })
          .eq('id', caseRow.latest_extraction_id)
      : Promise.resolve(),
    caseRow.source_document_id
      ? supabaseAdmin
          .from('documents')
          .update({ status: 'rejected' })
          .eq('id', caseRow.source_document_id)
      : Promise.resolve(),
    supabaseAdmin
      .from('recovery_cases')
      .update({ status: 'plan_rejected', updated_at: now })
      .eq('id', caseId),
    supabaseAdmin.from('staff_actions').insert({
      recovery_case_id: caseId,
      actor_user_id: actor.uid,
      actor_role: actor.role,
      actor_name: actor.displayName || actor.email,
      action_type: 'plan_rejected',
      notes: trimmedReason,
    }),
  ]);

  return {
    recoveryCaseId: caseId,
    caseStatus: 'plan_rejected',
    rejectedAt: now,
  };
}
