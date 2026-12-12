const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const {
  getAiStatus,
  handleAiChat,
  generateAdminListingDescription,
} = require('../controllers/ai.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/status', getAiStatus);
router.post('/chat', handleAiChat);
router.post('/listing-description', requireRole('admin'), generateAdminListingDescription);

module.exports = router;
