import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/authenticate.js';
import {
  getCoordinatorDashboardData,
  logStaffFollowUpAction,
  reassessAllActiveCases,
  refreshCaseAiSummary,
  updateAlertStatus,
} from '../services/coordinator.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate, requireRole('coordinator', 'clinician', 'admin'));

/**
 * GET /api/coordinator/dashboard
 */
router.get('/dashboard', async (_req, res, next) => {
  try {
    const data = await getCoordinatorDashboardData();
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/coordinator/reassess
 */
router.post('/reassess', async (req, res, next) => {
  try {
    const result = await reassessAllActiveCases({ actor: req.user });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/coordinator/cases/:caseId/ai-summary
 */
router.post('/cases/:caseId/ai-summary', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const result = await refreshCaseAiSummary({ caseId: req.params.caseId });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/coordinator/alerts/:alertId/acknowledge
 */
router.post('/alerts/:alertId/acknowledge', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.alertId)) {
      return res.status(400).json({
        error: { code: 'INVALID_ALERT_ID', message: 'Alert ID must be a valid UUID.' },
      });
    }
    const alert = await updateAlertStatus({
      alertId: req.params.alertId,
      nextStatus: 'acknowledged',
      actor: req.user,
      notes: req.body?.notes,
    });
    return res.json({ alert });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/coordinator/alerts/:alertId/resolve
 */
router.post('/alerts/:alertId/resolve', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.alertId)) {
      return res.status(400).json({
        error: { code: 'INVALID_ALERT_ID', message: 'Alert ID must be a valid UUID.' },
      });
    }
    const alert = await updateAlertStatus({
      alertId: req.params.alertId,
      nextStatus: 'resolved',
      actor: req.user,
      notes: req.body?.notes,
    });
    return res.json({ alert });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/coordinator/cases/:caseId/actions
 */
router.post('/cases/:caseId/actions', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.caseId)) {
      return res.status(400).json({
        error: { code: 'INVALID_CASE_ID', message: 'Case ID must be a valid UUID.' },
      });
    }
    const action = await logStaffFollowUpAction({
      caseId: req.params.caseId,
      actor: req.user,
      actionType: req.body?.actionType,
      notes: req.body?.notes,
    });
    return res.status(201).json({ action });
  } catch (err) {
    return next(err);
  }
});

export default router;
