const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const {
  getAdminOverview,
  listAdminProperties,
  listModerationHistory,
  moderateProperty,
} = require('../controllers/adminProperties.controller');
const {
  listAdminSupportTickets,
  updateAdminSupportStatus,
} = require('../controllers/support.controller');

const router = express.Router();

router.use(requireAuth, requireRole('admin'));

router.get('/overview', getAdminOverview);
router.get('/properties', listAdminProperties);
router.get('/moderation-history', listModerationHistory);
router.post('/properties/:id/moderation', moderateProperty);
router.get('/support', listAdminSupportTickets);
router.patch('/support/:id/status', updateAdminSupportStatus);

module.exports = router;
