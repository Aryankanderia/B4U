const { supabase, isSupabaseConfigured } = require('../config/supabase');
const { attachSignedUrlsToProperties } = require('../utils/signedUrls');
const {
  isValidUuid,
  validateCreateProperty,
  validateUpdateProperty,
} = require('../validators/property.validator');

const PROPERTY_SELECT = `
  id,
  legacy_id,
  owner_id,
  name,
  description,
  type,
  location,
  city,
  price,
  deposit,
  gender,
  sharing,
  meals,
  curfew,
  distance,
  distance_meters,
  amenities,
  rating,
  reviews_count,
  featured,
  is_available,
  is_archived,
  archived_at,
  approval_status,
  is_verified,
  created_at,
  updated_at,
  property_images (
    id,
    storage_path,
    image_url,
    is_primary,
    display_order
  )
`;

function formatProperty(row) {
  const images = Array.isArray(row.property_images)
    ? [...row.property_images].sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        return (a.display_order || 0) - (b.display_order || 0);
      })
    : [];

  const primary = images.find((img) => img.is_primary) || images[0] || null;

  return {
    id: row.id,
    legacy_id: row.legacy_id ?? null,
    owner_id: row.owner_id,
    name: row.name,
    description: row.description,
    type: row.type,
    location: row.location,
    city: row.city,
    price: row.price,
    deposit: row.deposit,
    gender: row.gender,
    sharing: row.sharing,
    meals: row.meals,
    curfew: row.curfew,
    distance: row.distance,
    distance_meters: row.distance_meters ?? null,
    amenities: Array.isArray(row.amenities) ? row.amenities : [],
    rating: row.rating !== null && row.rating !== undefined ? Number(row.rating) : null,
    reviews_count: row.reviews_count ?? 0,
    featured: Boolean(row.featured),
    is_available: Boolean(row.is_available),
    is_archived: Boolean(row.is_archived),
    archived_at: row.archived_at ?? null,
    approval_status: row.approval_status,
    is_verified: Boolean(row.is_verified),
    created_at: row.created_at,
    updated_at: row.updated_at,
    primary_image: primary ? primary.image_url || null : null,
    images,
  };
}

/**
 * GET /api/properties
 * Public listing endpoint returning ONLY approved, available, non-archived properties.
 */
async function listPublicProperties(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Database service is not configured.' });
  }

  try {
    const { q, type, city, maxPrice, gender, sharing, amenities, sort, featured } = req.query || {};

    let query = supabase
      .from('properties')
      .select(PROPERTY_SELECT)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false);

    if (type && type !== 'All') {
      query = query.eq('type', String(type).trim());
    }
    if (city && city !== 'All') {
      query = query.ilike('city', `%${String(city).trim()}%`);
    }
    if (gender && gender !== 'All') {
      query = query.eq('gender', String(gender).trim());
    }
    if (sharing && sharing !== 'All') {
      query = query.ilike('sharing', `%${String(sharing).trim()}%`);
    }
    if (maxPrice !== undefined && maxPrice !== '') {
      const maxP = Number(maxPrice);
      if (!Number.isFinite(maxP) || maxP <= 0) {
        return res.status(400).json({ error: 'maxPrice must be a positive number.' });
      }
      query = query.lte('price', maxP);
    }
    if (featured === 'true') {
      query = query.eq('featured', true);
    }
    if (q && String(q).trim()) {
      const term = String(q).trim().replace(/[,%()]/g, '');
      if (term) {
        query = query.or(`name.ilike.%${term}%,location.ilike.%${term}%,city.ilike.%${term}%`);
      }
    }
    if (amenities) {
      const amenList = String(amenities)
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      if (amenList.length > 0) {
        query = query.contains('amenities', amenList);
      }
    }

    if (sort === 'price-asc') {
      query = query.order('price', { ascending: true });
    } else if (sort === 'price-desc') {
      query = query.order('price', { ascending: false });
    } else if (sort === 'rating-desc') {
      query = query.order('rating', { ascending: false, nullsFirst: false });
    } else {
      query = query.order('featured', { ascending: false }).order('created_at', { ascending: false });
    }

    const { data, error } = await query;
    if (error) {
      return res.status(500).json({ error: 'Failed to load properties.' });
    }

    const formatted = await attachSignedUrlsToProperties((data || []).map(formatProperty), null);
    return res.status(200).json({
      properties: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch properties.' });
  }
}

/**
 * GET /api/properties/:id
 * Public single-property endpoint for approved, available, non-archived listings.
 */
async function getPublicPropertyById(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Database service is not configured.' });
  }

  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  try {
    const { data, error } = await supabase
      .from('properties')
      .select(PROPERTY_SELECT)
      .eq('id', id)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (error) {
      return res.status(500).json({ error: 'Failed to fetch property details.' });
    }
    if (!data) {
      return res.status(404).json({ error: 'Property not found.' });
    }

    const [formatted] = await attachSignedUrlsToProperties([formatProperty(data)], null);
    return res.status(200).json({
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch property details.' });
  }
}

function computeListingCompleteness(prop) {
  const criteria = [
    { key: 'name', label: 'Property name', ok: Boolean(prop.name && String(prop.name).trim()), suggestion: 'Add a clear property title.' },
    { key: 'description', label: 'Description', ok: Boolean(prop.description && String(prop.description).trim().length >= 15), suggestion: 'Write a detailed property description (at least 15 characters).' },
    { key: 'location', label: 'Location & city', ok: Boolean(prop.location && String(prop.location).trim() && prop.city && String(prop.city).trim()), suggestion: 'Provide both city and locality/address.' },
    { key: 'rent_deposit', label: 'Rent & deposit', ok: Number(prop.price) > 0 && prop.deposit !== null && prop.deposit !== undefined && Number(prop.deposit) >= 0, suggestion: 'Specify both monthly rent and security deposit.' },
    { key: 'amenities', label: 'Property amenities', ok: Array.isArray(prop.amenities) && prop.amenities.length > 0, suggestion: 'Select at least one amenity (e.g. Wi-Fi, AC, Meals).' },
    { key: 'images', label: 'At least 3 property images', ok: Array.isArray(prop.images) && prop.images.length >= 3, suggestion: 'Upload at least 3 clear property photos.' },
    { key: 'availability', label: 'Availability & rules', ok: typeof prop.is_available === 'boolean' && Boolean(prop.sharing && prop.meals && prop.curfew), suggestion: 'Complete sharing, meals, curfew, and availability details.' },
  ];

  const completedFields = criteria.filter((c) => c.ok).map((c) => c.label);
  const missingFields = criteria.filter((c) => !c.ok).map((c) => c.label);
  const suggestions = criteria.filter((c) => !c.ok).map((c) => c.suggestion);
  const percentage = Math.round((completedFields.length / criteria.length) * 100);

  return {
    percentage,
    completedCount: completedFields.length,
    totalCount: criteria.length,
    completedFields,
    missingFields,
    suggestions,
  };
}

/**
 * GET /api/properties/mine
 * Returns listings owned by the authenticated owner (or admin's own listings).
 */
async function listMyProperties(req, res) {
  try {
    const { data, error } = await req.supabase
      .from('properties')
      .select(PROPERTY_SELECT)
      .eq('owner_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load your listings.' });
    }

    const signed = await attachSignedUrlsToProperties(
      (data || []).map(formatProperty),
      req.supabase
    );

    const propIds = signed.map((p) => p.id);
    const approvalsMap = new Map();
    const resubmissionsMap = new Map();
    if (propIds.length > 0) {
      const [{ data: approvals }, { data: resubmissions }] = await Promise.all([
        req.supabase
          .from('property_approvals')
          .select('id, property_id, action, reason, created_at')
          .in('property_id', propIds)
          .order('created_at', { ascending: false }),
        req.supabase
          .from('property_resubmissions')
          .select('id, property_id, previous_approval_id, previous_status, new_status, note, resubmitted_at')
          .in('property_id', propIds)
          .order('resubmitted_at', { ascending: false }),
      ]);

      for (const row of approvals || []) {
        if (!approvalsMap.has(row.property_id)) {
          approvalsMap.set(row.property_id, []);
        }
        approvalsMap.get(row.property_id).push(row);
      }
      for (const row of resubmissions || []) {
        if (!resubmissionsMap.has(row.property_id)) {
          resubmissionsMap.set(row.property_id, []);
        }
        resubmissionsMap.get(row.property_id).push(row);
      }
    }

    const enriched = signed.map((p) => {
      const history = approvalsMap.get(p.id) || [];
      const resubs = resubmissionsMap.get(p.id) || [];
      const latestRejection = history.find((h) => h.action === 'rejected') || null;
      return {
        ...p,
        latest_moderation: history[0] || null,
        rejection_reason: p.approval_status === 'rejected' ? latestRejection?.reason || null : null,
        approval_history: history,
        resubmission_history: resubs,
        completeness: computeListingCompleteness(p),
      };
    });

    return res.status(200).json({
      properties: enriched,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load your listings.' });
  }
}

/**
 * POST /api/properties
 * Creates a new property owned by req.user.id. Always starts pending, unverified, unfeatured.
 */
async function createProperty(req, res) {
  const validation = validateCreateProperty(req.body);
  if (validation.error) {
    return res.status(validation.status || 400).json({ error: validation.error });
  }

  try {
    const insertPayload = {
      ...validation.data,
      owner_id: req.user.id,
      approval_status: 'pending',
      is_verified: false,
      featured: false,
      rating: null,
      reviews_count: 0,
      is_archived: false,
    };

    const { data, error } = await req.supabase
      .from('properties')
      .insert(insertPayload)
      .select(PROPERTY_SELECT)
      .single();

    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to create property.' });
    }

    const [formatted] = await attachSignedUrlsToProperties([formatProperty(data)], req.supabase);
    return res.status(201).json({
      message: 'Property submitted for admin approval.',
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to create property.' });
  }
}

/**
 * PATCH /api/properties/:id
 * Updates editable fields on an existing property owned by req.user.id (or admin).
 */
async function updateProperty(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const validation = validateUpdateProperty(req.body);
  if (validation.error) {
    return res.status(validation.status || 400).json({ error: validation.error });
  }

  try {
    const { data: existing, error: fetchError } = await req.supabase
      .from('properties')
      .select('id, owner_id, is_archived')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      return res.status(500).json({ error: 'Failed to verify property ownership.' });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Property not found.' });
    }
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'You do not have permission to edit this property.' });
    }
    if (existing.is_archived && validation.data.is_available === true) {
      return res.status(400).json({ error: 'Archived properties must remain unavailable. Unarchive first.' });
    }

    const { data, error } = await req.supabase
      .from('properties')
      .update(validation.data)
      .eq('id', id)
      .select(PROPERTY_SELECT)
      .single();

    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to update property.' });
    }

    const [formatted] = await attachSignedUrlsToProperties([formatProperty(data)], req.supabase);
    return res.status(200).json({
      message: 'Property updated successfully.',
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to update property.' });
  }
}

/**
 * PATCH /api/properties/:id/archive
 * Archives (or unarchives) a property owned by req.user.id (or admin).
 */
async function archiveProperty(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const targetArchived =
    req.body && req.body.is_archived !== undefined ? Boolean(req.body.is_archived) : true;

  try {
    const { data: existing, error: fetchError } = await req.supabase
      .from('properties')
      .select('id, owner_id')
      .eq('id', id)
      .maybeSingle();

    if (fetchError) {
      return res.status(500).json({ error: 'Failed to verify property ownership.' });
    }
    if (!existing) {
      return res.status(404).json({ error: 'Property not found.' });
    }
    if (existing.owner_id !== req.user.id) {
      return res.status(403).json({ error: 'You do not have permission to archive this property.' });
    }

    const updatePayload = targetArchived
      ? { is_archived: true, is_available: false }
      : { is_archived: false };

    const { data, error } = await req.supabase
      .from('properties')
      .update(updatePayload)
      .eq('id', id)
      .select(PROPERTY_SELECT)
      .single();

    if (error) {
      return res.status(400).json({ error: error.message || 'Unable to update archive status.' });
    }

    const [formatted] = await attachSignedUrlsToProperties([formatProperty(data)], req.supabase);
    return res.status(200).json({
      message: targetArchived ? 'Property archived successfully.' : 'Property unarchived successfully.',
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to archive property.' });
  }
}

/**
 * POST /api/properties/:id/resubmit
 * Resubmits a rejected, non-archived property owned by req.user.id via the SECURITY DEFINER RPC.
 */
async function resubmitRejectedProperty(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
  if (note.length > 500) {
    return res.status(400).json({ error: 'Resubmission note must be 500 characters or fewer.' });
  }

  try {
    const { data, error } = await req.supabase.rpc('resubmit_rejected_property', {
      p_property_id: id,
      p_note: note || null,
    });

    if (error || !data) {
      const msg = error?.message || 'Unable to resubmit listing.';
      const lower = msg.toLowerCase();
      const status = lower.includes('not found')
        ? 404
        : lower.includes('do not own') || lower.includes('only property owners')
          ? 403
          : 400;
      return res.status(status).json({ error: msg });
    }

    const { data: fullRow } = await req.supabase
      .from('properties')
      .select(PROPERTY_SELECT)
      .eq('id', id)
      .maybeSingle();

    const [formatted] = await attachSignedUrlsToProperties(
      [formatProperty(fullRow || data)],
      req.supabase
    );

    return res.status(200).json({
      message: 'Listing resubmitted and returned to Pending Approval.',
      property: formatted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to resubmit rejected property.' });
  }
}

module.exports = {
  PROPERTY_SELECT,
  formatProperty,
  computeListingCompleteness,
  listPublicProperties,
  getPublicPropertyById,
  listMyProperties,
  createProperty,
  updateProperty,
  archiveProperty,
  resubmitRejectedProperty,
};
