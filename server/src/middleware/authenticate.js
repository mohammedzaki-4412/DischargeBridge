import { isSupabaseConfigured, supabaseAdmin } from '../config/supabase.js';

const VALID_ROLES = new Set(['patient', 'clinician', 'coordinator', 'admin']);

function parseEmailList(envValue) {
  return new Set(
    (envValue || '')
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

function resolveEffectiveRole({ profileRole, appRole, email }) {
  const normalizedEmail = email?.trim().toLowerCase() || '';
  const clinicianEmails = parseEmailList(process.env.CLINICIAN_EMAILS);
  const coordinatorEmails = parseEmailList(process.env.COORDINATOR_EMAILS);

  if (profileRole && profileRole !== 'patient' && VALID_ROLES.has(profileRole)) {
    return profileRole;
  }
  if (appRole && appRole !== 'patient' && VALID_ROLES.has(appRole)) {
    return appRole;
  }
  if (normalizedEmail && coordinatorEmails.has(normalizedEmail)) {
    return 'coordinator';
  }
  if (normalizedEmail && clinicianEmails.has(normalizedEmail)) {
    return 'clinician';
  }
  return profileRole && VALID_ROLES.has(profileRole) ? profileRole : 'patient';
}

/**
 * Links any pre-imported hospital patient record matching the authenticated user's email
 * and returns the internal patient ID when available.
 */
async function resolveAndLinkPatient({ uid, email }) {
  try {
    const { data: existingLinked } = await supabaseAdmin
      .from('patients')
      .select('id')
      .eq('auth_user_id', uid)
      .maybeSingle();

    if (existingLinked?.id) {
      return existingLinked.id;
    }

    if (!email) {
      return null;
    }

    const { data: unlinkedMatch } = await supabaseAdmin
      .from('patients')
      .select('id')
      .ilike('email', email.trim())
      .is('auth_user_id', null)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (!unlinkedMatch?.id) {
      return null;
    }

    await supabaseAdmin
      .from('patients')
      .update({ auth_user_id: uid, updated_at: new Date().toISOString() })
      .eq('id', unlinkedMatch.id)
      .is('auth_user_id', null);

    // Backfill user_id on hospital-imported records for this patient so existing patient APIs work seamlessly.
    await Promise.all([
      supabaseAdmin
        .from('recovery_cases')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
      supabaseAdmin
        .from('documents')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
      supabaseAdmin
        .from('extractions')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
      supabaseAdmin
        .from('plans')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
      supabaseAdmin
        .from('reminders')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
      supabaseAdmin
        .from('recovery_check_ins')
        .update({ user_id: uid })
        .eq('patient_id', unlinkedMatch.id)
        .is('user_id', null),
    ]);

    return unlinkedMatch.id;
  } catch {
    // Gracefully degrade if upgraded patient tables have not been migrated yet.
    return null;
  }
}

/**
 * Verifies the Supabase Auth JWT from `Authorization: Bearer <token>`.
 * Derives `req.user.uid` strictly from the verified Supabase user record.
 */
export async function authenticate(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const [scheme, token] = authHeader.split(' ');

    if (scheme !== 'Bearer' || !token) {
      return res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Missing or invalid Authorization Bearer token.',
        },
      });
    }

    if (!isSupabaseConfigured() || !supabaseAdmin) {
      return res.status(503).json({
        error: {
          code: 'SUPABASE_NOT_CONFIGURED',
          message:
            'Backend Supabase credentials are not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in server/.env.',
        },
      });
    }

    const { data, error } = await supabaseAdmin.auth.getUser(token);
    if (error || !data?.user) {
      return res.status(401).json({
        error: {
          code: 'INVALID_TOKEN',
          message: 'Session token is invalid or expired. Please sign in again.',
        },
      });
    }

    let profileRow = null;
    try {
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('*')
        .eq('id', data.user.id)
        .maybeSingle();
      profileRow = profile || null;
    } catch {
      profileRow = null;
    }

    const role = resolveEffectiveRole({
      profileRole: profileRow?.role,
      appRole: data.user.app_metadata?.role,
      email: data.user.email,
    });

    const patientId = await resolveAndLinkPatient({
      uid: data.user.id,
      email: data.user.email,
    });

    req.accessToken = token;
    req.user = {
      uid: data.user.id,
      email: data.user.email || null,
      displayName:
        profileRow?.display_name ||
        data.user.user_metadata?.display_name ||
        data.user.email?.split('@')[0] ||
        null,
      role,
      patientId,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}

/**
 * Restricts a route to specific authenticated roles.
 */
export function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const role = req.user?.role || 'patient';
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `This endpoint requires one of the following roles: ${allowedRoles.join(', ')}.`,
        },
      });
    }
    return next();
  };
}
