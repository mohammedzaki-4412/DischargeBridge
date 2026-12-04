import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import {
  createReminder,
  deleteReminder,
  listReminders,
  updateReminderStatus,
} from '../services/reminder.service.js';
import { isValidUuid } from '../utils/validation.js';

const router = Router();

router.use(authenticate);

/**
 * GET /api/reminders
 */
router.get('/', async (req, res, next) => {
  try {
    const reminders = await listReminders({ uid: req.user.uid, patientId: req.user.patientId });
    return res.json({ reminders });
  } catch (err) {
    return next(err);
  }
});

/**
 * POST /api/reminders
 */
router.post('/', async (req, res, next) => {
  try {
    if (req.body?.planId && !isValidUuid(req.body.planId)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_PLAN_ID',
          message: 'planId must be a valid UUID.',
        },
      });
    }
    const reminder = await createReminder({
      uid: req.user.uid,
      patientId: req.user.patientId,
      body: req.body,
    });
    return res.status(201).json({ reminder });
  } catch (err) {
    return next(err);
  }
});

/**
 * PATCH /api/reminders/:id
 */
router.patch('/:id', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_REMINDER_ID',
          message: 'Reminder ID must be a valid UUID.',
        },
      });
    }
    const reminder = await updateReminderStatus({
      uid: req.user.uid,
      patientId: req.user.patientId,
      reminderId: req.params.id,
      status: req.body?.status,
    });
    return res.json({ reminder });
  } catch (err) {
    return next(err);
  }
});

/**
 * DELETE /api/reminders/:id
 */
router.delete('/:id', async (req, res, next) => {
  try {
    if (!isValidUuid(req.params.id)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_REMINDER_ID',
          message: 'Reminder ID must be a valid UUID.',
        },
      });
    }
    const result = await deleteReminder({
      uid: req.user.uid,
      patientId: req.user.patientId,
      reminderId: req.params.id,
    });
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

export default router;
