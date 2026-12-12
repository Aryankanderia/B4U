const { isValidUuid } = require('../validators/property.validator');

const ALLOWED_CATEGORIES = new Set(['general', 'account', 'listing', 'bug', 'feedback']);
const ALLOWED_ADMIN_STATUSES = new Set(['open', 'replied', 'resolved']);

/**
 * GET /api/support/mine
 * Lists support tickets (and their reply history) submitted by the authenticated Seeker or Owner.
 */
async function listMySupportTickets(req, res) {
  try {
    const { data: tickets, error } = await req.supabase
      .from('support_messages')
      .select(
        `id, sender_id, sender_role, sender_name, sender_email, sender_phone, category, subject, message, status, created_at, updated_at,
         support_replies (id, ticket_id, author_id, author_role, author_name, message, created_at)`
      )
      .eq('sender_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load your support tickets.' });
    }

    const formatted = (tickets || []).map((t) => ({
      ...t,
      replies: Array.isArray(t.support_replies)
        ? [...t.support_replies].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          )
        : [],
    }));

    return res.status(200).json({ tickets: formatted });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch support tickets.' });
  }
}

/**
 * POST /api/support
 * Creates a persistent support ticket for the authenticated Property Seeker or Property Owner.
 * Sender identity is bound server-side and reinforced by trg_support_messages_bind_sender.
 */
async function createSupportTicket(req, res) {
  const body = req.body || {};
  const category =
    typeof body.category === 'string' && ALLOWED_CATEGORIES.has(body.category.trim().toLowerCase())
      ? body.category.trim().toLowerCase()
      : 'general';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  const message = typeof body.message === 'string' ? body.message.trim() : '';

  if (subject.length < 3 || subject.length > 160) {
    return res.status(400).json({ error: 'Subject must be between 3 and 160 characters.' });
  }
  if (message.length < 5 || message.length > 3000) {
    return res.status(400).json({ error: 'Message must be between 5 and 3000 characters.' });
  }

  try {
    const { data, error } = await req.supabase
      .from('support_messages')
      .insert({
        sender_id: req.user.id,
        sender_role: req.user.role,
        sender_name: req.user.full_name,
        sender_email: req.user.email,
        sender_phone: req.user.phone || null,
        category,
        subject,
        message,
      })
      .select(
        'id, sender_id, sender_role, sender_name, sender_email, sender_phone, category, subject, message, status, created_at, updated_at'
      )
      .single();

    if (error || !data) {
      return res.status(400).json({ error: error?.message || 'Failed to submit support ticket.' });
    }

    return res.status(201).json({
      message: 'Support ticket submitted successfully.',
      ticket: { ...data, replies: [] },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to submit support ticket.' });
  }
}

/**
 * GET /api/support/:id
 * Returns a single support ticket and its full append-only reply history (participant or Admin only).
 */
async function getSupportTicketDetail(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid ticket ID format.' });
  }

  try {
    const { data: ticket, error } = await req.supabase
      .from('support_messages')
      .select(
        `id, sender_id, sender_role, sender_name, sender_email, sender_phone, category, subject, message, status, created_at, updated_at,
         support_replies (id, ticket_id, author_id, author_role, author_name, message, created_at)`
      )
      .eq('id', id)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to load support ticket.' });
    }
    if (!ticket) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    const replies = Array.isArray(ticket.support_replies)
      ? [...ticket.support_replies].sort(
          (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
        )
      : [];

    return res.status(200).json({
      ticket: { ...ticket, replies },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch support ticket.' });
  }
}

/**
 * POST /api/support/:id/replies
 * Appends a reply to support_replies (ticket owner follow-up or Admin reply).
 */
async function addSupportReply(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid ticket ID format.' });
  }

  const rawMsg = typeof req.body?.message === 'string'
    ? req.body.message
    : (typeof req.body?.reply_text === 'string' ? req.body.reply_text : '');
  const message = rawMsg.trim();
  if (message.length < 2 || message.length > 3000) {
    return res.status(400).json({ error: 'Reply must be between 2 and 3000 characters.' });
  }

  try {
    const { data: reply, error } = await req.supabase
      .from('support_replies')
      .insert({
        ticket_id: id,
        author_id: req.user.id,
        author_role: req.user.role,
        author_name: req.user.full_name,
        message,
      })
      .select('id, ticket_id, author_id, author_role, author_name, message, created_at')
      .single();

    if (error || !reply) {
      const msg = error?.message || 'Failed to post reply.';
      const status = msg.toLowerCase().includes('not found')
        ? 404
        : msg.toLowerCase().includes('only post follow-up') || msg.toLowerCase().includes('row-level security')
          ? 403
          : 400;
      return res.status(status).json({ error: msg });
    }

    return res.status(201).json({
      message: 'Reply posted successfully.',
      reply,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to post reply.' });
  }
}

/**
 * GET /api/admin/support
 * Lists all support tickets and reply histories for Admin/Developer review.
 */
async function listAdminSupportTickets(req, res) {
  try {
    const statusFilter = String(req.query?.status || 'all').trim().toLowerCase();
    let query = req.supabase
      .from('support_messages')
      .select(
        `id, sender_id, sender_role, sender_name, sender_email, sender_phone, category, subject, message, status, created_at, updated_at,
         support_replies (id, ticket_id, author_id, author_role, author_name, message, created_at)`
      )
      .order('updated_at', { ascending: false });

    if (statusFilter !== 'all' && ALLOWED_ADMIN_STATUSES.has(statusFilter)) {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ error: 'Failed to load support tickets.' });
    }

    const tickets = (data || []).map((t) => ({
      ...t,
      replies: Array.isArray(t.support_replies)
        ? [...t.support_replies].sort(
            (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
          )
        : [],
    }));

    return res.status(200).json({ tickets });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch support tickets.' });
  }
}

/**
 * PATCH /api/admin/support/:id/status
 * Updates a support ticket status ('open', 'replied', 'resolved') without touching reply history.
 */
async function updateAdminSupportStatus(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid ticket ID format.' });
  }

  const nextStatus = typeof req.body?.status === 'string' ? req.body.status.trim().toLowerCase() : '';
  if (!ALLOWED_ADMIN_STATUSES.has(nextStatus)) {
    return res.status(400).json({ error: 'Status must be one of: open, replied, resolved.' });
  }

  try {
    const { data, error } = await req.supabase
      .from('support_messages')
      .update({ status: nextStatus })
      .eq('id', id)
      .select('id, status, updated_at')
      .maybeSingle();

    if (error) {
      return res.status(400).json({ error: error.message || 'Failed to update ticket status.' });
    }
    if (!data) {
      return res.status(404).json({ error: 'Support ticket not found.' });
    }

    return res.status(200).json({
      message: `Support ticket marked ${nextStatus}.`,
      ticket: data,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to update support ticket status.' });
  }
}

module.exports = {
  listMySupportTickets,
  createSupportTicket,
  getSupportTicketDetail,
  addSupportReply,
  listAdminSupportTickets,
  updateAdminSupportStatus,
};
