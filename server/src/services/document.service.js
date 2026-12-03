import { randomUUID } from 'node:crypto';
import { STORAGE_BUCKET, supabaseAdmin } from '../config/supabase.js';
import { sanitizeDisplayFilename } from '../utils/validation.js';

function mapDocumentRow(row) {
  return {
    documentId: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    status: row.status,
    latestExtractionId: row.latest_extraction_id || null,
    uploadedAt: row.uploaded_at,
  };
}

function createHttpError(statusCode, code, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

/**
 * Uploads a validated discharge file to private Supabase Storage under `${uid}/${uuid}${ext}`
 * and persists metadata in `public.documents`.
 */
export async function uploadDocument({ uid, validatedFile }) {
  const safeName = sanitizeDisplayFilename(validatedFile.originalName);
  const storagePath = `${uid}/${randomUUID()}${validatedFile.extension}`;

  const { error: uploadError } = await supabaseAdmin.storage
    .from(STORAGE_BUCKET)
    .upload(storagePath, validatedFile.buffer, {
      contentType: validatedFile.mimeType,
      upsert: false,
    });

  if (uploadError) {
    throw createHttpError(
      502,
      'STORAGE_UPLOAD_FAILED',
      uploadError.message || 'Unable to store uploaded document.'
    );
  }

  const { data: docRow, error: insertError } = await supabaseAdmin
    .from('documents')
    .insert({
      user_id: uid,
      file_name: safeName,
      mime_type: validatedFile.mimeType,
      size_bytes: validatedFile.sizeBytes,
      storage_path: storagePath,
      status: 'uploaded',
    })
    .select('*')
    .single();

  if (insertError || !docRow) {
    // Clean up orphaned file if database metadata insert fails.
    await supabaseAdmin.storage.from(STORAGE_BUCKET).remove([storagePath]);
    throw createHttpError(
      500,
      'DOCUMENT_RECORD_FAILED',
      insertError?.message || 'Unable to save document metadata.'
    );
  }

  return mapDocumentRow(docRow);
}

export async function listDocuments({ uid }) {
  const { data, error } = await supabaseAdmin
    .from('documents')
    .select('*')
    .eq('user_id', uid)
    .order('uploaded_at', { ascending: false })
    .limit(20);

  if (error) {
    throw createHttpError(500, 'DOCUMENT_LIST_FAILED', error.message);
  }

  return (data || []).map(mapDocumentRow);
}

export async function getDocumentById({ uid, documentId }) {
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

  let latestExtraction = null;
  if (docRow.latest_extraction_id) {
    const { data: extRow } = await supabaseAdmin
      .from('extractions')
      .select('id, source_document_id, status, extracted_fields, warnings, model, created_at')
      .eq('id', docRow.latest_extraction_id)
      .eq('user_id', uid)
      .maybeSingle();

    if (extRow) {
      latestExtraction = {
        extractionId: extRow.id,
        sourceDocumentId: extRow.source_document_id,
        status: extRow.status,
        extractedFields: extRow.extracted_fields,
        warnings: extRow.warnings || [],
        model: extRow.model,
        createdAt: extRow.created_at,
      };
    }
  }

  return {
    document: mapDocumentRow(docRow),
    latestExtraction,
  };
}

export async function deleteDocument({ uid, documentId }) {
  const { data: docRow, error: findError } = await supabaseAdmin
    .from('documents')
    .select('id, storage_path')
    .eq('id', documentId)
    .eq('user_id', uid)
    .maybeSingle();

  if (findError) {
    throw createHttpError(500, 'DOCUMENT_DELETE_FAILED', findError.message);
  }

  if (!docRow) {
    throw createHttpError(404, 'DOCUMENT_NOT_FOUND', 'Discharge document not found.');
  }

  if (docRow.storage_path) {
    await supabaseAdmin.storage.from(STORAGE_BUCKET).remove([docRow.storage_path]);
  }

  const { error: deleteError } = await supabaseAdmin
    .from('documents')
    .delete()
    .eq('id', documentId)
    .eq('user_id', uid);

  if (deleteError) {
    throw createHttpError(500, 'DOCUMENT_DELETE_FAILED', deleteError.message);
  }

  return { deleted: true, documentId };
}
