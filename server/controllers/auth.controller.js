const crypto = require('node:crypto');
const { supabase, supabaseService, isSupabaseConfigured, createRequestClient } = require('../config/supabase');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_SIGNUP_ROLES = ['student', 'owner'];
const ALLOWED_ADMIN_EMAIL = 'tomararyan86627@gmail.com';
const TRUSTED_DEVICE_COOKIE = 'b4u_td';
const DEVICE_CHALLENGE_COOKIE = 'b4u_dc';
const TRUSTED_DEVICE_MAX_AGE = 7 * 24 * 60 * 60;
const DEVICE_CHALLENGE_MAX_AGE = 15 * 60;
const SUPABASE_OTP_EXP_SECONDS = Number(process.env.SUPABASE_OTP_EXP_SECONDS || 3600);
const EFFECTIVE_OTP_TTL_SECONDS = Math.min(DEVICE_CHALLENGE_MAX_AGE, SUPABASE_OTP_EXP_SECONDS);

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

function parseCookies(req) {
  const header = req.headers?.cookie || '';
  const result = {};
  if (!header || typeof header !== 'string') return result;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isSecureCookieEnv(req) {
  return process.env.NODE_ENV === 'production' || Boolean(req.secure);
}

function setAuthCookie(res, req, name, value, maxAgeSeconds) {
  const secureEnv = isSecureCookieEnv(req);
  const sameSitePolicy = secureEnv ? 'SameSite=None; Secure' : 'SameSite=Lax';
  res.append(
    'Set-Cookie',
    `${name}=${encodeURIComponent(value)}; Path=/api/auth; HttpOnly; ${sameSitePolicy}; Max-Age=${maxAgeSeconds}`
  );
}

function clearAuthCookie(res, req, name) {
  const secureEnv = isSecureCookieEnv(req);
  const sameSitePolicy = secureEnv ? 'SameSite=None; Secure' : 'SameSite=Lax';
  res.append(
    'Set-Cookie',
    `${name}=; Path=/api/auth; HttpOnly; ${sameSitePolicy}; Max-Age=0`
  );
}

function formatDeviceLabel(userAgent) {
  const ua = String(userAgent || '');
  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  let os = 'Desktop';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iOS/i.test(ua)) os = 'iOS';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} on ${os}`;
}

function maskEmail(email) {
  const parts = String(email || '').split('@');
  if (parts.length !== 2) return 'your email';
  const local = parts[0];
  const domain = parts[1];
  const visible = local.length <= 2 ? local[0] || '*' : `${local.slice(0, 2)}***`;
  return `${visible}@${domain}`;
}

function resolveSafeRedirectUrl(candidate) {
  const rawOrigins = [
    process.env.PUBLIC_APP_URL || '',
    ...(process.env.CORS_ORIGIN || 'http://localhost:5500').split(','),
  ];
  const allowedOrigins = [];
  for (const item of rawOrigins) {
    try {
      const origin = new URL(String(item || '').trim()).origin;
      if (origin && !allowedOrigins.includes(origin)) {
        allowedOrigins.push(origin);
      }
    } catch {
      // Ignore invalid origin entries
    }
  }
  if (!allowedOrigins.length) {
    allowedOrigins.push('http://localhost:5500');
  }

  if (typeof candidate === 'string' && candidate.trim()) {
    try {
      const parsed = new URL(candidate.trim());
      if (allowedOrigins.includes(parsed.origin)) {
        return parsed.origin + '/';
      }
    } catch {
      // Ignore malformed candidate and fall back to primary configured app origin
    }
  }
  return `${allowedOrigins[0]}/`;
}

let cachedGoogleEnabled = { value: null, checkedAt: 0 };

async function getGoogleProviderEnabled() {
  const now = Date.now();
  if (cachedGoogleEnabled.value !== null && now - cachedGoogleEnabled.checkedAt < 60000) {
    return cachedGoogleEnabled.value;
  }
  const rawUrl = String(process.env.SUPABASE_URL || '').trim();
  const apiKey = String(process.env.SUPABASE_PUBLISHABLE_KEY || '').trim();
  if (!rawUrl || !apiKey) return false;
  let baseUrl = '';
  try {
    baseUrl = new URL(rawUrl).origin;
  } catch {
    return false;
  }
  try {
    const r = await fetch(`${baseUrl}/auth/v1/settings`, {
      headers: { apikey: apiKey },
    });
    if (!r.ok) return false;
    const json = await r.json().catch(() => ({}));
    const enabled = Boolean(json?.external?.google);
    cachedGoogleEnabled = { value: enabled, checkedAt: now };
    return enabled;
  } catch {
    return false;
  }
}

/**
 * GET /api/auth/providers
 * Reports which external OAuth providers are currently enabled in Supabase Auth.
 */
async function getAuthProviders(req, res) {
  const google = await getGoogleProviderEnabled();
  return res.status(200).json({ google });
}

/**
 * POST /api/auth/signup
 * Registers a Property Seeker ('student') or Property Owner ('owner') via Supabase Auth.
 */
async function signup(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const { email, password, full_name, phone, role, emailRedirectTo } = req.body || {};

  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const cleanName = typeof full_name === 'string' ? full_name.trim() : '';
  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';
  const requestedRole = role === undefined ? 'student' : String(role).trim().toLowerCase();

  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  if (typeof password !== 'string' || password.length < 8) {
    return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
  }

  if (!cleanName || cleanName.length > 120) {
    return res.status(400).json({ error: 'Full name must be between 1 and 120 characters.' });
  }

  if (requestedRole === 'admin') {
    return res.status(403).json({
      error: 'Public registration cannot create administrator accounts.',
    });
  }

  if (!ALLOWED_SIGNUP_ROLES.includes(requestedRole)) {
    return res.status(400).json({
      error: "Public registration only supports 'student' or 'owner' roles.",
    });
  }

  const safeRedirect = resolveSafeRedirectUrl(emailRedirectTo);

  try {
    const authClient = createRequestClient();
    const { data, error } = await authClient.auth.signUp({
      email: cleanEmail,
      password,
      options: {
        emailRedirectTo: safeRedirect,
        data: {
          full_name: cleanName,
          phone: cleanPhone || null,
          role: requestedRole,
        },
      },
    });

    const isDuplicateMsg =
      error &&
      (error.message?.toLowerCase().includes('already registered') ||
        error.message?.toLowerCase().includes('already exists'));
    const isObfuscatedDuplicate =
      !error && data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0;

    if (isDuplicateMsg || isObfuscatedDuplicate) {
      // Generic response prevents account enumeration
      return res.status(201).json({
        message:
          'If this email is eligible for registration, a verification link has been sent. Please check your inbox.',
        requiresEmailConfirmation: true,
        access_token: null,
        refresh_token: null,
        expires_in: null,
        user: null,
      });
    }

    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to complete registration.' });
    }

    const session = data?.session || null;
    const isEmailConfirmed = Boolean(
      data?.user && (data.user.email_confirmed_at || data.user.confirmed_at)
    );

    if (!session || !isEmailConfirmed) {
      return res.status(201).json({
        message:
          'Account created. Please check your email and click the verification link before logging in.',
        requiresEmailConfirmation: true,
        access_token: null,
        refresh_token: null,
        expires_in: null,
        user: null,
      });
    }

    const userClient = createRequestClient(session.access_token);
    const { data: profileData } = await userClient
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at')
      .eq('id', data.user.id)
      .single();

    return res.status(201).json({
      message: 'Account created and signed in successfully.',
      requiresEmailConfirmation: false,
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      user: profileData
        ? { ...profileData, email_verified: true }
        : {
            id: data.user.id,
            email: data.user.email || cleanEmail,
            full_name: cleanName,
            phone: cleanPhone || null,
            role: requestedRole,
            email_verified: true,
          },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to complete registration.' });
  }
}

/**
 * POST /api/auth/login
 * Authenticates an existing verified user via Supabase Auth email/password.
 */
async function login(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const { email, password } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';

  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  const expectedRole = String(req.body?.expectedRole || '').trim().toLowerCase();
  if (expectedRole === 'admin' && cleanEmail !== ALLOWED_ADMIN_EMAIL) {
    return res.status(403).json({
      error: 'Administrator login is restricted to the authorized administrator account.',
    });
  }

  try {
    const authClient = createRequestClient();
    const { data, error } = await authClient.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      if (error.message?.toLowerCase().includes('email not confirmed')) {
        return res.status(403).json({
          error:
            'Please verify your email address before signing in. Check your inbox or resend the verification link.',
          code: 'EMAIL_NOT_VERIFIED',
        });
      }
      return res.status(401).json({
        error: 'Invalid email or password.',
      });
    }

    if (!data?.session?.access_token || !data?.user) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isEmailVerified = Boolean(data.user.email_confirmed_at || data.user.confirmed_at);
    if (!isEmailVerified) {
      return res.status(403).json({
        error:
          'Please verify your email address before signing in. Check your inbox or resend the verification link.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const userClient = createRequestClient(data.session.access_token);
    const { data: profile, error: profileError } = await userClient
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at')
      .eq('id', data.user.id)
      .single();

    if (profileError || !profile) {
      return res.status(403).json({
        error: 'Authenticated account has no associated profile.',
      });
    }

    if (profile.role === 'admin' && cleanEmail !== ALLOWED_ADMIN_EMAIL) {
      return res.status(403).json({
        error: 'Administrator login is restricted to the authorized administrator account.',
      });
    }

    return await completeDeviceTrustOrChallenge(req, res, {
      user: data.user,
      accessToken: data.session.access_token,
      refreshToken: data.session.refresh_token,
      expiresIn: data.session.expires_in,
      profile,
      cleanEmail,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to sign in.' });
  }
}

async function completeDeviceTrustOrChallenge(req, res, {
  user,
  accessToken,
  refreshToken = null,
  expiresIn = null,
  profile,
  cleanEmail,
}) {
  if (!supabaseService) {
    return res.status(503).json({
      error: 'Trusted-device verification service is not configured on the server.',
      code: 'TRUSTED_DEVICE_SERVICE_UNAVAILABLE',
    });
  }

  const cookies = parseCookies(req);
  const rawDeviceToken = cookies[TRUSTED_DEVICE_COOKIE] || '';
  let isTrustedDevice = false;

  if (rawDeviceToken && rawDeviceToken.length >= 24) {
    const { data: deviceId, error: deviceErr } = await supabaseService.rpc(
      'check_and_touch_trusted_device',
      {
        p_user_id: user.id,
        p_token_hash: sha256Hex(rawDeviceToken),
      }
    );
    if (!deviceErr && deviceId) {
      isTrustedDevice = true;
    }
  }

  if (isTrustedDevice) {
    return res.status(200).json({
      message: 'Login successful.',
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: expiresIn,
      trustedDevice: true,
      user: {
        ...profile,
        email_verified: true,
      },
    });
  }

  const challengeSecret = crypto.randomBytes(32).toString('base64url');
  const deviceLabel = formatDeviceLabel(req.headers['user-agent']);
  const { data: challengeId, error: challengeErr } = await supabaseService.rpc(
    'create_device_challenge',
    {
      p_user_id: user.id,
      p_challenge_hash: sha256Hex(challengeSecret),
      p_device_label: deviceLabel,
    }
  );

  if (challengeErr || !challengeId) {
    return res.status(500).json({
      error: 'Unable to initiate device verification challenge.',
    });
  }

  const safeRedirect = resolveSafeRedirectUrl(req.body?.emailRedirectTo);
  const otpClient = createRequestClient();
  const { error: otpErr } = await otpClient.auth.signInWithOtp({
    email: cleanEmail,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: `${safeRedirect}#device_verify=1`,
    },
  });

  if (otpErr) {
    const otpMsg = String(otpErr.message || '').toLowerCase();
    const isRateLimited = otpMsg.includes('rate limit') || otpErr.status === 429;
    return res.status(isRateLimited ? 429 : 502).json({
      error: isRateLimited
        ? 'Supabase email rate limit reached (free tier allows ~2 emails/hour without custom SMTP). Please wait or configure Custom SMTP in Supabase Auth Settings.'
        : 'Unable to send verification email right now. Please check Supabase email/SMTP settings.',
      code: 'OTP_DELIVERY_LIMITED',
    });
  }

  setAuthCookie(
    res,
    req,
    DEVICE_CHALLENGE_COOKIE,
    `${challengeId}.${challengeSecret}`,
    DEVICE_CHALLENGE_MAX_AGE
  );

  const otpIssuedAtMs = Date.now();
  const otpExpiresAt = new Date(otpIssuedAtMs + EFFECTIVE_OTP_TTL_SECONDS * 1000).toISOString();

  return res.status(202).json({
    requiresDeviceVerification: true,
    email: cleanEmail,
    role: profile.role,
    maskedEmail: maskEmail(cleanEmail),
    deviceLabel,
    otpIssuedAt: new Date(otpIssuedAtMs).toISOString(),
    otpExpiresAt,
    otpExpiresInSeconds: EFFECTIVE_OTP_TTL_SECONDS,
    resendCooldownSeconds: 30,
    message: 'New device detected. Enter the 6-digit verification code sent to your email to trust this browser.',
  });
}

/**
 * POST /api/auth/resend-verification
 * Requests a new Supabase signup confirmation email without revealing account existence.
 */
async function resendVerification(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const { email, emailRedirectTo } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const safeRedirect = resolveSafeRedirectUrl(emailRedirectTo);

  try {
    const authClient = createRequestClient();
    await authClient.auth.resend({
      type: 'signup',
      email: cleanEmail,
      options: { emailRedirectTo: safeRedirect },
    });
  } catch {
    // Intentionally swallow to prevent account enumeration
  }

  return res.status(200).json({
    message:
      'If an unverified account exists for this email address, a verification link has been sent.',
  });
}

/**
 * POST /api/auth/forgot-password
 * Triggers a Supabase password recovery email without revealing account existence.
 */
async function forgotPassword(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const { email, redirectTo } = req.body || {};
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const safeRedirect = resolveSafeRedirectUrl(redirectTo);

  try {
    const authClient = createRequestClient();
    await authClient.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo: safeRedirect,
    });
  } catch {
    // Intentionally swallow to prevent account enumeration
  }

  return res.status(200).json({
    message:
      'If an account exists for this email address, a password reset link has been sent.',
  });
}

/**
 * POST /api/auth/reset-password
 * Completes password reset using the Supabase recovery access_token/refresh_token.
 */
async function resetPassword(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const body = req.body || {};
  const authHeader = req.headers.authorization || '';
  const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const accessToken =
    typeof body.access_token === 'string' && body.access_token.trim()
      ? body.access_token.trim()
      : bearerToken;
  const refreshToken =
    typeof body.refresh_token === 'string' && body.refresh_token.trim()
      ? body.refresh_token.trim()
      : '';

  const password = typeof body.password === 'string' ? body.password : '';
  const confirmPassword =
    typeof body.confirm_password === 'string' ? body.confirm_password : '';

  if (!accessToken) {
    return res.status(401).json({
      error: 'Invalid or missing password recovery token. Please request a new reset link.',
    });
  }
  if (password.length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  if (password !== confirmPassword) {
    return res.status(400).json({ error: 'Passwords do not match.' });
  }

  try {
    const { data: userCheck, error: userErr } = await supabase.auth.getUser(accessToken);
    if (userErr || !userCheck?.user) {
      return res.status(401).json({
        error: 'This password reset link is invalid or has expired. Please request a new one.',
      });
    }

    // Ensure the Supabase-verified JWT was issued via a recovery flow (amr contains 'recovery')
    let isRecoveryToken = false;
    try {
      const payloadSegment = accessToken.split('.')[1];
      if (payloadSegment) {
        const claims = JSON.parse(Buffer.from(payloadSegment, 'base64url').toString('utf8'));
        if (Array.isArray(claims.amr)) {
          isRecoveryToken = claims.amr.some((entry) => entry?.method === 'recovery');
        }
      }
    } catch {
      isRecoveryToken = false;
    }

    if (!isRecoveryToken) {
      return res.status(401).json({
        error: 'Invalid password recovery token. Please use the reset link sent to your email.',
      });
    }

    if (!refreshToken) {
      return res.status(401).json({
        error: 'Incomplete password recovery session. Please open the full reset link from your email.',
      });
    }

    const recoveryClient = createRequestClient();
    const { error: sessionErr } = await recoveryClient.auth.setSession({
      access_token: accessToken,
      refresh_token: refreshToken,
    });

    if (sessionErr) {
      return res.status(401).json({
        error: 'This password reset link is invalid or has expired. Please request a new one.',
      });
    }

    const { error: updateErr } = await recoveryClient.auth.updateUser({ password });
    if (updateErr) {
      return res.status(400).json({
        error: updateErr.message || 'Unable to update password.',
      });
    }

    // Revoke all trusted devices on password reset and clear local device cookie
    try {
      await recoveryClient.rpc('revoke_all_my_trusted_devices');
    } catch {
      // Do not fail password reset if revocation RPC reports transient error
    }
    clearAuthCookie(res, req, TRUSTED_DEVICE_COOKIE);
    clearAuthCookie(res, req, DEVICE_CHALLENGE_COOKIE);

    return res.status(200).json({
      message: 'Password updated successfully. You can now sign in with your new password.',
    });
  } catch {
    return res.status(500).json({ error: 'Unable to reset password.' });
  }
}

/**
 * GET /api/auth/me
 * Returns the authenticated user's profile and authoritative database role.
 */
function getMe(req, res) {
  return res.status(200).json({
    user: req.user,
  });
}

/**
 * PATCH /api/auth/profile
 * Updates permitted profile fields (full_name, phone, and verified email change)
 * for the authenticated user. Rejects attempts to modify protected fields like role or id.
 */
async function updateProfile(req, res) {
  const body = req.body || {};
  if ('role' in body || 'id' in body || 'created_at' in body || 'updated_at' in body) {
    return res.status(403).json({
      error: 'You cannot modify protected account fields such as role or account ID.',
    });
  }

  const updates = {};
  if (body.full_name !== undefined) {
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : '';
    if (!fullName || fullName.length > 120) {
      return res.status(400).json({ error: 'Full name must be between 1 and 120 characters.' });
    }
    updates.full_name = fullName;
  }

  if (body.phone !== undefined) {
    if (body.phone === null || body.phone === '') {
      updates.phone = null;
    } else if (typeof body.phone === 'string') {
      const phone = body.phone.trim();
      if (phone.length > 30) {
        return res.status(400).json({ error: 'Phone number must be 30 characters or fewer.' });
      }
      updates.phone = phone;
    } else {
      return res.status(400).json({ error: 'Phone number must be a string.' });
    }
  }

  let emailVerificationPending = false;
  let pendingEmailAddress = null;
  if (body.email !== undefined) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email || !EMAIL_REGEX.test(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (email !== String(req.user.email || '').toLowerCase()) {
      const safeRedirect = resolveSafeRedirectUrl(body.emailRedirectTo);
      const userAccessToken = req.accessToken
        || (typeof req.headers?.authorization === 'string'
          ? req.headers.authorization.replace(/^Bearer\s+/i, '').trim()
          : '');
      const supabaseApiKey = (process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '').trim();
      let supabaseOrigin = '';
      try {
        supabaseOrigin = new URL(process.env.SUPABASE_URL || '').origin;
      } catch {
        supabaseOrigin = '';
      }
      if (!userAccessToken || !supabaseOrigin || !supabaseApiKey) {
        return res.status(401).json({ error: 'Valid user session is required to change email.' });
      }

      const authRes = await fetch(
        `${supabaseOrigin}/auth/v1/user?redirect_to=${encodeURIComponent(safeRedirect)}`,
        {
          method: 'PUT',
          headers: {
            apikey: supabaseApiKey,
            Authorization: `Bearer ${userAccessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ email }),
        }
      );
      const authPayload = await authRes.json().catch(() => ({}));
      if (!authRes.ok) {
        const errMsg = authPayload.msg
          || authPayload.error_description
          || authPayload.message
          || authPayload.error
          || 'Unable to initiate email update.';
        return res.status(authRes.status >= 400 && authRes.status < 500 ? authRes.status : 400).json({
          error: errMsg,
        });
      }
      emailVerificationPending = true;
      pendingEmailAddress = email;
    }
  }

  if (Object.keys(updates).length === 0 && !emailVerificationPending) {
    return res.status(400).json({ error: 'No valid profile fields provided to update.' });
  }

  try {
    let updatedProfile = req.user;
    if (Object.keys(updates).length > 0) {
      const { data, error } = await req.supabase
        .from('profiles')
        .update(updates)
        .eq('id', req.user.id)
        .select('id, full_name, email, phone, role, created_at, updated_at')
        .single();

      if (error || !data) {
        return res.status(400).json({
          error: error?.message || 'Failed to update profile.',
        });
      }
      updatedProfile = { ...data, email_verified: true };
    }

    return res.status(200).json({
      message: emailVerificationPending
        ? `Profile saved. Please confirm the verification link sent to ${pendingEmailAddress}; your current verified email remains active until confirmed.`
        : 'Profile updated successfully.',
      emailVerificationPending,
      pendingEmail: pendingEmailAddress,
      user: updatedProfile,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to update profile.' });
  }
}

/**
 * POST /api/auth/verify-device
 * Completes new-device verification using BOTH the HttpOnly b4u_dc challenge cookie
 * and Supabase OTP proof (email-link access_token OR 6-digit OTP code).
 */
async function verifyDevice(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }
  if (!supabaseService) {
    return res.status(503).json({ error: 'Trusted-device verification service is not configured on the server.' });
  }

  const cookies = parseCookies(req);
  const rawChallenge = cookies[DEVICE_CHALLENGE_COOKIE] || '';
  const dotIdx = rawChallenge.indexOf('.');
  const challengeId = dotIdx > 0 ? rawChallenge.slice(0, dotIdx).trim() : '';
  const challengeSecret = dotIdx > 0 ? rawChallenge.slice(dotIdx + 1).trim() : '';

  if (!UUID_REGEX.test(challengeId) || challengeSecret.length < 24) {
    return res.status(401).json({
      error: 'Device verification session is missing or expired. Please sign in again.',
      code: 'DEVICE_CHALLENGE_MISSING',
    });
  }

  const body = req.body || {};
  const otpAccessToken = typeof body.otp_access_token === 'string' ? body.otp_access_token.trim() : '';
  const cleanEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const otpCode = typeof body.otp_code === 'string' ? body.otp_code.trim() : '';

  try {
    let verifiedUser = null;
    let sessionAccessToken = '';
    let sessionRefreshToken = null;
    let sessionExpiresIn = null;

    if (otpAccessToken) {
      const { data: userData, error: userErr } = await supabase.auth.getUser(otpAccessToken);
      if (userErr || !userData?.user) {
        return res.status(401).json({
          error: 'Verification link is invalid or has expired. Please request a new one.',
          code: 'OTP_INVALID_OR_EXPIRED',
        });
      }
      verifiedUser = userData.user;
      sessionAccessToken = otpAccessToken;
    } else if (cleanEmail && EMAIL_REGEX.test(cleanEmail) && /^\d{6,8}$/.test(otpCode)) {
      const otpClient = createRequestClient();
      const { data: otpData, error: otpErr } = await otpClient.auth.verifyOtp({
        email: cleanEmail,
        token: otpCode,
        type: 'email',
      });
      if (otpErr || !otpData?.user || !otpData?.session?.access_token) {
        return res.status(401).json({
          error: 'Invalid or expired 6-digit verification code.',
          code: 'OTP_INVALID_OR_EXPIRED',
        });
      }
      verifiedUser = otpData.user;
      sessionAccessToken = otpData.session.access_token;
      sessionRefreshToken = otpData.session.refresh_token || null;
      sessionExpiresIn = otpData.session.expires_in || null;
    } else {
      return res.status(400).json({
        error: 'Provide either the 6-digit verification code or open the verification link from your email.',
      });
    }

    const isEmailVerified = Boolean(verifiedUser.email_confirmed_at || verifiedUser.confirmed_at);
    if (!isEmailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address before trusting this device.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const newDeviceToken = crypto.randomBytes(32).toString('base64url');
    const deviceLabel = formatDeviceLabel(req.headers['user-agent']);

    const { data: trustedDeviceId, error: consumeErr } = await supabaseService.rpc(
      'consume_challenge_and_trust_device',
      {
        p_user_id: verifiedUser.id,
        p_challenge_id: challengeId,
        p_challenge_hash: sha256Hex(challengeSecret),
        p_new_token_hash: sha256Hex(newDeviceToken),
        p_device_label: deviceLabel,
      }
    );

    if (consumeErr || !trustedDeviceId) {
      return res.status(401).json({
        error: 'Device verification challenge is invalid, expired, or already used. Please sign in again.',
        code: 'DEVICE_CHALLENGE_FAILED',
      });
    }

    const userClient = createRequestClient(sessionAccessToken);
    const { data: profile, error: profileErr } = await userClient
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at')
      .eq('id', verifiedUser.id)
      .single();

    if (profileErr || !profile) {
      return res.status(403).json({ error: 'Authenticated account has no associated profile.' });
    }

    if (
      profile.role === 'admin' &&
      String(verifiedUser.email || profile.email || '').trim().toLowerCase() !== ALLOWED_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error: 'Administrator login is restricted to the authorized administrator account.',
      });
    }

    setAuthCookie(res, req, TRUSTED_DEVICE_COOKIE, newDeviceToken, TRUSTED_DEVICE_MAX_AGE);
    clearAuthCookie(res, req, DEVICE_CHALLENGE_COOKIE);

    return res.status(200).json({
      message: 'Device verified and trusted for 7 days.',
      access_token: sessionAccessToken,
      refresh_token: sessionRefreshToken,
      expires_in: sessionExpiresIn,
      trustedDevice: true,
      user: {
        ...profile,
        email_verified: true,
      },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to complete device verification.' });
  }
}

/**
 * POST /api/auth/resend-device-otp
 * Re-sends the Supabase OTP/email link for an active b4u_dc challenge cookie.
 */
async function resendDeviceOtp(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const cookies = parseCookies(req);
  const rawChallenge = cookies[DEVICE_CHALLENGE_COOKIE] || '';
  const dotIdx = rawChallenge.indexOf('.');
  const challengeId = dotIdx > 0 ? rawChallenge.slice(0, dotIdx).trim() : '';
  const challengeSecret = dotIdx > 0 ? rawChallenge.slice(dotIdx + 1).trim() : '';

  if (!UUID_REGEX.test(challengeId) || challengeSecret.length < 24) {
    return res.status(401).json({
      error: 'Device verification session expired. Please sign in again.',
    });
  }

  const cleanEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
    return res.status(400).json({ error: 'Please provide a valid email address.' });
  }

  const safeRedirect = resolveSafeRedirectUrl(req.body?.emailRedirectTo);
  try {
    const otpClient = createRequestClient();
    const { error: otpErr } = await otpClient.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: false,
        emailRedirectTo: `${safeRedirect}#device_verify=1`,
      },
    });
    if (otpErr) {
      const otpMsg = String(otpErr.message || '').toLowerCase();
      const isRateLimited = otpMsg.includes('rate limit') || otpErr.status === 429;
      return res.status(isRateLimited ? 429 : 502).json({
        error: isRateLimited
          ? 'Email rate limit reached. Please wait a moment before requesting another verification code.'
          : 'Unable to send a new verification code right now. Please try again shortly.',
        code: 'OTP_DELIVERY_LIMITED',
      });
    }
  } catch {
    return res.status(502).json({
      error: 'Unable to send a new verification code right now. Please try again shortly.',
      code: 'OTP_DELIVERY_LIMITED',
    });
  }

  const otpIssuedAtMs = Date.now();
  const otpExpiresAt = new Date(otpIssuedAtMs + EFFECTIVE_OTP_TTL_SECONDS * 1000).toISOString();

  return res.status(200).json({
    message: 'A new 6-digit verification code has been sent to your email.',
    otpIssuedAt: new Date(otpIssuedAtMs).toISOString(),
    otpExpiresAt,
    otpExpiresInSeconds: EFFECTIVE_OTP_TTL_SECONDS,
    resendCooldownSeconds: 30,
  });
}

/**
 * GET /api/auth/devices
 * Lists the authenticated user's trusted devices (non-secret metadata only).
 */
async function listTrustedDevices(req, res) {
  try {
    const { data, error } = await req.supabase.rpc('list_my_trusted_devices');
    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to load trusted devices.' });
    }
    return res.status(200).json({ devices: Array.isArray(data) ? data : [] });
  } catch {
    return res.status(500).json({ error: 'Unable to load trusted devices.' });
  }
}

/**
 * POST /api/auth/devices/:id/revoke
 */
async function revokeTrustedDevice(req, res) {
  const { id } = req.params;
  if (!UUID_REGEX.test(String(id || ''))) {
    return res.status(400).json({ error: 'Invalid device ID format.' });
  }

  try {
    const { data, error } = await req.supabase.rpc('revoke_my_trusted_device', {
      p_device_id: id,
    });
    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to revoke device.' });
    }
    if (!data) {
      return res.status(404).json({ error: 'Trusted device not found or already revoked.' });
    }
    return res.status(200).json({ message: 'Trusted device revoked.' });
  } catch {
    return res.status(500).json({ error: 'Unable to revoke device.' });
  }
}

/**
 * POST /api/auth/devices/revoke-all
 */
async function revokeAllTrustedDevices(req, res) {
  try {
    const { data, error } = await req.supabase.rpc('revoke_all_my_trusted_devices');
    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to revoke trusted devices.' });
    }
    clearAuthCookie(res, req, TRUSTED_DEVICE_COOKIE);
    return res.status(200).json({
      message: 'All trusted devices have been revoked.',
      revokedCount: Number(data || 0),
    });
  } catch {
    return res.status(500).json({ error: 'Unable to revoke trusted devices.' });
  }
}

/**
 * POST /api/auth/oauth/google
 * Generates a Supabase Google OAuth URL for Property Seeker ('student') or Owner ('owner').
 * Never allows Admin OAuth signup/login.
 */
async function startGoogleOAuth(req, res) {
  if (!isSupabaseConfigured) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const requestedRole = String(req.body?.role || 'student').trim().toLowerCase();
  if (requestedRole === 'admin') {
    return res.status(403).json({
      error: 'Administrator accounts cannot sign in with Google. Use the Admin Portal.',
    });
  }
  if (!ALLOWED_SIGNUP_ROLES.includes(requestedRole)) {
    return res.status(400).json({
      error: "Google Sign-In only supports 'student' or 'owner' flows.",
    });
  }

  const googleEnabled = await getGoogleProviderEnabled();
  if (!googleEnabled) {
    return res.status(503).json({
      error: 'Google Sign-In is not enabled in Supabase Authentication yet.',
      code: 'PROVIDER_DISABLED',
    });
  }

  const safeRedirect = resolveSafeRedirectUrl(req.body?.redirectTo);
  const redirectWithContext = `${safeRedirect}?oauth_flow=google&intended_role=${encodeURIComponent(requestedRole)}`;

  try {
    const authClient = createRequestClient();
    const { data, error } = await authClient.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectWithContext,
        skipBrowserRedirect: true,
      },
    });

    if (error || !data?.url) {
      return res.status(400).json({
        error: error?.message || 'Google Sign-In is not enabled in Supabase Authentication yet.',
      });
    }

    return res.status(200).json({ url: data.url });
  } catch {
    return res.status(500).json({ error: 'Unable to initiate Google Sign-In.' });
  }
}

/**
 * POST /api/auth/oauth/complete
 * Validates the Supabase Google OAuth token server-side, enforces strict role & Admin blocks,
 * and enforces the Trusted-Device verification gate before completing login.
 */
async function completeGoogleOAuth(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Authentication service is not configured.' });
  }

  const body = req.body || {};
  const accessToken = typeof body.access_token === 'string' ? body.access_token.trim() : '';
  const refreshToken = typeof body.refresh_token === 'string' ? body.refresh_token.trim() : null;
  const intendedRole = String(body.intended_role || 'student').trim().toLowerCase();

  if (!accessToken) {
    return res.status(401).json({ error: 'Missing Google OAuth session token.' });
  }
  if (intendedRole === 'admin' || !ALLOWED_SIGNUP_ROLES.includes(intendedRole)) {
    return res.status(403).json({
      error: 'Google Sign-In is only permitted for Property Seeker or Property Owner accounts.',
    });
  }

  try {
    const { data: userData, error: userErr } = await supabase.auth.getUser(accessToken);
    if (userErr || !userData?.user) {
      return res.status(401).json({ error: 'Invalid or expired Google Sign-In session.' });
    }

    const user = userData.user;
    const isEmailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
    if (!isEmailVerified) {
      return res.status(403).json({
        error: 'Please verify your email address before signing in.',
        code: 'EMAIL_NOT_VERIFIED',
      });
    }

    const userClient = createRequestClient(accessToken);
    const { data: profile, error: profileErr } = await userClient
      .from('profiles')
      .select('id, full_name, email, phone, role, created_at')
      .eq('id', user.id)
      .single();

    if (profileErr || !profile) {
      return res.status(403).json({ error: 'Authenticated account has no associated profile.' });
    }

    if (
      profile.role === 'admin' &&
      String(verifiedUser.email || profile.email || '').trim().toLowerCase() !== ALLOWED_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error: 'Administrator login is restricted to the authorized administrator account.',
      });
    }

    if (profile.role === 'admin') {
      return res.status(403).json({
        error: 'Administrator accounts must sign in using the Admin Portal.',
      });
    }

    // Never auto-grant Owner privileges; enforce exact role match
    if (profile.role !== intendedRole) {
      return res.status(403).json({
        error:
          intendedRole === 'owner'
            ? 'New Google accounts default to Property Seeker. Please use a registered Property Owner account or sign up as an Owner with email.'
            : 'Unable to sign in with the selected account type.',
      });
    }

    return await completeDeviceTrustOrChallenge(req, res, {
      user,
      accessToken,
      refreshToken,
      expiresIn: null,
      profile,
      cleanEmail: String(user.email || profile.email || '').toLowerCase(),
    });
  } catch {
    return res.status(500).json({ error: 'Unable to complete Google Sign-In.' });
  }
}

module.exports = {
  signup,
  login,
  getAuthProviders,
  startGoogleOAuth,
  completeGoogleOAuth,
  verifyDevice,
  resendDeviceOtp,
  listTrustedDevices,
  revokeTrustedDevice,
  revokeAllTrustedDevices,
  resendVerification,
  forgotPassword,
  resetPassword,
  getMe,
  updateProfile,
};
