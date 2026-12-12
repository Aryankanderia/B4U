const { supabase, isSupabaseConfigured, createRequestClient } = require('../config/supabase');

const ALLOWED_ADMIN_EMAIL = 'tomararyan86627@gmail.com';

/**
 * Extracts and verifies the Supabase Auth Bearer token, then loads the user's
 * authoritative role and profile from public.profiles.
 */
async function requireAuth(req, res, next) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({
      error: 'Authentication service is not configured.',
    });
  }

  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({
      error: 'Missing or invalid Authorization header. Expected Bearer token.',
    });
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return res.status(401).json({
      error: 'Access token is required.',
    });
  }

  try {
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData?.user) {
      return res.status(401).json({
        error: 'Invalid or expired access token.',
      });
    }

    const isEmailVerified = Boolean(authData.user.email_confirmed_at || authData.user.confirmed_at);
    if (!isEmailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address before accessing protected features.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const userClient = createRequestClient(token);
    const { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at, updated_at')
      .eq('id', authData.user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({
        error: 'User profile not found or access denied.',
      });
    }

    let resolvedProfile = profile;
    const verifiedAuthEmail = typeof authData.user.email === 'string'
      ? authData.user.email.trim().toLowerCase()
      : '';
    if (verifiedAuthEmail && verifiedAuthEmail !== String(profile.email || '').trim().toLowerCase()) {
      const { data: syncedProfile } = await userClient
        .from('profiles')
        .update({ email: verifiedAuthEmail })
        .eq('id', authData.user.id)
        .select('id, full_name, email, phone, role, created_at, updated_at')
        .maybeSingle();
      if (syncedProfile) {
        resolvedProfile = syncedProfile;
      } else {
        resolvedProfile = { ...profile, email: verifiedAuthEmail };
      }
      // Revoke all trusted devices when confirmed email changes
      try {
        await userClient.rpc('revoke_all_my_trusted_devices');
      } catch {
        // Non-fatal if RPC is unavailable
      }
    }

    if (
      resolvedProfile.role === 'admin' &&
      verifiedAuthEmail !== ALLOWED_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error: 'Administrator access is restricted to the authorized administrator account.',
      });
    }

    req.user = {
      ...resolvedProfile,
      email_verified: true,
    };
    req.accessToken = token;
    req.supabase = userClient;
    return next();
  } catch {
    return res.status(500).json({
      error: 'Unable to verify authentication session.',
    });
  }
}

module.exports = { requireAuth };
