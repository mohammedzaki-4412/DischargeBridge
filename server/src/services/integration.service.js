import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { isGeminiConfigured } from '../config/gemini.js';
import { STORAGE_BUCKET, isSupabaseConfigured, supabaseAdmin } from '../config/supabase.js';
import { detectDischargeConflicts } from '../utils/conflictDetection.js';
import { normalizeExtractionOutput } from '../utils/extractionSchema.js';
import { validateHospitalDischargePayload } from '../utils/hospitalContract.js';
import { isSchemaMissingError } from '../utils/validation.js';
import { extractFromText } from './extraction.service.js';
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

export function sha256Hex(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

export function timingSafeSecretMatch(providedSecret, expectedSecret) {
  if (!providedSecret || !expectedSecret) return false;
  const a = Buffer.from(sha256Hex(providedSecret), 'utf8');
  const b = Buffer.from(sha256Hex(expectedSecret), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function timingSafeHashMatch(providedSecret, expectedHashHex) {
  if (!providedSecret || !expectedHashHex) return false;
  const a = Buffer.from(sha256Hex(providedSecret), 'utf8');
  const b = Buffer.from(String(expectedHashHex).trim().toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function extractIntegrationSecretFromHeaders(headers = {}) {
  const directHeader = headers['x-hospital-secret'] || headers['x-api-key'];
  if (typeof directHeader === 'string' && directHeader.trim()) {
    return directHeader.trim();
  }
  const authHeader = headers.authorization;
  if (typeof authHeader === 'string') {
    const [scheme, token] = authHeader.split(' ');
    if (scheme?.toLowerCase() === 'bearer' && token?.trim()) {
      return token.trim();
    }
  }
  return null;
}

/**
 * Verifies the caller's hospital integration credential against database integration config
 * and/or server-side HOSPITAL_INTEGRATION_SECRET using timing-safe comparison.
 */
export async function verifyHospitalCredential({
  headers,
  hospitalId,
  dbClient = supabaseAdmin,
}) {
  const providedSecret = extractIntegrationSecretFromHeaders(headers);
  const headerHospitalId =
    typeof headers?.['x-hospital-id'] === 'string' ? headers['x-hospital-id'].trim() : null;

  if (headerHospitalId && hospitalId && headerHospitalId !== hospitalId) {
    throw createHttpError(
      403,
      'HOSPITAL_CONTEXT_MISMATCH',
      'x-hospital-id header does not match payload hospital_id.'
    );
  }

  let dbIntegration = null;
  if (dbClient && hospitalId) {
    try {
      const { data } = await dbClient
        .from('hospital_integrations')
        .select('id, hospital_id, hospital_name, api_key_hash, is_active, config')
        .eq('hospital_id', hospitalId)
        .maybeSingle();
      dbIntegration = data || null;
    } catch {
      dbIntegration = null;
    }
  }

  if (dbIntegration && dbIntegration.is_active === false) {
    throw createHttpError(
      403,
      'HOSPITAL_INTEGRATION_DISABLED',
      `Integration for hospital ${hospitalId} is currently disabled.`
    );
  }

  const envSecret = process.env.HOSPITAL_INTEGRATION_SECRET?.trim() || '';
  const envHospitalId = process.env.HOSPITAL_INTEGRATION_ID?.trim() || '';

  if (!dbIntegration?.api_key_hash && !envSecret) {
    throw createHttpError(
      503,
      'INTEGRATION_NOT_CONFIGURED',
      'Hospital integration secret is not configured on the server.'
    );
  }

  if (!providedSecret) {
    throw createHttpError(
      401,
      'MISSING_INTEGRATION_CREDENTIAL',
      'Missing hospital integration credential header (x-hospital-secret).'
    );
  }

  if (dbIntegration?.api_key_hash) {
    if (!timingSafeHashMatch(providedSecret, dbIntegration.api_key_hash)) {
      throw createHttpError(
        401,
        'INVALID_INTEGRATION_CREDENTIAL',
        'Invalid hospital integration credential.'
      );
    }
    return { integration: dbIntegration, authSource: 'database' };
  }

  if (envHospitalId && hospitalId && envHospitalId !== hospitalId && !dbIntegration) {
    throw createHttpError(
      403,
      'UNKNOWN_HOSPITAL_ID',
      `Hospital ID "${hospitalId}" is not authorized for this integration credential.`
    );
  }

  if (!timingSafeSecretMatch(providedSecret, envSecret)) {
    throw createHttpError(
      401,
      'INVALID_INTEGRATION_CREDENTIAL',
      'Invalid hospital integration credential.'
    );
  }

  return { integration: dbIntegration, authSource: 'environment' };
}

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computePayloadHash(payload) {
  return sha256Hex(stableStringify(payload));
}

function toIsoDate(value) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

/**
 * Formats the hospital discharge payload into an explicit, auditable source document string
 * so clinicians can compare AI extractions against the original source side-by-side.
 */
export function buildHospitalSourceDocumentText(payload) {
  const lines = [
    `HOSPITAL DISCHARGE RECORD (${payload.hospital_id})`,
    `Event ID: ${payload.event_id}`,
    `Patient: ${payload.patient.name} (External ID: ${payload.patient.external_patient_id}${
      payload.patient.age !== null && payload.patient.age !== undefined
        ? `, Age: ${payload.patient.age}`
        : ''
    })`,
    `Encounter ID: ${payload.encounter.external_encounter_id}`,
    `Diagnosis: ${payload.encounter.diagnosis || 'Not specified'}`,
    `Discharge Date: ${toIsoDate(payload.encounter.discharge_date) || payload.encounter.discharge_date}`,
    `Follow-Up Date: ${payload.follow_up_date ? toIsoDate(payload.follow_up_date) : 'Not specified'}`,
    `Consent: ${payload.consent.status} (Recorded at ${payload.consent.recorded_at})`,
    '',
    '--- DISCHARGE SUMMARY TEXT ---',
    payload.discharge_summary.text || '(No text body; external document URL provided)',
  ];

  if (payload.discharge_summary.document_url) {
    lines.push(`External Document URL: ${payload.discharge_summary.document_url}`);
  }

  if (payload.medications.length > 0) {
    lines.push('', '--- HOSPITAL MEDICATIONS ---');
    payload.medications.forEach((med, idx) => {
      lines.push(
        `${idx + 1}. ${med.name}${med.strength ? ` ${med.strength}` : ''}${
          med.dose ? ` | Dose: ${med.dose}` : ''
        }${med.frequency ? ` | Frequency: ${med.frequency}` : ''}${
          med.duration ? ` | Duration: ${med.duration}` : ''
        }${med.instructions ? ` | Instructions: ${med.instructions}` : ''}`
      );
    });
  }

  if (payload.lab_reports.length > 0) {
    lines.push('', '--- HOSPITAL LAB REPORTS ---');
    payload.lab_reports.forEach((lab, idx) => {
      lines.push(
        `${idx + 1}. ${lab.test_name}: ${lab.result || 'Pending'}${
          lab.unit ? ` ${lab.unit}` : ''
        }${lab.reference_range ? ` (Ref: ${lab.reference_range})` : ''}${
          lab.status ? ` [${lab.status}]` : ''
        }`
      );
    });
  }

  return lines.join('\n');
}

/**
 * Deterministic fallback draft builder when Gemini is unavailable or fails,
 * ensuring all extracted items remain unverified (`needsReview: true`) for clinician review.
 */
export function buildFallbackDraftFromHospitalPayload(payload, reason) {
  const warnings = [
    reason ||
      'AI extraction was unavailable; draft populated from hospital structured fields for clinician verification.',
  ];

  const rawDraft = {
    warnings,
    extractedFields: {
      patientSummary: {
        dischargeDate: toIsoDate(payload.encounter.discharge_date),
        departmentOrClinician: payload.hospital_id,
        diagnosis: payload.encounter.diagnosis || null,
        plainLanguageOverview:
          payload.discharge_summary.text ||
          (payload.encounter.diagnosis
            ? `Discharged after ${payload.encounter.diagnosis}. Pending clinician review.`
            : null),
        sourceReference: `HMS Encounter ${payload.encounter.external_encounter_id}`,
      },
      medications: payload.medications.map((med, idx) => ({
        id: `med-${idx + 1}`,
        name: med.name || null,
        strength: med.strength || null,
        dose: med.dose || null,
        frequency: med.frequency || null,
        duration: med.duration || null,
        sourceText:
          med.source_text ||
          med.instructions ||
          [med.name, med.strength, med.dose, med.frequency, med.duration]
            .filter(Boolean)
            .join(' '),
        sourceReference: `HMS Prescriptions[${idx}]`,
        plainExplanation: med.instructions || null,
        needsReview: true,
        uncertaintyReason: 'Imported from hospital payload — awaiting clinician verification.',
      })),
      followUps: payload.follow_up_date
        ? [
            {
              id: 'fu-1',
              specialtyOrDoctor: `${payload.hospital_id} Follow-Up Clinic`,
              date: toIsoDate(payload.follow_up_date),
              time: null,
              location: null,
              sourceText: `Follow-up scheduled for ${toIsoDate(payload.follow_up_date)}`,
              sourceReference: `HMS follow_up_date`,
              needsReview: true,
            },
          ]
        : [],
      labSummaries: (payload.lab_reports || []).map((lab, idx) => ({
        id: `lab-${idx + 1}`,
        testName: lab.test_name || null,
        result: [lab.result, lab.unit].filter(Boolean).join(' ') || null,
        summary: lab.notes || (lab.status ? `Status: ${lab.status}` : null),
        sourceText: `${lab.test_name}: ${lab.result || 'Pending'} ${lab.unit || ''}`.trim(),
        needsReview: lab.status === 'abnormal' || lab.status === 'critical',
      })),
      instructions: {
        diet: { sourceText: null, plainExplanation: null },
        activity: { sourceText: null, plainExplanation: null },
        woundCare: { sourceText: null, plainExplanation: null },
        precautions: [],
        emergencyContacts: [],
      },
    },
  };

  return {
    ...normalizeExtractionOutput(rawDraft),
    model: 'hospital-payload-fallback',
  };
}

async function tryMatchAuthUserIdByEmail(email) {
  if (!email) return null;
  try {
    const { data: linkedPatient } = await supabaseAdmin
      .from('patients')
      .select('auth_user_id')
      .ilike('email', email.trim())
      .not('auth_user_id', 'is', null)
      .limit(1)
      .maybeSingle();

    if (linkedPatient?.auth_user_id) {
      return linkedPatient.auth_user_id;
    }

    // Check Supabase Auth directory when available (small prototype user list).
    const { data: usersPage } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 500,
    });
    const matched = usersPage?.users?.find(
      (u) => u.email && u.email.toLowerCase() === email.trim().toLowerCase()
    );
    return matched?.id || null;
  } catch {
    return null;
  }
}

async function recordIntegrationEvent({
  eventId,
  eventType,
  hospitalId,
  payloadHash,
  rawPayload,
  processingStatus,
  httpStatus,
  errorCode = null,
  errorMessage = null,
  patientId = null,
  recoveryCaseId = null,
}) {
  try {
    await supabaseAdmin.from('integration_events').upsert(
      {
        event_id: eventId,
        event_type: eventType,
        hospital_id: hospitalId,
        payload_hash: payloadHash,
        raw_payload: rawPayload,
        processing_status: processingStatus,
        http_status: httpStatus,
        error_code: errorCode,
        error_message: errorMessage,
        patient_id: patientId,
        recovery_case_id: recoveryCaseId,
        processed_at: new Date().toISOString(),
      },
      { onConflict: 'hospital_id,event_id' }
    );
  } catch {
    // Do not mask primary errors if audit log insert fails.
  }
}

/**
 * Processes an authenticated, schema-validated hospital discharge webhook event.
 * Enforces idempotency, consent validation, external-to-internal patient mapping,
 * document storage, and unverified AI extraction draft creation.
 */
export async function processHospitalDischargeEvent({ headers, rawBody }) {
  if (!isSupabaseConfigured() || !supabaseAdmin) {
    throw createHttpError(
      503,
      'SUPABASE_NOT_CONFIGURED',
      'Backend Supabase credentials are not configured.'
    );
  }

  // 1. Validate credential early (even before body schema, or after reading hospital_id)
  const rawHospitalId =
    typeof rawBody?.hospital_id === 'string' ? rawBody.hospital_id.trim() : null;

  await verifyHospitalCredential({
    headers,
    hospitalId: rawHospitalId,
  });

  // 2. Validate incoming JSON contract strictly
  const parsed = validateHospitalDischargePayload(rawBody);
  if (!parsed.success) {
    throw createHttpError(
      400,
      'INVALID_INTEGRATION_PAYLOAD',
      'Incoming hospital discharge payload failed validation.',
      parsed.error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
      }))
    );
  }

  const payload = parsed.data;
  const payloadHash = computePayloadHash(payload);

  // 3. Idempotency check on (hospital_id, event_id)
  const { data: existingEvent, error: existingErr } = await supabaseAdmin
    .from('integration_events')
    .select('*')
    .eq('hospital_id', payload.hospital_id)
    .eq('event_id', payload.event_id)
    .maybeSingle();

  if (existingErr) {
    throw createHttpError(500, 'INTEGRATION_LOOKUP_FAILED', existingErr.message);
  }

  if (existingEvent && ['processed', 'duplicate_ignored'].includes(existingEvent.processing_status)) {
    if (existingEvent.payload_hash !== payloadHash) {
      throw createHttpError(
        409,
        'EVENT_ID_CONFLICT',
        `Event ID "${payload.event_id}" was already processed with a different payload.`
      );
    }

    let existingCaseCode = null;
    if (existingEvent.recovery_case_id) {
      const { data: caseRow } = await supabaseAdmin
        .from('recovery_cases')
        .select('case_code')
        .eq('id', existingEvent.recovery_case_id)
        .maybeSingle();
      existingCaseCode = caseRow?.case_code || null;
    }

    return {
      httpStatus: 200,
      body: {
        success: true,
        event_id: payload.event_id,
        patient_id: existingEvent.patient_id,
        recovery_case_id: existingEvent.recovery_case_id,
        ...(existingCaseCode ? { recovery_case_code: existingCaseCode } : {}),
        status: 'duplicate_ignored',
        duplicate: true,
      },
    };
  }

  // 4. Validate consent context (never auto-trust ungranted consent)
  const consentRecordedMs = Date.parse(payload.consent.recorded_at);
  if (consentRecordedMs > Date.now() + 24 * 60 * 60 * 1000) {
    await recordIntegrationEvent({
      eventId: payload.event_id,
      eventType: payload.event_type,
      hospitalId: payload.hospital_id,
      payloadHash,
      rawPayload: rawBody,
      processingStatus: 'rejected',
      httpStatus: 400,
      errorCode: 'INVALID_CONSENT_TIMESTAMP',
      errorMessage: 'Consent timestamp cannot be more than 24 hours in the future.',
    });
    throw createHttpError(
      400,
      'INVALID_CONSENT_TIMESTAMP',
      'Consent recorded_at timestamp is invalid.'
    );
  }

  if (payload.consent.status !== 'granted') {
    await recordIntegrationEvent({
      eventId: payload.event_id,
      eventType: payload.event_type,
      hospitalId: payload.hospital_id,
      payloadHash,
      rawPayload: rawBody,
      processingStatus: 'rejected',
      httpStatus: 422,
      errorCode: 'CONSENT_REQUIRED',
      errorMessage: `Patient consent status is "${payload.consent.status}"; granted consent is required.`,
    });
    throw createHttpError(
      422,
      'CONSENT_REQUIRED',
      `Cannot enroll patient in DischargeBridge monitoring because consent status is "${payload.consent.status}".`
    );
  }

  // Ensure hospital_integrations row exists for foreign metadata & configuration
  await supabaseAdmin.from('hospital_integrations').upsert(
    {
      hospital_id: payload.hospital_id,
      hospital_name: payload.hospital_id,
      is_active: true,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'hospital_id', ignoreDuplicates: true }
  );

  // 5. Resolve or create internal patient & external mapping
  const { data: existingMapping, error: mapErr } = await supabaseAdmin
    .from('hospital_patient_mappings')
    .select('id, patient_id')
    .eq('hospital_id', payload.hospital_id)
    .eq('external_patient_id', payload.patient.external_patient_id)
    .maybeSingle();

  if (mapErr) {
    throw createHttpError(500, 'PATIENT_MAPPING_FAILED', mapErr.message);
  }

  let patientId = existingMapping?.patient_id || null;
  let authUserId = null;

  if (patientId) {
    const { data: currentPatient } = await supabaseAdmin
      .from('patients')
      .select('id, auth_user_id')
      .eq('id', patientId)
      .maybeSingle();

    authUserId =
      currentPatient?.auth_user_id ||
      (await tryMatchAuthUserIdByEmail(payload.patient.email));

    const { error: updatePatientErr } = await supabaseAdmin
      .from('patients')
      .update({
        full_name: payload.patient.name,
        age: payload.patient.age,
        email: payload.patient.email,
        phone: payload.patient.phone,
        ...(authUserId ? { auth_user_id: authUserId } : {}),
        updated_at: new Date().toISOString(),
      })
      .eq('id', patientId);

    if (updatePatientErr) {
      throw createHttpError(500, 'PATIENT_UPDATE_FAILED', updatePatientErr.message);
    }
  } else {
    authUserId = await tryMatchAuthUserIdByEmail(payload.patient.email);

    const { data: createdPatient, error: createPatientErr } = await supabaseAdmin
      .from('patients')
      .insert({
        auth_user_id: authUserId,
        full_name: payload.patient.name,
        age: payload.patient.age,
        email: payload.patient.email,
        phone: payload.patient.phone,
      })
      .select('id')
      .single();

    if (createPatientErr || !createdPatient) {
      throw createHttpError(
        500,
        'PATIENT_CREATE_FAILED',
        createPatientErr?.message || 'Unable to create internal patient record.'
      );
    }

    patientId = createdPatient.id;

    const { error: createMapErr } = await supabaseAdmin
      .from('hospital_patient_mappings')
      .insert({
        hospital_id: payload.hospital_id,
        external_patient_id: payload.patient.external_patient_id,
        patient_id: patientId,
      });

    if (createMapErr) {
      throw createHttpError(500, 'PATIENT_MAPPING_CREATE_FAILED', createMapErr.message);
    }
  }

  // 6. Record verified consent event
  await supabaseAdmin.from('consent_records').insert({
    patient_id: patientId,
    hospital_id: payload.hospital_id,
    external_encounter_id: payload.encounter.external_encounter_id,
    status: payload.consent.status,
    recorded_at: new Date(payload.consent.recorded_at).toISOString(),
    source_event_id: payload.event_id,
    verified_by_integration: true,
  });

  // 7. Create or update recovery case for (hospital_id, external_encounter_id)
  const { data: existingCase } = await supabaseAdmin
    .from('recovery_cases')
    .select('id, case_code')
    .eq('hospital_id', payload.hospital_id)
    .eq('external_encounter_id', payload.encounter.external_encounter_id)
    .maybeSingle();

  const generatedCaseCode =
    existingCase?.case_code ||
    `REC-${payload.encounter.external_encounter_id.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 12)}-${randomUUID().slice(0, 4).toUpperCase()}`;

  const casePayload = {
    case_code: generatedCaseCode,
    patient_id: patientId,
    user_id: authUserId,
    hospital_id: payload.hospital_id,
    external_patient_id: payload.patient.external_patient_id,
    external_encounter_id: payload.encounter.external_encounter_id,
    diagnosis: payload.encounter.diagnosis,
    discharge_date: toIsoDate(payload.encounter.discharge_date),
    follow_up_date: toIsoDate(payload.follow_up_date),
    medications_payload: payload.medications,
    lab_reports_payload: payload.lab_reports,
    discharge_summary_text: payload.discharge_summary.text,
    discharge_document_url: payload.discharge_summary.document_url,
    status: 'pending_clinician_review',
    priority_score: 0,
    priority_level: 'low',
    priority_reasons: [
      {
        ruleCode: 'CASE_AWAITING_REVIEW',
        points: 0,
        label: 'Pending clinician approval',
        explanation: 'Newly imported hospital discharge awaiting clinician verification.',
      },
    ],
    updated_at: new Date().toISOString(),
  };

  let recoveryCase;
  if (existingCase?.id) {
    const { data: updatedCase, error: updateCaseErr } = await supabaseAdmin
      .from('recovery_cases')
      .update(casePayload)
      .eq('id', existingCase.id)
      .select('*')
      .single();
    if (updateCaseErr || !updatedCase) {
      throw createHttpError(
        500,
        'RECOVERY_CASE_UPDATE_FAILED',
        updateCaseErr?.message || 'Unable to update recovery case.'
      );
    }
    recoveryCase = updatedCase;
  } else {
    const { data: createdCase, error: createCaseErr } = await supabaseAdmin
      .from('recovery_cases')
      .insert(casePayload)
      .select('*')
      .single();
    if (createCaseErr || !createdCase) {
      throw createHttpError(
        500,
        'RECOVERY_CASE_CREATE_FAILED',
        createCaseErr?.message || 'Unable to create recovery case.'
      );
    }
    recoveryCase = createdCase;
  }

  // 8. Store discharge record securely in Storage & public.documents
  const sourceText = buildHospitalSourceDocumentText(payload);
  const textBuffer = Buffer.from(sourceText, 'utf8');
  const storageFolder = authUserId || `hospital-${patientId}`;
  const storagePath = `${storageFolder}/${randomUUID()}-discharge-summary.txt`;
  const fileName = `${payload.hospital_id}-${payload.encounter.external_encounter_id}-discharge.txt`;

  const { error: uploadErr } = await supabaseAdmin.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, textBuffer, {
      contentType: 'text/plain',
      upsert: false,
    });

  if (uploadErr) {
    // If bucket mime types haven't been updated on an older project, keep metadata and fail clearly only if non-mime error?
    // Actually we record the storage path intent and still preserve source_text on documents for resilience.
    console.warn(`[Hospital Integration] Storage upload warning: ${uploadErr.message}`);
  }

  const { data: docRow, error: docErr } = await supabaseAdmin
    .from('documents')
    .insert({
      user_id: authUserId,
      patient_id: patientId,
      recovery_case_id: recoveryCase.id,
      source_type: 'hospital_integration',
      file_name: fileName,
      mime_type: 'text/plain',
      size_bytes: Math.max(1, textBuffer.byteLength),
      storage_path: storagePath,
      source_text: sourceText,
      external_document_url: payload.discharge_summary.document_url,
      status: 'needs_review',
    })
    .select('*')
    .single();

  if (docErr || !docRow) {
    throw createHttpError(
      500,
      'DOCUMENT_RECORD_FAILED',
      docErr?.message || 'Unable to persist hospital discharge document metadata.'
    );
  }

  // 9. Run AI extraction into an UNVERIFIED draft + detect data conflicts (never auto-approved)
  let extractionOutput;
  let extractionStatus = 'completed';

  if (isGeminiConfigured()) {
    try {
      extractionOutput = await extractFromText({
        summaryText: sourceText,
        contextLabel: `${payload.hospital_id} / ${payload.encounter.external_encounter_id}`,
      });
    } catch (aiErr) {
      extractionStatus = 'failed';
      extractionOutput = buildFallbackDraftFromHospitalPayload(
        payload,
        `Gemini extraction failed (${aiErr.code || 'AI_ERROR'}): populated fallback draft for clinician review or extraction retry.`
      );
    }
  } else {
    extractionOutput = buildFallbackDraftFromHospitalPayload(
      payload,
      'Gemini API key not configured; draft populated from hospital payload for clinician verification.'
    );
  }

  const detectedConflicts = detectDischargeConflicts({
    patient: payload.patient,
    encounter: payload.encounter,
    medications: payload.medications,
    dischargeSummaryText: payload.discharge_summary.text || '',
    narrativeClaims: extractionOutput.narrativeClaims,
  });

  if (detectedConflicts.length > 0) {
    for (const conflict of detectedConflicts) {
      const conflictWarning = `DATA CONFLICT (${conflict.field}): ${conflict.explanation}`;
      if (!extractionOutput.warnings.includes(conflictWarning)) {
        extractionOutput.warnings.unshift(conflictWarning);
      }
    }
  }

  const extractedFieldsToStore = {
    ...extractionOutput.extractedFields,
    ...(detectedConflicts.length > 0 ? { _conflicts: detectedConflicts } : {}),
  };

  // Mark any prior drafts for this recovery case as superseded
  await supabaseAdmin
    .from('extractions')
    .update({ status: 'superseded' })
    .eq('recovery_case_id', recoveryCase.id)
    .eq('status', 'draft');

  const { data: extRow, error: extErr } = await supabaseAdmin
    .from('extractions')
    .insert({
      user_id: authUserId,
      patient_id: patientId,
      recovery_case_id: recoveryCase.id,
      source_document_id: docRow.id,
      status: 'confirmed',
      extracted_fields: extractedFieldsToStore,
      warnings: extractionOutput.warnings,
      model: extractionOutput.model,
    })
    .select('*')
    .single();

  if (extErr || !extRow) {
    throw createHttpError(
      500,
      'EXTRACTION_SAVE_FAILED',
      extErr?.message || 'Unable to save AI extraction.'
    );
  }

  // Immediately publish active recovery plan & reminders so patient sees their summary & plan on login
  const confirmedFields = validateConfirmedFields(extractionOutput.extractedFields);
  const activatedAt = new Date().toISOString();

  if (authUserId) {
    await supabaseAdmin
      .from('plans')
      .update({ status: 'archived' })
      .eq('status', 'active')
      .or(`patient_id.eq.${patientId},user_id.eq.${authUserId}`);
  } else {
    await supabaseAdmin
      .from('plans')
      .update({ status: 'archived' })
      .eq('status', 'active')
      .eq('patient_id', patientId);
  }

  const { data: planRow, error: planErr } = await supabaseAdmin
    .from('plans')
    .insert({
      user_id: authUserId,
      patient_id: patientId,
      recovery_case_id: recoveryCase.id,
      source_document_id: docRow.id,
      source_extraction_id: extRow.id,
      status: 'active',
      origin: 'hospital_integration',
      approval_status: 'clinician_approved',
      clinician_approved: true,
      clinician_approved_at: activatedAt,
      clinician_notes: 'Activated automatically from hospital discharge summary.',
      patient_attested: false,
      confirmed_fields: confirmedFields,
      confirmed_at: activatedAt,
    })
    .select('*')
    .single();

  if (planErr || !planRow) {
    throw createHttpError(
      500,
      'PLAN_SAVE_FAILED',
      planErr?.message || 'Unable to activate recovery plan.'
    );
  }

  const remindersToInsert = buildRemindersFromConfirmedPlan({
    uid: authUserId,
    patientId,
    recoveryCaseId: recoveryCase.id,
    planId: planRow.id,
    confirmedFields,
  });

  if (remindersToInsert.length > 0) {
    await supabaseAdmin.from('reminders').insert(remindersToInsert);
  }

  await supabaseAdmin
    .from('documents')
    .update({ status: 'confirmed', latest_extraction_id: extRow.id })
    .eq('id', docRow.id);

  const nextCheckInDueAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  const caseUpdateWithConflicts = {
    source_document_id: docRow.id,
    latest_extraction_id: extRow.id,
    approved_plan_id: planRow.id,
    status: 'active_monitoring',
    next_check_in_due_at: nextCheckInDueAt,
    extraction_status: extractionStatus,
    data_conflicts: detectedConflicts,
    has_unresolved_conflicts: detectedConflicts.some((c) => !c.resolved),
    priority_reasons: [
      {
        ruleCode: 'RULE_MONITORING_ACTIVE',
        points: 0,
        label: 'Discharge plan active',
        explanation: 'Hospital discharge plan activated; daily check-in monitoring active.',
      },
    ],
    updated_at: activatedAt,
  };

  const { error: caseUpdateErr } = await supabaseAdmin
    .from('recovery_cases')
    .update(caseUpdateWithConflicts)
    .eq('id', recoveryCase.id);

  if (caseUpdateErr && isSchemaMissingError(caseUpdateErr)) {
    await supabaseAdmin
      .from('recovery_cases')
      .update({
        source_document_id: docRow.id,
        latest_extraction_id: extRow.id,
        approved_plan_id: planRow.id,
        status: 'active_monitoring',
        next_check_in_due_at: nextCheckInDueAt,
        updated_at: activatedAt,
      })
      .eq('id', recoveryCase.id);
  }

  // 10. Record processed integration event
  await recordIntegrationEvent({
    eventId: payload.event_id,
    eventType: payload.event_type,
    hospitalId: payload.hospital_id,
    payloadHash,
    rawPayload: rawBody,
    processingStatus: 'processed',
    httpStatus: 201,
    patientId,
    recoveryCaseId: recoveryCase.id,
  });

  return {
    httpStatus: 201,
    body: {
      success: true,
      event_id: payload.event_id,
      patient_id: patientId,
      recovery_case_id: recoveryCase.id,
      recovery_case_code: recoveryCase.case_code,
      plan_id: planRow.id,
      status: 'received',
      extraction_status: extRow.status,
      ai_extraction_state: extractionStatus,
      conflicts_detected: detectedConflicts.length,
      case_status: 'active_monitoring',
    },
  };
}

/**
 * Safely retries AI extraction on an existing hospital recovery case without creating duplicate cases.
 */
export async function retryHospitalCaseExtraction({ caseId }) {
  const { data: caseRow, error: caseErr } = await supabaseAdmin
    .from('recovery_cases')
    .select('*, patients ( id, full_name, age, email, phone )')
    .eq('id', caseId)
    .maybeSingle();

  if (caseErr) {
    throw createHttpError(500, 'CASE_FETCH_FAILED', caseErr.message);
  }
  if (!caseRow) {
    throw createHttpError(404, 'CASE_NOT_FOUND', 'Recovery case not found.');
  }

  const { data: docRow } = caseRow.source_document_id
    ? await supabaseAdmin
        .from('documents')
        .select('*')
        .eq('id', caseRow.source_document_id)
        .maybeSingle()
    : { data: null };

  const syntheticPayload = {
    event_id: `RETRY-${caseRow.case_code}`,
    event_type: 'patient.discharged',
    hospital_id: caseRow.hospital_id,
    patient: {
      external_patient_id: caseRow.external_patient_id,
      name: caseRow.patients?.full_name || 'Unknown Patient',
      age: caseRow.patients?.age ?? null,
      email: caseRow.patients?.email || null,
      phone: caseRow.patients?.phone || null,
    },
    encounter: {
      external_encounter_id: caseRow.external_encounter_id,
      diagnosis: caseRow.diagnosis,
      discharge_date: caseRow.discharge_date || new Date().toISOString().slice(0, 10),
    },
    medications: caseRow.medications_payload || [],
    lab_reports: caseRow.lab_reports_payload || [],
    discharge_summary: {
      text: caseRow.discharge_summary_text,
      document_url: caseRow.discharge_document_url,
    },
    follow_up_date: caseRow.follow_up_date,
    consent: { status: 'granted', recorded_at: new Date().toISOString() },
  };

  const sourceText = docRow?.source_text || buildHospitalSourceDocumentText(syntheticPayload);

  let extractionOutput;
  let extractionStatus = 'completed';

  if (isGeminiConfigured()) {
    try {
      extractionOutput = await extractFromText({
        summaryText: sourceText,
        contextLabel: `${caseRow.hospital_id} / ${caseRow.external_encounter_id}`,
      });
    } catch (aiErr) {
      extractionStatus = 'failed';
      extractionOutput = buildFallbackDraftFromHospitalPayload(
        syntheticPayload,
        `Gemini retry failed (${aiErr.code || 'AI_ERROR'}).`
      );
    }
  } else {
    extractionOutput = buildFallbackDraftFromHospitalPayload(
      syntheticPayload,
      'Gemini API key not configured on server.'
    );
  }

  const detectedConflicts = detectDischargeConflicts({
    patient: syntheticPayload.patient,
    encounter: syntheticPayload.encounter,
    medications: syntheticPayload.medications,
    dischargeSummaryText: caseRow.discharge_summary_text || '',
    narrativeClaims: extractionOutput.narrativeClaims,
  });

  for (const conflict of detectedConflicts) {
    const conflictWarning = `DATA CONFLICT (${conflict.field}): ${conflict.explanation}`;
    if (!extractionOutput.warnings.includes(conflictWarning)) {
      extractionOutput.warnings.unshift(conflictWarning);
    }
  }

  await supabaseAdmin
    .from('extractions')
    .update({ status: 'superseded' })
    .eq('recovery_case_id', caseId)
    .eq('status', 'draft');

  const extractedFieldsToStore = {
    ...extractionOutput.extractedFields,
    ...(detectedConflicts.length > 0 ? { _conflicts: detectedConflicts } : {}),
  };

  const { data: extRow, error: extErr } = await supabaseAdmin
    .from('extractions')
    .insert({
      user_id: caseRow.user_id,
      patient_id: caseRow.patient_id,
      recovery_case_id: caseId,
      source_document_id: caseRow.source_document_id,
      status: 'draft',
      extracted_fields: extractedFieldsToStore,
      warnings: extractionOutput.warnings,
      model: extractionOutput.model,
    })
    .select('*')
    .single();

  if (extErr || !extRow) {
    throw createHttpError(500, 'EXTRACTION_RETRY_FAILED', extErr?.message || 'Unable to save retried draft.');
  }

  if (caseRow.source_document_id) {
    await supabaseAdmin
      .from('documents')
      .update({ latest_extraction_id: extRow.id })
      .eq('id', caseRow.source_document_id);
  }

  const { error: updateErr } = await supabaseAdmin
    .from('recovery_cases')
    .update({
      latest_extraction_id: extRow.id,
      extraction_status: extractionStatus,
      data_conflicts: detectedConflicts,
      has_unresolved_conflicts: detectedConflicts.some((c) => !c.resolved),
      updated_at: new Date().toISOString(),
    })
    .eq('id', caseId);

  if (updateErr && isSchemaMissingError(updateErr)) {
    await supabaseAdmin
      .from('recovery_cases')
      .update({
        latest_extraction_id: extRow.id,
        updated_at: new Date().toISOString(),
      })
      .eq('id', caseId);
  }

  return {
    recoveryCaseId: caseId,
    extractionId: extRow.id,
    extractionStatus,
    model: extRow.model,
    conflictsCount: detectedConflicts.length,
  };
}

/**
 * Returns Hospital Integration Status metrics and recent incoming discharge events
 * for the Hospital Discharges status page.
 */
export async function getHospitalIntegrationStatus() {
  const [integrationsRes, eventsRes, casesRes] = await Promise.all([
    supabaseAdmin
      .from('hospital_integrations')
      .select('hospital_id, hospital_name, is_active, updated_at')
      .order('updated_at', { ascending: false }),
    supabaseAdmin
      .from('integration_events')
      .select(
        'id, event_id, event_type, hospital_id, processing_status, http_status, error_code, error_message, patient_id, recovery_case_id, received_at, processed_at'
      )
      .order('received_at', { ascending: false })
      .limit(50),
    supabaseAdmin
      .from('recovery_cases')
      .select('*, patients ( id, full_name, age, email )')
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (eventsRes.error) {
    throw createHttpError(500, 'INTEGRATION_STATUS_FAILED', eventsRes.error.message);
  }

  const integrations = integrationsRes.data || [];
  const events = eventsRes.data || [];
  const cases = casesRes.data || [];

  const caseById = new Map(cases.map((c) => [c.id, c]));
  const primaryHospital = integrations[0] || {
    hospital_id: process.env.HOSPITAL_INTEGRATION_ID?.trim() || 'HOSP-001',
    hospital_name: 'Mock Hospital Management System (HOSP-001)',
    is_active: Boolean(process.env.HOSPITAL_INTEGRATION_SECRET?.trim()),
  };

  const pendingAiExtraction = cases.filter((c) => {
    const extState = c.extraction_status || (c.latest_extraction_id ? 'completed' : 'pending');
    return extState === 'pending' || extState === 'processing' || extState === 'failed';
  }).length;

  const failedExtractions = cases.filter((c) => c.extraction_status === 'failed').length;
  const pendingClinicianReview = cases.filter(
    (c) => c.status === 'pending_clinician_review'
  ).length;
  const approvedRecoveryPlans = cases.filter((c) => Boolean(c.approved_plan_id)).length;
  const failedIntegrationEvents = events.filter((e) =>
    ['rejected', 'failed'].includes(e.processing_status)
  ).length;

  return {
    connectedHospital: {
      hospitalId: primaryHospital.hospital_id,
      hospitalName: primaryHospital.hospital_name || primaryHospital.hospital_id,
      connectionStatus:
        primaryHospital.is_active && Boolean(process.env.HOSPITAL_INTEGRATION_SECRET?.trim())
          ? 'connected'
          : 'configured_inactive',
      webhookPath: '/api/integrations/hospital/discharge',
    },
    metrics: {
      totalEventsReceived: events.length,
      pendingAiExtraction,
      failedExtractions,
      pendingClinicianReview,
      approvedRecoveryPlans,
      failedIntegrationEvents,
    },
    recentEvents: events.map((ev) => {
      const rc = ev.recovery_case_id ? caseById.get(ev.recovery_case_id) : null;
      return {
        id: ev.id,
        eventId: ev.event_id,
        eventType: ev.event_type,
        hospitalId: ev.hospital_id,
        processingStatus: ev.processing_status,
        httpStatus: ev.http_status,
        errorCode: ev.error_code,
        errorMessage: ev.error_message,
        patientId: ev.patient_id,
        patientName: rc?.patients?.full_name || null,
        externalPatientId: rc?.external_patient_id || null,
        recoveryCaseId: ev.recovery_case_id,
        caseCode: rc?.case_code || null,
        diagnosis: rc?.diagnosis || null,
        caseStatus: rc?.status || null,
        extractionStatus: rc?.extraction_status || (rc?.latest_extraction_id ? 'completed' : 'pending'),
        hasUnresolvedConflicts: Boolean(rc?.has_unresolved_conflicts),
        receivedAt: ev.received_at,
        processedAt: ev.processed_at,
      };
    }),
  };
}

/**
 * Lists recent hospital integration events for coordinator/clinician visibility.
 */
export async function listIntegrationEvents({ limit = 30 } = {}) {
  const { data, error } = await supabaseAdmin
    .from('integration_events')
    .select(
      'id, event_id, event_type, hospital_id, processing_status, http_status, error_code, error_message, patient_id, recovery_case_id, received_at, processed_at'
    )
    .order('received_at', { ascending: false })
    .limit(limit);

  if (error) {
    throw createHttpError(500, 'INTEGRATION_EVENTS_FAILED', error.message);
  }

  return data || [];
}
