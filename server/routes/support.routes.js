const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { requireRole } = require('../middleware/roleGuard');
const {
  listMySupportTickets,
  createSupportTicket,
  getSupportTicketDetail,
  addSupportReply,
} = require('../controllers/support.controller');

const router = express.Router();

router.use(requireAuth);

router.get('/mine', requireRole('student', 'owner'), listMySupportTickets);
router.post('/', requireRole('student', 'owner'), createSupportTicket);
router.get('/:id', getSupportTicketDetail);
router.post('/:id/replies', addSupportReply);

module.exports = router;
