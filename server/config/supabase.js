const { createClient } = require('@supabase/supabase-js');

const rawSupabaseUrl = process.env.SUPABASE_URL?.trim() || '';
const supabasePublishableKey = process.env.SUPABASE_PUBLISHABLE_KEY?.trim() || '';
const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || '';

let supabaseOrigin = '';
let urlInvalid = false;

if (rawSupabaseUrl && !rawSupabaseUrl.includes('your-project-id')) {
  try {
    supabaseOrigin = new URL(rawSupabaseUrl).origin;
  } catch {
    urlInvalid = true;
  }
}

const missingVars = [];
if (!supabaseOrigin) {
  missingVars.push('SUPABASE_URL');
}
if (!supabasePublishableKey || supabasePublishableKey.includes('your-supabase-')) {
  missingVars.push('SUPABASE_PUBLISHABLE_KEY');
}

const isSupabaseConfigured = missingVars.length === 0 && !urlInvalid;

if (!isSupabaseConfigured) {
  const reason = urlInvalid
    ? 'SUPABASE_URL is not a valid URL.'
    : `Missing or placeholder environment variable(s): ${missingVars.join(', ')}`;
  console.error(`Supabase configuration warning: ${reason}`);
}

const baseClientOptions = {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
};

/**
 * Shared stateless Supabase JS client configured from private environment variables.
 * Remains null if required environment variables are missing or invalid.
 */
const supabase = isSupabaseConfigured
  ? createClient(supabaseOrigin, supabasePublishableKey, baseClientOptions)
  : null;

/**
 * Optional server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY (if set in .env).
 * Used strictly on the server (e.g., signing URLs for public approved listings).
 */
const supabaseService =
  supabaseOrigin &&
  supabaseServiceRoleKey &&
  !supabaseServiceRoleKey.includes('your-supabase-')
    ? createClient(supabaseOrigin, supabaseServiceRoleKey, baseClientOptions)
    : null;

/**
 * Creates a stateless per-request Supabase client.
 * If accessToken is provided, attaches it as the Bearer token so RLS policies
 * evaluate against that authenticated user.
 */
function createRequestClient(accessToken) {
  if (!isSupabaseConfigured) return null;

  const options = accessToken
    ? {
        ...baseClientOptions,
        global: {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      }
    : baseClientOptions;

  return createClient(supabaseOrigin, supabasePublishableKey, options);
}

/**
 * Verifies that the configured Supabase project is reachable and accepts the
 * publishable key using the official SDK without creating tables or mutating data.
 */
async function checkSupabaseConnection() {
  if (!isSupabaseConfigured || !supabase) {
    return {
      ok: false,
      message: urlInvalid
        ? 'SUPABASE_URL is not a valid URL.'
        : `Supabase is not configured. Missing: ${missingVars.join(', ')}`,
    };
  }

  try {
    const { error, status } = await supabase
      .from('__b4umove_health_check__')
      .select('*', { head: true })
      .limit(1);

    if (!error || error.code === 'PGRST205') {
      return {
        ok: true,
        message: 'Supabase project is reachable and API key is valid',
      };
    }

    if (status === 401 || status === 403) {
      return {
        ok: false,
        message: `Supabase authentication failed (HTTP ${status}). Check SUPABASE_PUBLISHABLE_KEY.`,
      };
    }

    return {
      ok: false,
      message: `Supabase check returned ${error.code || `HTTP ${status}`}: ${error.message}`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Unable to reach Supabase project: ${err.message}`,
    };
  }
}

module.exports = {
  supabase,
  supabaseService,
  isSupabaseConfigured,
  createRequestClient,
  checkSupabaseConnection,
};
