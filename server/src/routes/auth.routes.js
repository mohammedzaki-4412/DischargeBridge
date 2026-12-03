import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';

const router = Router();

/**
 * GET /api/auth/me
 * Verifies the caller's Supabase JWT and returns the authenticated patient profile.
 */
router.get('/me', authenticate, (req, res) => {
  res.json({
    user: {
      uid: req.user.uid,
      email: req.user.email,
      displayName: req.user.displayName,
    },
  });
});

export default router;
