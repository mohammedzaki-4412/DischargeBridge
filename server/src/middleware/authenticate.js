import { isSupabaseConfigured, supabaseAdmin } from '../config/supabase.js';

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

    req.accessToken = token;
    req.user = {
      uid: data.user.id,
      email: data.user.email || null,
      displayName:
        data.user.user_metadata?.display_name ||
        data.user.email?.split('@')[0] ||
        null,
    };

    return next();
  } catch (err) {
    return next(err);
  }
}
