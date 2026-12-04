import { createClient } from '@supabase/supabase-js';

export const STORAGE_BUCKET =
  process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'discharge-documents';

/**
 * Checks whether the server has the required Supabase URL and service role key.
 */
export function isSupabaseConfigured() {
  return Boolean(
    process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

let cachedAdminClient = null;
let cachedAdminKey = null;

function getOrCreateAdminClient() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !supabaseServiceRoleKey) {
    return null;
  }
  const cacheKey = `${supabaseUrl}::${supabaseServiceRoleKey}`;
  if (!cachedAdminClient || cachedAdminKey !== cacheKey) {
    cachedAdminClient = createClient(supabaseUrl, supabaseServiceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedAdminKey = cacheKey;
  }
  return cachedAdminClient;
}

const adminOverrides = {};

/**
 * Server-side admin client (uses service role key; never expose to browser).
 * Lazily resolves env configuration and supports method overrides in unit tests.
 */
export const supabaseAdmin = new Proxy(
  {},
  {
    get(_target, prop) {
      if (prop in adminOverrides) {
        return adminOverrides[prop];
      }
      const client = getOrCreateAdminClient();
      if (!client) return undefined;
      const value = client[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    },
    set(_target, prop, value) {
      adminOverrides[prop] = value;
      return true;
    },
  }
);

/**
 * Creates a request-scoped Supabase client acting as the authenticated user
 * when an anon key and user JWT are available (enforces RLS in Postgres).
 */
export function createUserSupabaseClient(accessToken) {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const supabaseAnonKey = process.env.SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey || !accessToken) {
    return null;
  }
  return createClient(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
  });
}
