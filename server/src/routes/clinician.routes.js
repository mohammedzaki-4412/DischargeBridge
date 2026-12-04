import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/authenticate.js';
import {
  approveClinicianRecoveryPlan,
  getClinicianCaseDetail,
  listClinicianCases,
  rejectClinicianRecoveryPlan,
  resolveCaseConflict,
  updateClinicianDraft,
} from '../services/clinician.service.js';
import { retryHospitalCaseExtraction } from '../services/integration.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate, requireRole('clinician', 'coordinator', 'admin'));

/**
 * GET /api/clinician/cases
 * Lists newly imported and reviewed hospital recovery cases.
 */
router.get('/cases', async (req, res, next) => {
  try {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const cases = await listClinicianCases({ status });
    return res.json({ cases });
  } catch (err) {
    return next(err);
  }
});

/**
 * GET /api/clinician/cases/:caseId
 * Fetches full side-by-side hospital source + AI draft extraction + conflicts + staff history.
 */
router.get('/cases/:caseId', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const detail = await getClinicianCaseDetail({ caseId: req.params.caseId });
    return res.json(detail);
  } catch (err) {
    return next(err);
  }
});

/**
 * PUT /api/clinician/cases/:caseId/draft
 * Saves clinician edits to the unverified AI extraction draft.
 */
router.put('/cases/:caseId/draft', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await updateClinicianDraft({
      caseId: req.params.caseId,
      actor: req.user,
      extractedFields: req.body?.extractedFields,
      notes: req.body?.notes,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/clinician/cases/:caseId/conflicts/:conflictId/resolve
 * Explicitly resolves a flagged data conflict before plan approval.
 */
router.post('/cases/:caseId/conflicts/:conflictId/resolve', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await resolveCaseConflict({
      caseId: req.params.caseId,
      conflictId: req.params.conflictId,
      actor: req.user,
      resolutionChoice: req.body?.resolutionChoice,
      resolutionNote: req.body?.resolutionNote,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/clinician/cases/:caseId/retry-extraction
 * Safely retries AI extraction on a stored hospital discharge record without duplicating cases.
 */
router.post('/cases/:caseId/retry-extraction', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await retryHospitalCaseExtraction({ caseId: req.params.caseId });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/clinician/cases/:caseId/approve
 * Approves a recovery plan so it becomes visible to the patient and activates monitoring.
 */
router.post('/cases/:caseId/approve', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await approveClinicianRecoveryPlan({
      caseId: req.params.caseId,
      actor: req.user,
      confirmedFields: req.body?.confirmedFields,
      clinicianNotes: req.body?.clinicianNotes,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/clinician/cases/:caseId/reject
 * Rejects an unverified draft extraction and prevents it from reaching the patient.
 */
router.post('/cases/:caseId/reject', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await rejectClinicianRecoveryPlan({
      caseId: req.params.caseId,
      actor: req.user,
      reason: req.body?.reason,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
