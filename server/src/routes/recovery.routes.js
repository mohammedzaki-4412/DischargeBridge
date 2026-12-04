import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  getPatientRecoveryOverview,
  recordPatientPlanAttestation,
  submitPatientCheckIn,
} from '../services/recovery.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/recovery/overview
 * Returns hospital discharge context, clinician-approved plan, check-in history, and red-flag guidance.
 */
router.get('/overview', async (req, res, next) => {
  try {
    const overview = await getPatientRecoveryOverview({
      uid: req.user.uid,
      patientId: req.user.patientId,
    });
    return res.json(overview);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/recovery/check-ins
 * Submits a patient's daily recovery check-in and triggers deterministic monitoring rules.
 */
router.post('/check-ins', async (req, res, next) => {
  try {
    const result = await submitPatientCheckIn({
      uid: req.user.uid,
      patientId: req.user.patientId,
      body: req.body,
    });
    return res.status(201).json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/recovery/plans/:planId/attest
 * Records patient self-attestation separately from clinician approval.
 */
router.post('/plans/:planId/attest', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.planId)) {
      return res.status(400).json({
        error: { code: 'INVALID_PLAN_ID', message: 'planId must be a valid UUID.' },
      });
    }
    const result = await recordPatientPlanAttestation({
      uid: req.user.uid,
      patientId: req.user.patientId,
      planId: req.params.planId,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
