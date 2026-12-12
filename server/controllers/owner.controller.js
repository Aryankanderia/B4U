const { isValidUuid } = require('../validators/property.validator');
const { PROPERTY_SELECT, formatProperty } = require('./properties.controller');
const { attachSignedUrlsToProperties } = require('../utils/signedUrls');

const ALLOWED_REPLY_STATUSES = new Set(['replied', 'resolved']);
const ALLOWED_VISIT_STATUSES = new Set(['accepted', 'rejected', 'resolved']);

function buildOwnerActivity(propertiesRows, approvalsRows, enquiriesRows) {
  const events = [];
  const propNameMap = new Map((propertiesRows || []).map((p) => [p.id, p.name]));

  for (const prop of propertiesRows || []) {
    events.push({
      id: `prop-sub-${prop.id}`,
      type: 'property_submitted',
      title: `Submitted "${prop.name}"`,
      detail: `Status: ${prop.approval_status} · ${prop.is_archived ? 'Archived' : prop.is_available ? 'Available' : 'Unavailable'}`,
      timestamp: prop.created_at,
    });
    if (prop.archived_at) {
      events.push({
        id: `prop-arch-${prop.id}`,
        type: 'property_archived',
        title: `Archived "${prop.name}"`,
        detail: 'Listing marked archived and unavailable',
        timestamp: prop.archived_at,
      });
    }
  }

  for (const app of approvalsRows || []) {
    const pName = propNameMap.get(app.property_id) || 'your listing';
    events.push({
      id: `app-${app.id}`,
      type: `moderation_${app.action}`,
      title: `Listing "${pName}" marked ${app.action}`,
      detail: app.reason ? `Reason: ${app.reason}` : `Admin moderation action: ${app.action}`,
      timestamp: app.created_at,
    });
  }

  for (const enq of enquiriesRows || []) {
    const pName = enq.properties?.name || propNameMap.get(enq.property_id) || 'your listing';
    const typeLabel = enq.enquiry_type === 'visit' ? 'Visit Request' : 'Enquiry';
    events.push({
      id: `enq-in-${enq.id}`,
      type: 'enquiry_received',
      title: `New ${typeLabel} from ${enq.sender_name} (${pName})`,
      detail: enq.message,
      timestamp: enq.created_at,
    });
    if (enq.owner_reply && enq.replied_at) {
      events.push({
        id: `enq-rep-${enq.id}`,
        type: 'enquiry_replied',
        title: `You replied to ${enq.sender_name} (${pName})`,
        detail: enq.owner_reply,
        timestamp: enq.replied_at,
      });
    }
  }

  return events
    .filter((ev) => ev.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 25);
}

/**
 * GET /api/owner/overview
 */
async function getOwnerOverview(req, res) {
  try {
    const [propsRes, enqsRes] = await Promise.all([
      req.supabase
        .from('properties')
        .select('id, name, approval_status, is_verified, is_available, is_archived, created_at, updated_at, archived_at')
        .eq('owner_id', req.user.id)
        .order('created_at', { ascending: false }),
      req.supabase
        .from('enquiries')
        .select(
          `id, property_id, enquiry_type, sender_name, sender_email, sender_phone, visit_date, visit_time, message, owner_reply, replied_at, status, created_at,
           properties (id, name, location, type, price)`
        )
        .eq('owner_id', req.user.id)
        .order('created_at', { ascending: false }),
    ]);

    if (propsRes.error || enqsRes.error) {
      return res.status(500).json({ error: 'Failed to load owner dashboard overview.' });
    }

    const props = propsRes.data || [];
    const enqs = enqsRes.data || [];

    const propIds = props.map((p) => p.id);
    let approvals = [];
    if (propIds.length > 0) {
      const { data: appData } = await req.supabase
        .from('property_approvals')
        .select('id, property_id, action, reason, created_at')
        .in('property_id', propIds)
        .order('created_at', { ascending: false });
      approvals = appData || [];
    }

    const respondedEnquiries = enqs.filter(
      (e) =>
        e.status === 'replied' ||
        e.status === 'accepted' ||
        e.status === 'rejected' ||
        e.status === 'resolved' ||
        Boolean(e.owner_reply)
    ).length;

    const stats = {
      totalProperties: props.length,
      approvedCount: props.filter((p) => p.approval_status === 'approved').length,
      pendingCount: props.filter((p) => p.approval_status === 'pending').length,
      rejectedCount: props.filter((p) => p.approval_status === 'rejected').length,
      verifiedCount: props.filter((p) => Boolean(p.is_verified)).length,
      availableCount: props.filter((p) => Boolean(p.is_available) && !p.is_archived).length,
      unavailableCount: props.filter((p) => !p.is_available || Boolean(p.is_archived)).length,
      totalEnquiries: enqs.length,
      pendingEnquiries: enqs.length - respondedEnquiries,
      respondedEnquiries,
    };

    return res.status(200).json({
      stats,
      recentEnquiries: enqs.slice(0, 5),
      activity: buildOwnerActivity(props, approvals, enqs),
      activityNote:
        'Activity is generated from your submitted properties, admin moderation updates, and enquiries received.',
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load owner overview.' });
  }
}

/**
 * GET /api/owner/enquiries
 */
async function listOwnerEnquiries(req, res) {
  try {
    const statusFilter = String(req.query?.status || 'all').trim().toLowerCase();

    const { data, error } = await req.supabase
      .from('enquiries')
      .select(
        `id, property_id, enquiry_type, sender_name, sender_email, sender_phone, visit_date, visit_time, message, owner_reply, replied_at, status, created_at,
         properties (id, name, location, type, price)`
      )
      .eq('owner_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load enquiries.' });
    }

    let rows = data || [];
    if (statusFilter === 'pending') {
      rows = rows.filter((e) => e.status === 'new');
    } else if (statusFilter === 'responded') {
      rows = rows.filter(
        (e) =>
          e.status === 'replied' ||
          e.status === 'accepted' ||
          e.status === 'rejected' ||
          e.status === 'resolved' ||
          Boolean(e.owner_reply)
      );
    }

    return res.status(200).json({ enquiries: rows });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch owner enquiries.' });
  }
}

/**
 * PATCH /api/owner/enquiries/:id/reply
 */
async function replyToOwnerEnquiry(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid enquiry ID format.' });
  }

  const body = req.body || {};
  const replyText = typeof body.owner_reply === 'string' ? body.owner_reply.trim() : '';
  const requestedStatus = typeof body.status === 'string' ? body.status.trim().toLowerCase() : '';

  try {
    const { data: existing, error: findErr } = await req.supabase
      .from('enquiries')
      .select('id, owner_id, enquiry_type, status, owner_reply')
      .eq('id', id)
      .maybeSingle();

    if (findErr) {
      return res.status(500).json({ error: 'Failed to verify enquiry ownership.' });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Enquiry not found.' });
    }
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'You do not have permission to respond to this enquiry.' });
    }

    const isVisit = existing.enquiry_type === 'visit';
    if (isVisit) {
      if (!ALLOWED_VISIT_STATUSES.has(requestedStatus)) {
        return res.status(400).json({
          error: 'Visit requests must be updated to accepted, rejected, or resolved.',
        });
      }
      if (replyText && (replyText.length < 2 || replyText.length > 2000)) {
        return res.status(400).json({ error: 'Optional note must be between 2 and 2000 characters.' });
      }
    } else {
      if (replyText.length < 2 || replyText.length > 2000) {
        return res.status(400).json({ error: 'Reply must be between 2 and 2000 characters.' });
      }
    }

    const nextStatus = isVisit
      ? requestedStatus
      : ALLOWED_REPLY_STATUSES.has(requestedStatus)
        ? requestedStatus
        : 'replied';

    const updatePayload = { status: nextStatus };
    if (replyText) {
      updatePayload.owner_reply = replyText;
    }

    const { data: updated, error: updErr } = await req.supabase
      .from('enquiries')
      .update(updatePayload)
      .eq('id', id)
      .select(
        `id, property_id, enquiry_type, sender_name, sender_email, sender_phone, visit_date, visit_time, message, owner_reply, replied_at, status, created_at,
         properties (id, name, location, type, price)`
      )
      .single();

    if (updErr || !updated) {
      return res.status(400).json({ error: updErr?.message || 'Failed to save enquiry reply.' });
    }

    return res.status(200).json({
      message: 'Reply sent successfully.',
      enquiry: updated,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to send enquiry reply.' });
  }
}

/**
 * PATCH /api/owner/properties/:id/availability
 */
async function updatePropertyAvailability(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  if (!req.body || typeof req.body.is_available !== 'boolean') {
    return res.status(400).json({ error: 'is_available must be a boolean.' });
  }

  try {
    const { data: existing, error: findErr } = await req.supabase
      .from('properties')
      .select('id, owner_id, is_archived')
      .eq('id', id)
      .maybeSingle();

    if (findErr) {
      return res.status(500).json({ error: 'Failed to verify property ownership.' });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Property not found.' });
    }
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'You do not have permission to update this property.' });
    }
    if (existing.is_archived && req.body.is_available === true) {
      return res.status(400).json({ error: 'Archived properties must remain unavailable. Unarchive first.' });
    }

    const { data: updated, error: updErr } = await req.supabase
      .from('properties')
      .update({ is_available: req.body.is_available })
      .eq('id', id)
      .select(PROPERTY_SELECT)
      .single();

    if (updErr || !updated) {
      return res.status(400).json({ error: updErr?.message || 'Failed to update availability.' });
    }

    const [formatted] = await attachSignedUrlsToProperties([formatProperty(updated)], req.supabase);
    return res.status(200).json({
      message: req.body.is_available ? 'Property marked as available.' : 'Property marked as unavailable.',
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to update availability.' });
  }
}

module.exports = {
  getOwnerOverview,
  listOwnerEnquiries,
  replyToOwnerEnquiry,
  updatePropertyAvailability,
};
