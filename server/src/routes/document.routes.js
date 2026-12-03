import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { handleDocumentUpload } from '../middleware/upload.js';
import {
  deleteDocument,
  getDocumentById,
  listDocuments,
  uploadDocument,
} from '../services/document.service.js';
import { extractDocument } from '../services/extraction.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * POST /api/documents/upload
 * Validates multipart PDF/JPEG/PNG file, stores privately in Supabase Storage, and records metadata.
 */
router.post('/upload', handleDocumentUpload, async (req, res, next) => {
  try {
    const result = await uploadDocument({
      uid: req.user.uid,
      validatedFile: req.validatedFile,
    });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/documents
 * Lists the authenticated patient's uploaded documents.
 */
router.get('/', async (req, res, next) => {
  try {
    const documents = await listDocuments({ uid: req.user.uid });
    return res.json({ documents });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/documents/:id/extract
 * Runs Gemini structured extraction on an uploaded document and stores an unconfirmed draft.
 */
router.post('/:id/extract', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_ID',
          message: 'Document ID must be a valid UUID.',
        },
      });
    }

    const result = await extractDocument({
      uid: req.user.uid,
      documentId: req.params.id,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/documents/:id
 * Fetches a single document and its latest extraction (scoped to authenticated user).
 */
router.get('/:id', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_ID',
          message: 'Document ID must be a valid UUID.',
        },
      });
    }

    const result = await getDocumentById({
      uid: req.user.uid,
      documentId: req.params.id,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/documents/:id
 * Deletes an uploaded document and its storage object for the authenticated patient.
 */
router.delete('/:id', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_ID',
          message: 'Document ID must be a valid UUID.',
        },
      });
    }

    const result = await deleteDocument({
      uid: req.user.uid,
      documentId: req.params.id,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
