import { GEMINI_MODEL, getGeminiClient } from '../config/gemini.js';
import { STORAGE_BUCKET, supabaseAdmin } from '../config/supabase.js';
import {
  GEMINI_EXTRACTION_RESPONSE_SCHEMA,
  normalizeExtractionOutput,
} from '../utils/extractionSchema.js';

const EXTRACTION_SYSTEM_INSTRUCTION = [
  'You are a careful medical-document extraction assistant for DischargeBridge.',
  'Extract ONLY instructions explicitly written in the hospital discharge record.',
  'CRITICAL SAFETY RULES:',
  '1. Never diagnose, prescribe, suggest changes to treatment, or invent missing medical details.',
  '2. Never guess or fill in missing medication strength, dose, frequency, duration, follow-up dates, or precautions. Leave missing or unclear fields as null.',
  '3. Preserve exact source wording inside sourceText and identify where each extracted value came from in sourceReference.',
  '4. Provide clear, plain-language explanations in plainExplanation without altering clinical meaning.',
  '5. Set needsReview=true and provide a clear uncertaintyReason whenever text is unclear, incomplete, contradictory, or missing a dose/frequency/duration/date.',
  '6. If patient identity, age, gender, diagnosis, or medications in the discharge narrative contradict the hospital header record, DO NOT choose which is correct and DO NOT merge contradictory diagnoses. Populate narrativeClaims.conflicts with both values and their sources, and add clear explanations to warnings.',
  '7. Extract labSummaries from any hospital lab reports included in the source.',
].join('\n');

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

function parseJsonResponse(text) {
  if (!text || typeof text !== 'string') {
    throw createHttpError(502, 'EMPTY_AI_RESPONSE', 'Gemini returned an empty response.');
  }
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/, '');

  return JSON.parse(cleaned);
}

/**
 * Calls Gemini directly on a validated PDF/image buffer and normalizes the structured JSON output.
 */
export async function extractFromBuffer({ buffer, mimeType }) {
  const ai = getGeminiClient();
  if (!ai) {
    throw createHttpError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'GEMINI_API_KEY is not configured on the server.'
    );
  }

  const base64Data = buffer.toString('base64');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      {
        role: 'user',
        parts: [
          {
            inlineData: {
              data: base64Data,
              mimeType,
            },
          },
          {
            text: 'Extract the structured discharge instructions from this document strictly following the JSON schema. Leave unsupported or unreadable fields null and flag uncertainties in warnings.',
          },
        ],
      },
    ],
    config: {
      systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
    },
  });

  const rawJson = parseJsonResponse(response.text);
  const normalized = normalizeExtractionOutput(rawJson);

  return {
    ...normalized,
    model: GEMINI_MODEL,
  };
}

/**
 * Calls Gemini directly on plain-text discharge summary content (e.g. from hospital EHR integration)
 * and normalizes the structured JSON output as an unverified draft.
 */
export async function extractFromText({ summaryText, contextLabel = 'Hospital Discharge Record' }) {
  const ai = getGeminiClient();
  if (!ai) {
    throw createHttpError(
      503,
      'GEMINI_NOT_CONFIGURED',
      'GEMINI_API_KEY is not configured on the server.'
    );
  }

  const prompt = [
    `Source (${contextLabel}):`,
    summaryText,
    '',
    'Extract the structured discharge instructions from this text strictly following the JSON schema. Leave unsupported or missing fields null and flag uncertainties in warnings.',
  ].join('\n');

  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    config: {
      systemInstruction: EXTRACTION_SYSTEM_INSTRUCTION,
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: GEMINI_EXTRACTION_RESPONSE_SCHEMA,
    },
  });

  const rawJson = parseJsonResponse(response.text);
  const normalized = normalizeExtractionOutput(rawJson);

  return {
    ...normalized,
    model: GEMINI_MODEL,
  };
}

/**
 * Retrieves an uploaded document from Supabase Storage, runs Gemini extraction,
 * and saves the result as an unconfirmed draft in `public.extractions`.
 */
export async function extractDocument({ uid, documentId }) {
  const { data: docRow, error: docError } = await supabaseAdmin
    .from('documents')
    .select('*')
    .eq('id', documentId)
    .eq('user_id', uid)
    .maybeSingle();

  if (docError) {
    throw createHttpError(500, 'DOCUMENT_FETCH_FAILED', docError.message);
  }

  if (!docRow) {
    throw createHttpError(404, 'DOCUMENT_NOT_FOUND', 'Discharge document not found.');
  }

  await supabaseAdmin
    .from('documents')
    .update({ status: 'processing' })
    .eq('id', documentId)
    .eq('user_id', uid);

  try {
    const { data: fileBlob, error: downloadError } = await supabaseAdmin.storage
      .from(STORAGE_BUCKET)
      .download(docRow.storage_path);

    if (downloadError || !fileBlob) {
      throw createHttpError(
        502,
        'STORAGE_DOWNLOAD_FAILED',
        downloadError?.message || 'Unable to download stored document for extraction.'
      );
    }

    const arrayBuffer = await fileBlob.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const { extractedFields, warnings, model } = await extractFromBuffer({
      buffer,
      mimeType: docRow.mime_type,
    });

    // Mark prior drafts for this document as superseded.
    await supabaseAdmin
      .from('extractions')
      .update({ status: 'superseded' })
      .eq('source_document_id', documentId)
      .eq('user_id', uid)
      .eq('status', 'draft');

    const { data: extRow, error: extError } = await supabaseAdmin
      .from('extractions')
      .insert({
        user_id: uid,
        source_document_id: documentId,
        status: 'draft',
        extracted_fields: extractedFields,
        warnings,
        model,
      })
      .select('*')
      .single();

    if (extError || !extRow) {
      throw createHttpError(
        500,
        'EXTRACTION_SAVE_FAILED',
        extError?.message || 'Unable to save extraction draft.'
      );
    }

    await supabaseAdmin
      .from('documents')
      .update({
        status: 'needs_review',
        latest_extraction_id: extRow.id,
      })
      .eq('id', documentId)
      .eq('user_id', uid);

    return {
      extractionId: extRow.id,
      sourceDocumentId: extRow.source_document_id,
      status: extRow.status,
      extractedFields: extRow.extracted_fields,
      warnings: extRow.warnings || [],
      model: extRow.model,
      createdAt: extRow.created_at,
    };
  } catch (err) {
    await supabaseAdmin
      .from('documents')
      .update({ status: 'failed' })
      .eq('id', documentId)
      .eq('user_id', uid);

    if (err.statusCode) {
      throw err;
    }

    throw createHttpError(
      502,
      'EXTRACTION_FAILED',
      err.message || 'AI extraction failed. Please retry or review manually.'
    );
  }
}
