import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { getDashboardData } from '../services/dashboard.service.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/dashboard
 * Returns the authenticated patient's active recovery plan, latest document, and reminders.
 */
router.get('/', async (req, res, next) => {
  try {
    const data = await getDashboardData({
      uid: req.user.uid,
      patientId: req.user.patientId,
    });
    return res.json(data);
  } catch (err) {
    return next(err);
  }
});

export default router;
