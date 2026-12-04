import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { askDocumentChatbot } from '../services/chatbot.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * POST /api/chat
 * Answers a patient question grounded strictly in their confirmed discharge plan.
 */
router.post('/', async (req, res, next) => {
  try {
    const { planId, question } = req.body || {};
    if (planId && !isValidUuid(planId)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_PLAN_ID',
          message: 'planId must be a valid UUID.',
        },
      });
    }

    const response = await askDocumentChatbot({
      uid: req.user.uid,
      patientId: req.user.patientId,
      planId,
      question,
    });

    return res.json(response);
  } catch (err) {
    return next(err);
  }
});

export default router;
