const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireDeveloper } = require('../middleware/developerGuard');
const {
  getDeveloperAccess,
  getDeveloperOverview,
  listDeveloperUsers,
} = require('../controllers/developer.controller');

const router = express.Router();

// Enforce authenticated Supabase user + authoritative admin role + authorized owner UUID on all routes
router.use(requireAuth, requireDeveloper);

router.get('/access', getDeveloperAccess);
router.get('/overview', getDeveloperOverview);
router.get('/users', listDeveloperUsers);

module.exports = router;
