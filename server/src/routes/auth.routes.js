import { Router } from 'express';
import { authenticate } from '../middleware/authenticate.js';
import { supabaseAdmin } from '../config/supabase.js';

const router = Router();
const DEMO_ROLES = new Set(['patient', 'clinician', 'coordinator']);

/**
 * GET /api/auth/me
 * Verifies the caller's Supabase JWT and returns the authenticated user profile and role.
 */
router.get('/me', authenticate, (req, res) => {
  res.json({
    user: {
      uid: req.user.uid,
      email: req.user.email,
      displayName: req.user.displayName,
      role: req.user.role || 'patient',
      patientId: req.user.patientId || null,
    },
    demoRoleSwitchEnabled:
      process.env.ENABLE_DEMO_ROLE_SWITCH === 'true' && process.env.NODE_ENV !== 'production',
  });
});

/**
 * POST /api/auth/demo-role
 * Local demo helper only (disabled unless ENABLE_DEMO_ROLE_SWITCH=true in non-production).
 */
router.post('/demo-role', authenticate, async (req, res, next) => {
  try {
    const enabled =
      process.env.ENABLE_DEMO_ROLE_SWITCH === 'true' && process.env.NODE_ENV !== 'production';
    if (!enabled) {
      return res.status(403).json({
        error: {
          code: 'DEMO_ROLE_SWITCH_DISABLED',
          message: 'Role switching is disabled on this server.',
        },
      });
    }

    const nextRole = typeof req.body?.role === 'string' ? req.body.role.trim() : '';
    if (!DEMO_ROLES.has(nextRole)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_ROLE',
          message: 'Role must be patient, clinician, or coordinator.',
        },
      });
    }

    const { error } = await supabaseAdmin
      .from('profiles')
      .upsert(
        {
          id: req.user.uid,
          display_name: req.user.displayName,
          role: nextRole,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );

    if (error) {
      return next(error);
    }

    return res.json({
      user: {
        uid: req.user.uid,
        email: req.user.email,
        displayName: req.user.displayName,
        role: nextRole,
        patientId: req.user.patientId || null,
      },
    });
  } catch (err) {
    return next(err);
  }
});

export default router;
