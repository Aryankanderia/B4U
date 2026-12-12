const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const {
  getOwnerOverview,
  listOwnerEnquiries,
  replyToOwnerEnquiry,
  updatePropertyAvailability,
} = require('../controllers/owner.controller');

const router = express.Router();

router.use(requireAuth, requireRole('owner'));

router.get('/overview', getOwnerOverview);
router.get('/enquiries', listOwnerEnquiries);
router.patch('/enquiries/:id/reply', replyToOwnerEnquiry);
router.patch('/properties/:id/availability', updatePropertyAvailability);

module.exports = router;
