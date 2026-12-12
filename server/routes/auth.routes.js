const express = require('express');
const {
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
} = require('../controllers/auth.controller');
const { requireAuth } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const signupLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxRequests: 25, keyPrefix: 'signup' });
const loginLimiter = createRateLimiter({ windowMs: 5 * 60 * 1000, maxRequests: 30, keyPrefix: 'login' });
const deviceVerifyLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'device-verify',
  message: 'Too many device verification attempts. Please wait a few minutes and try again.',
});
const emailActionLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'email-action',
  message: 'Too many email requests. Please wait a few minutes before trying again.',
});
const resetLimiter = createRateLimiter({ windowMs: 10 * 60 * 1000, maxRequests: 15, keyPrefix: 'reset' });

router.get('/providers', getAuthProviders);
router.post('/signup', signupLimiter, signup);
router.post('/login', loginLimiter, login);
router.post('/oauth/google', loginLimiter, startGoogleOAuth);
router.post('/oauth/complete', deviceVerifyLimiter, completeGoogleOAuth);
router.post('/verify-device', deviceVerifyLimiter, verifyDevice);
router.post('/resend-device-otp', emailActionLimiter, resendDeviceOtp);
router.post('/resend-verification', emailActionLimiter, resendVerification);
router.post('/forgot-password', emailActionLimiter, forgotPassword);
router.post('/reset-password', resetLimiter, resetPassword);
router.get('/me', requireAuth, getMe);
router.patch('/profile', requireAuth, updateProfile);
router.get('/devices', requireAuth, listTrustedDevices);
router.post('/devices/revoke-all', requireAuth, revokeAllTrustedDevices);
router.post('/devices/:id/revoke', requireAuth, revokeTrustedDevice);

module.exports = router;
