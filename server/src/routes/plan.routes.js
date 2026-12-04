import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { confirmExtractionPlan, getActivePlan } from '../services/plan.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/plans/active
 * Returns the patient's currently active confirmed recovery plan.
 */
router.get('/active', async (req, res, next) => {
  try {
    const plan = await getActivePlan({ uid: req.user.uid, patientId: req.user.patientId });
    return res.json({ plan });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/plans/:id/confirm
 * Confirms a reviewed draft extraction (`:id` = extractionId) and activates the plan.
 */
router.post('/:id/confirm', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_EXTRACTION_ID',
          message: 'Extraction ID must be a valid UUID.',
        },
      });
    }

    const result = await confirmExtractionPlan({
      uid: req.user.uid,
      patientId: req.user.patientId,
      extractionId: req.params.id,
      confirmedFields: req.body?.confirmedFields,
    });

    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
