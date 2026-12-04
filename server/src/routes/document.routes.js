import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  getDocumentById,
  listDocuments,
} from '../services/document.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/documents
 * Lists the authenticated patient's hospital-originated discharge documents.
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
 * GET /api/documents/:id
 * Fetches a single hospital-originated document (scoped to authenticated user).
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

export default router;
