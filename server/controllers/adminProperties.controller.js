const { isValidUuid } = require('../validators/property.validator');
const { attachSignedUrlsToProperties } = require('../utils/signedUrls');
const {
  PROPERTY_SELECT,
  formatProperty,
  computeListingCompleteness,
} = require('./properties.controller');

const ALLOWED_APPROVAL_STATUSES = new Set(['pending', 'approved', 'rejected']);
const ALLOWED_TYPES = new Set(['PG', 'Flat', 'Hostel', 'Room']);
const ALLOWED_MODERATION_ACTIONS = new Set([
  'approved',
  'rejected',
  'verified',
  'unverified',
  'featured',
  'unfeatured',
]);

const ADMIN_PROPERTY_SELECT = `
  ${PROPERTY_SELECT},
  owner:profiles!properties_owner_id_fkey (
    id,
    full_name,
    email,
    phone
  )
`;

function parseOptionalBoolean(value, fieldName) {
  if (value === undefined || value === '' || value === 'all') {
    return { provided: false, value: null };
  }
  const normalized = String(value).trim().toLowerCase();
  if (normalized === 'true') return { provided: true, value: true };
  if (normalized === 'false') return { provided: true, value: false };
  return { error: `Invalid boolean value for "${fieldName}". Expected true or false.` };
}

/**
 * GET /api/admin/overview
 * Real moderation & inventory counts, recent submissions, pending queue, and recent actions.
 */
async function getAdminOverview(req, res) {
  try {
    const [propsRes, historyRes] = await Promise.all([
      req.supabase
        .from('properties')
        .select(
          `id, name, type, location, city, price, approval_status, is_verified, featured, is_available, is_archived, created_at, updated_at,
           owner:profiles!properties_owner_id_fkey (id, full_name, email)`
        )
        .order('created_at', { ascending: false }),
      req.supabase
        .from('property_approvals')
        .select(
          `id, property_id, action, reason, created_at,
           property:properties!property_approvals_property_id_fkey (id, name, approval_status),
           admin:profiles!property_approvals_admin_id_fkey (id, full_name, email)`
        )
        .order('created_at', { ascending: false })
        .limit(8),
    ]);

    if (propsRes.error || historyRes.error) {
      return res.status(500).json({ error: 'Failed to load admin overview.' });
    }

    const props = propsRes.data || [];
    const stats = {
      totalProperties: props.length,
      pendingCount: props.filter((p) => p.approval_status === 'pending').length,
      approvedCount: props.filter((p) => p.approval_status === 'approved').length,
      rejectedCount: props.filter((p) => p.approval_status === 'rejected').length,
      verifiedCount: props.filter((p) => Boolean(p.is_verified)).length,
      unverifiedCount: props.filter((p) => !p.is_verified).length,
      featuredCount: props.filter((p) => Boolean(p.featured)).length,
      archivedCount: props.filter((p) => Boolean(p.is_archived)).length,
      availableCount: props.filter((p) => Boolean(p.is_available) && !p.is_archived).length,
      unavailableCount: props.filter((p) => !p.is_available || Boolean(p.is_archived)).length,
    };

    return res.status(200).json({
      stats,
      recentSubmissions: props.slice(0, 5),
      pendingQueue: props.filter((p) => p.approval_status === 'pending').slice(0, 5),
      recentModerated: historyRes.data || [],
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load admin overview.' });
  }
}

/**
 * GET /api/admin/properties
 * Admin-only listing across all moderation statuses with filters, sorting, and pagination.
 */
async function listAdminProperties(req, res) {
  try {
    const {
      approval_status,
      type,
      is_verified,
      featured,
      is_available,
      is_archived,
      search,
      q,
      sort = 'newest',
      page = '1',
      limit = '20',
    } = req.query || {};

    let query = req.supabase
      .from('properties')
      .select(ADMIN_PROPERTY_SELECT, { count: 'exact' });

    if (approval_status !== undefined && approval_status !== '' && approval_status !== 'all') {
      const status = String(approval_status).trim().toLowerCase();
      if (!ALLOWED_APPROVAL_STATUSES.has(status)) {
        return res.status(400).json({
          error: 'Invalid approval_status. Must be one of: pending, approved, rejected.',
        });
      }
      query = query.eq('approval_status', status);
    }

    if (type !== undefined && type !== '' && type !== 'all' && type !== 'All') {
      const normalizedType = String(type).trim();
      if (!ALLOWED_TYPES.has(normalizedType)) {
        return res.status(400).json({
          error: 'Invalid property type. Must be one of: PG, Flat, Hostel, Room.',
        });
      }
      query = query.eq('type', normalizedType);
    }

    const verifiedFilter = parseOptionalBoolean(is_verified, 'is_verified');
    if (verifiedFilter.error) return res.status(400).json({ error: verifiedFilter.error });
    if (verifiedFilter.provided) query = query.eq('is_verified', verifiedFilter.value);

    const featuredFilter = parseOptionalBoolean(featured, 'featured');
    if (featuredFilter.error) return res.status(400).json({ error: featuredFilter.error });
    if (featuredFilter.provided) query = query.eq('featured', featuredFilter.value);

    const availableFilter = parseOptionalBoolean(is_available, 'is_available');
    if (availableFilter.error) return res.status(400).json({ error: availableFilter.error });
    if (availableFilter.provided) query = query.eq('is_available', availableFilter.value);

    const archivedFilter = parseOptionalBoolean(is_archived, 'is_archived');
    if (archivedFilter.error) return res.status(400).json({ error: archivedFilter.error });
    if (archivedFilter.provided) query = query.eq('is_archived', archivedFilter.value);

    const rawSearch = search !== undefined ? search : q;
    if (rawSearch !== undefined && String(rawSearch).trim() !== '') {
      const term = String(rawSearch)
        .trim()
        .replace(/[,()%]/g, ' ')
        .trim();
      if (term) {
        const { data: matchingOwners } = await req.supabase
          .from('profiles')
          .select('id')
          .or(`full_name.ilike.%${term}%,email.ilike.%${term}%`)
          .limit(20);

        const ownerIds = (matchingOwners || []).map((o) => o.id).filter(Boolean);
        const baseOr = `name.ilike.%${term}%,location.ilike.%${term}%,city.ilike.%${term}%,type.ilike.%${term}%`;
        query = query.or(ownerIds.length > 0 ? `${baseOr},owner_id.in.(${ownerIds.join(',')})` : baseOr);
      }
    }

    const parsedPage = Number.parseInt(String(page), 10);
    const parsedLimit = Number.parseInt(String(limit), 10);
    if (Number.isNaN(parsedPage) || parsedPage < 1) {
      return res.status(400).json({ error: 'Invalid page number. Must be an integer >= 1.' });
    }
    if (Number.isNaN(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return res.status(400).json({ error: 'Invalid limit. Must be an integer between 1 and 100.' });
    }

    if (sort === 'oldest') {
      query = query.order('created_at', { ascending: true });
    } else if (sort === 'price-asc') {
      query = query.order('price', { ascending: true });
    } else if (sort === 'price-desc') {
      query = query.order('price', { ascending: false });
    } else {
      query = query.order('created_at', { ascending: false });
    }

    const from = (parsedPage - 1) * parsedLimit;
    const to = from + parsedLimit - 1;
    const { data, count, error } = await query.range(from, to);

    if (error) {
      return res.status(500).json({ error: 'Failed to load admin property listings.' });
    }

    const ownerMap = new Map((data || []).map((row) => [row.id, row.owner || null]));
    const formatted = (data || []).map(formatProperty);
    const propertiesWithUrls = await attachSignedUrlsToProperties(formatted, req.supabase);

    const propIds = propertiesWithUrls.map((p) => p.id);
    const approvalsMap = new Map();
    if (propIds.length > 0) {
      const { data: approvals } = await req.supabase
        .from('property_approvals')
        .select(
          `id, property_id, action, reason, created_at,
           admin:profiles!property_approvals_admin_id_fkey (id, full_name, email)`
        )
        .in('property_id', propIds)
        .order('created_at', { ascending: false });

      for (const row of approvals || []) {
        if (!approvalsMap.has(row.property_id)) approvalsMap.set(row.property_id, []);
        approvalsMap.get(row.property_id).push(row);
      }
    }

    const enriched = propertiesWithUrls.map((p) => {
      const history = approvalsMap.get(p.id) || [];
      const latestRejection = history.find((h) => h.action === 'rejected') || null;
      return {
        ...p,
        owner: ownerMap.get(p.id) || null,
        completeness: computeListingCompleteness(p),
        latest_moderation: history[0] || null,
        rejection_reason: p.approval_status === 'rejected' ? latestRejection?.reason || null : null,
        approval_history: history,
      };
    });

    const total = count ?? enriched.length;

    return res.status(200).json({
      properties: enriched,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / parsedLimit),
      },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch admin properties.' });
  }
}

/**
 * GET /api/admin/moderation-history
 * Read-only paginated audit trail from public.property_approvals.
 */
async function listModerationHistory(req, res) {
  try {
    const { action, page = '1', limit = '25' } = req.query || {};
    const parsedPage = Number.parseInt(String(page), 10);
    const parsedLimit = Number.parseInt(String(limit), 10);
    if (Number.isNaN(parsedPage) || parsedPage < 1) {
      return res.status(400).json({ error: 'Invalid page number. Must be >= 1.' });
    }
    if (Number.isNaN(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
      return res.status(400).json({ error: 'Invalid limit. Must be between 1 and 100.' });
    }

    let query = req.supabase
      .from('property_approvals')
      .select(
        `id, property_id, admin_id, action, reason, created_at,
         property:properties!property_approvals_property_id_fkey (id, name, city, location, approval_status),
         admin:profiles!property_approvals_admin_id_fkey (id, full_name, email)`,
        { count: 'exact' }
      );

    if (action && action !== 'all') {
      const normalized = String(action).trim().toLowerCase();
      if (!ALLOWED_MODERATION_ACTIONS.has(normalized)) {
        return res.status(400).json({ error: 'Invalid action filter.' });
      }
      query = query.eq('action', normalized);
    }

    const from = (parsedPage - 1) * parsedLimit;
    const to = from + parsedLimit - 1;
    const { data, count, error } = await query
      .order('created_at', { ascending: false })
      .range(from, to);

    if (error) {
      return res.status(500).json({ error: 'Failed to load moderation history.' });
    }

    const total = count ?? (data || []).length;
    let resubmissions = [];
    if (!action || action === 'all') {
      const { data: resData } = await req.supabase
        .from('property_resubmissions')
        .select(
          `id, property_id, owner_id, previous_approval_id, previous_status, new_status, note, resubmitted_at,
           property:properties!property_resubmissions_property_id_fkey (id, name, city, location, approval_status),
           owner:profiles!property_resubmissions_owner_id_fkey (id, full_name, email)`
        )
        .order('resubmitted_at', { ascending: false })
        .limit(parsedLimit);
      resubmissions = resData || [];
    }

    return res.status(200).json({
      history: data || [],
      resubmissions,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / parsedLimit),
      },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch moderation history.' });
  }
}

/**
 * POST /api/admin/properties/:id/moderation
 * Appends an admin moderation audit record to public.property_approvals.
 * Database trigger trg_property_approvals_sync updates public.properties moderation fields.
 */
async function moderateProperty(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const { action, reason } = req.body || {};
  const normalizedAction = typeof action === 'string' ? action.trim().toLowerCase() : '';
  if (!ALLOWED_MODERATION_ACTIONS.has(normalizedAction)) {
    return res.status(400).json({
      error:
        'Invalid moderation action. Must be one of: approved, rejected, verified, unverified, featured, unfeatured.',
    });
  }

  let normalizedReason = null;
  if (reason !== undefined && reason !== null) {
    if (typeof reason !== 'string') {
      return res.status(400).json({ error: 'Reason must be a string.' });
    }
    const trimmed = reason.trim();
    if (trimmed.length > 1000) {
      return res.status(400).json({ error: 'Reason must be 1000 characters or fewer.' });
    }
    normalizedReason = trimmed.length > 0 ? trimmed : null;
  }

  if (normalizedAction === 'rejected' && (!normalizedReason || normalizedReason.length < 5)) {
    return res.status(400).json({
      error: 'A meaningful rejection reason (at least 5 characters) is required when rejecting a listing.',
    });
  }

  try {
    const { data: existingProperty, error: propErr } = await req.supabase
      .from('properties')
      .select('id, approval_status')
      .eq('id', id)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to verify target property.' });
    }
    if (!existingProperty) {
      return res.status(404).json({ error: 'Property not found.' });
    }

    if (
      (normalizedAction === 'verified' || normalizedAction === 'featured') &&
      existingProperty.approval_status !== 'approved'
    ) {
      return res.status(400).json({
        error: `Only approved properties can be marked ${normalizedAction}.`,
      });
    }

    const { data: approvalRecord, error: insertErr } = await req.supabase
      .from('property_approvals')
      .insert({
        property_id: id,
        admin_id: req.user.id,
        action: normalizedAction,
        reason: normalizedReason,
      })
      .select('id, property_id, admin_id, action, reason, created_at')
      .single();

    if (insertErr) {
      return res.status(400).json({
        error: insertErr.message || 'Failed to record moderation action.',
      });
    }

    const { data: updatedProperty, error: reloadErr } = await req.supabase
      .from('properties')
      .select(ADMIN_PROPERTY_SELECT)
      .eq('id', id)
      .single();

    if (reloadErr || !updatedProperty) {
      return res.status(201).json({
        message: `Moderation action "${normalizedAction}" recorded successfully.`,
        approval: approvalRecord,
      });
    }

    const [propertyWithUrls] = await attachSignedUrlsToProperties(
      [formatProperty(updatedProperty)],
      req.supabase
    );

    return res.status(201).json({
      message: `Moderation action "${normalizedAction}" recorded successfully.`,
      approval: approvalRecord,
      property: {
        ...propertyWithUrls,
        owner: updatedProperty.owner || null,
        completeness: computeListingCompleteness(propertyWithUrls),
      },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to record moderation action.' });
  }
}

module.exports = {
  getAdminOverview,
  listAdminProperties,
  listModerationHistory,
  moderateProperty,
};
