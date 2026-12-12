const { isValidUuid } = require('../validators/property.validator');
const { attachSignedUrlsToProperties } = require('../utils/signedUrls');
const { PROPERTY_SELECT, formatProperty } = require('./properties.controller');
const { APPROVED_VISIT_SLOTS, validateVisitSchedule } = require('../utils/visitSlots');

const ALLOWED_ENQUIRY_TYPES = new Set(['visit', 'owner_contact', 'general']);
const ALLOWED_MOVEFIT_TYPES = new Set(['All', 'PG', 'Flat', 'Hostel', 'Room']);
const ALLOWED_MOVEFIT_GENDERS = new Set(['All', 'Boys', 'Girls', 'Co-ed']);
const MOVEFIT_DISCLAIMER =
  'MoveFit measures budget and preference suitability only. It is not a property verification or safety guarantee.';

function buildActivityTimeline(favoritesRows, enquiriesRows, movefitRow) {
  const events = [];

  for (const fav of favoritesRows || []) {
    const propName = fav.properties?.name || 'a property listing';
    events.push({
      id: `fav-${fav.id}`,
      type: 'favorite_saved',
      title: `Saved ${propName}`,
      detail: fav.properties?.location ? `Location: ${fav.properties.location}` : 'Added to Saved Stays',
      timestamp: fav.created_at,
    });
  }

  for (const enq of enquiriesRows || []) {
    const propName = enq.properties?.name || 'B4U Move Team';
    const typeLabel =
      enq.enquiry_type === 'visit'
        ? 'Scheduled Visit Request'
        : enq.enquiry_type === 'owner_contact'
          ? 'Owner Enquiry'
          : 'General Enquiry';

    events.push({
      id: `enq-${enq.id}`,
      type: 'enquiry_submitted',
      title: `${typeLabel} submitted (${propName})`,
      detail: `Status: ${enq.status}`,
      timestamp: enq.created_at,
    });

    if (enq.owner_reply && enq.replied_at) {
      events.push({
        id: `reply-${enq.id}`,
        type: 'owner_replied',
        title: `Owner replied on ${propName}`,
        detail: enq.owner_reply,
        timestamp: enq.replied_at,
      });
    }
  }

  if (movefitRow && movefitRow.updated_at) {
    events.push({
      id: `movefit-${movefitRow.id}`,
      type: 'movefit_updated',
      title: 'Updated MoveFit preferences',
      detail: `Max rent budget: ₹${Number(movefitRow.max_rent_budget || 0).toLocaleString()}`,
      timestamp: movefitRow.updated_at,
    });
  }

  return events
    .filter((ev) => ev.timestamp)
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 20);
}

function calculateMovefitScore(property, profile) {
  const warnings = [];
  const breakdown = {
    rentAffordability: { label: 'Rent Affordability', weight: 30, score: 0, status: 'insufficient_data', note: '' },
    commuteDistance: { label: 'Commute Distance', weight: 25, score: 0, status: 'insufficient_data', note: '' },
    requiredAmenities: { label: 'Required Amenities', weight: 20, score: 0, status: 'insufficient_data', note: '' },
    depositAffordability: { label: 'Deposit Affordability', weight: 15, score: 0, status: 'insufficient_data', note: '' },
    listingCompleteness: { label: 'Listing Completeness', weight: 10, score: 0, status: 'evaluated', note: '' },
  };

  // 1. Rent Affordability (30%)
  const price = Number(property.price);
  const maxRent = Number(profile.max_rent_budget);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(maxRent) || maxRent <= 0) {
    warnings.push('Missing rent price or budget information.');
    breakdown.rentAffordability.note = 'Rent data unavailable (0/30).';
  } else if (price <= maxRent) {
    breakdown.rentAffordability.score = 30;
    breakdown.rentAffordability.status = 'pass';
    breakdown.rentAffordability.note = `₹${price.toLocaleString()} is within your ₹${maxRent.toLocaleString()} budget.`;
  } else if (price <= maxRent * 1.15) {
    breakdown.rentAffordability.score = 15;
    breakdown.rentAffordability.status = 'partial';
    breakdown.rentAffordability.note = `₹${price.toLocaleString()} is slightly above your ₹${maxRent.toLocaleString()} budget.`;
  } else {
    breakdown.rentAffordability.score = 0;
    breakdown.rentAffordability.status = 'fail';
    breakdown.rentAffordability.note = `₹${price.toLocaleString()} exceeds your ₹${maxRent.toLocaleString()} budget.`;
  }

  // 2. Commute Distance (25%) - never invent distances; missing distance_meters cannot auto-pass
  const distMeters = property.distance_meters;
  if (distMeters === null || distMeters === undefined || !Number.isFinite(Number(distMeters))) {
    warnings.push('Numeric commute distance (distance_meters) is not provided for this listing.');
    breakdown.commuteDistance.score = 0;
    breakdown.commuteDistance.status = 'insufficient_data';
    breakdown.commuteDistance.note = 'Commute distance not specified in meters (0/25 — insufficient data).';
  } else {
    const meters = Number(distMeters);
    if (meters <= 1500) {
      breakdown.commuteDistance.score = 25;
      breakdown.commuteDistance.status = 'pass';
      breakdown.commuteDistance.note = `${meters}m (~walkable proximity).`;
    } else if (meters <= 3500) {
      breakdown.commuteDistance.score = 15;
      breakdown.commuteDistance.status = 'partial';
      breakdown.commuteDistance.note = `${meters}m (~short commute).`;
    } else {
      breakdown.commuteDistance.score = 5;
      breakdown.commuteDistance.status = 'fail';
      breakdown.commuteDistance.note = `${meters}m (longer commute).`;
    }
  }

  // 3. Required Amenities (20%)
  const reqAmenities = Array.isArray(profile.preferred_amenities) ? profile.preferred_amenities : [];
  const propAmenities = Array.isArray(property.amenities) ? property.amenities : [];
  const needsMeals = Boolean(profile.meals_required);
  const totalReqs = reqAmenities.length + (needsMeals ? 1 : 0);

  if (totalReqs === 0) {
    if (propAmenities.length === 0) {
      warnings.push('No amenities listed on property and no required amenities selected.');
      breakdown.requiredAmenities.score = 0;
      breakdown.requiredAmenities.status = 'insufficient_data';
      breakdown.requiredAmenities.note = 'No amenity requirements or listing amenities provided (0/20).';
    } else {
      breakdown.requiredAmenities.score = 20;
      breakdown.requiredAmenities.status = 'pass';
      breakdown.requiredAmenities.note = `No specific amenity restrictions; listing offers ${propAmenities.length} amenities.`;
    }
  } else if (propAmenities.length === 0 && !property.meals) {
    warnings.push('Property amenity data is missing; cannot verify required amenities.');
    breakdown.requiredAmenities.score = 0;
    breakdown.requiredAmenities.status = 'insufficient_data';
    breakdown.requiredAmenities.note = 'Listing does not specify amenities (0/20 — insufficient data).';
  } else {
    let matched = 0;
    const lowerProp = propAmenities.map((a) => String(a).toLowerCase());
    for (const reqA of reqAmenities) {
      const needle = String(reqA).toLowerCase();
      if (lowerProp.some((pa) => pa.includes(needle) || needle.includes(pa))) {
        matched += 1;
      }
    }
    if (needsMeals) {
      const mealsText = String(property.meals || '').toLowerCase();
      if (mealsText && !mealsText.includes('no ') && !mealsText.includes('self')) {
        matched += 1;
      }
    }
    const ratio = matched / totalReqs;
    breakdown.requiredAmenities.score = Math.round(ratio * 20);
    breakdown.requiredAmenities.status = ratio === 1 ? 'pass' : ratio > 0 ? 'partial' : 'fail';
    breakdown.requiredAmenities.note = `Matched ${matched} of ${totalReqs} required amenities.`;
  }

  // 4. Deposit Affordability (15%) - missing deposit must not auto-pass
  const deposit = property.deposit;
  const allowance = Number(profile.monthly_allowance);
  if (deposit === null || deposit === undefined || !Number.isFinite(Number(deposit))) {
    warnings.push('Security deposit amount is not specified for this listing.');
    breakdown.depositAffordability.score = 0;
    breakdown.depositAffordability.status = 'insufficient_data';
    breakdown.depositAffordability.note = 'Deposit information missing (0/15 — insufficient data).';
  } else {
    const dep = Number(deposit);
    if (dep <= maxRent) {
      breakdown.depositAffordability.score = 15;
      breakdown.depositAffordability.status = 'pass';
      breakdown.depositAffordability.note = `₹${dep.toLocaleString()} deposit is <= 1 month budget.`;
    } else if (dep <= allowance) {
      breakdown.depositAffordability.score = 8;
      breakdown.depositAffordability.status = 'partial';
      breakdown.depositAffordability.note = `₹${dep.toLocaleString()} deposit is within monthly allowance.`;
    } else {
      breakdown.depositAffordability.score = 0;
      breakdown.depositAffordability.status = 'fail';
      breakdown.depositAffordability.note = `₹${dep.toLocaleString()} deposit exceeds monthly allowance.`;
    }
  }

  // 5. Listing Completeness (10%)
  const completenessChecks = [
    Boolean(property.description && String(property.description).trim()),
    Boolean(property.sharing && String(property.sharing).trim()),
    Boolean(property.meals && String(property.meals).trim()),
    Boolean(property.curfew && String(property.curfew).trim()),
    property.deposit !== null && property.deposit !== undefined,
    property.distance_meters !== null && property.distance_meters !== undefined,
    Array.isArray(property.images) && property.images.length > 0,
  ];
  const completeCount = completenessChecks.filter(Boolean).length;
  breakdown.listingCompleteness.score = Math.round((completeCount / completenessChecks.length) * 10);
  breakdown.listingCompleteness.status = completeCount >= 5 ? 'pass' : 'partial';
  breakdown.listingCompleteness.note = `${completeCount}/${completenessChecks.length} key listing details provided.`;

  const totalScore =
    breakdown.rentAffordability.score +
    breakdown.commuteDistance.score +
    breakdown.requiredAmenities.score +
    breakdown.depositAffordability.score +
    breakdown.listingCompleteness.score;

  return {
    totalScore,
    maxScore: 100,
    hasInsufficientData: warnings.length > 0,
    insufficientDataWarnings: warnings,
    breakdown,
  };
}

/**
 * GET /api/seeker/overview
 */
async function getSeekerOverview(req, res) {
  try {
    const [favRes, enqRes, mfRes] = await Promise.all([
      req.supabase
        .from('favorites')
        .select('id, property_id, created_at, properties(id, name, location)')
        .eq('user_id', req.user.id)
        .order('created_at', { ascending: false }),
      req.supabase
        .from('enquiries')
        .select('id, property_id, enquiry_type, status, visit_date, visit_time, owner_reply, replied_at, created_at, properties(id, name)')
        .eq('student_id', req.user.id)
        .order('created_at', { ascending: false }),
      req.supabase
        .from('movefit_profiles')
        .select('id, monthly_allowance, max_rent_budget, updated_at')
        .eq('user_id', req.user.id)
        .maybeSingle(),
    ]);

    if (favRes.error || enqRes.error || mfRes.error) {
      return res.status(500).json({ error: 'Failed to load dashboard overview.' });
    }

    const favs = favRes.data || [];
    const enqs = enqRes.data || [];
    const respondedEnquiries = enqs.filter(
      (e) =>
        e.status === 'replied' ||
        e.status === 'accepted' ||
        e.status === 'rejected' ||
        e.status === 'resolved' ||
        Boolean(e.owner_reply)
    ).length;
    const pendingEnquiries = enqs.length - respondedEnquiries;

    return res.status(200).json({
      stats: {
        savedCount: favs.length,
        totalEnquiries: enqs.length,
        pendingEnquiries,
        respondedEnquiries,
        hasMovefitProfile: Boolean(mfRes.data),
      },
      activity: buildActivityTimeline(favs, enqs, mfRes.data),
      activityNote:
        'Activity is generated from your saved stays, enquiries, owner replies, and MoveFit preference updates.',
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load seeker overview.' });
  }
}

/**
 * GET /api/seeker/favorites
 */
async function listSeekerFavorites(req, res) {
  try {
    const { data, error } = await req.supabase
      .from('favorites')
      .select(`id, property_id, created_at, properties (${PROPERTY_SELECT})`)
      .eq('user_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load saved properties.' });
    }

    const rows = data || [];
    const formattedProps = rows
      .filter((r) => r.properties)
      .map((r) => formatProperty(r.properties));

    const signedProps = await attachSignedUrlsToProperties(formattedProps, req.supabase);
    const propMap = new Map(signedProps.map((p) => [p.id, p]));

    const favorites = rows.map((r) => {
      const prop = propMap.get(r.property_id) || null;
      const isPubliclyAvailable = Boolean(
        prop && prop.approval_status === 'approved' && prop.is_available && !prop.is_archived
      );
      return {
        id: r.id,
        property_id: r.property_id,
        saved_at: r.created_at,
        is_unavailable: !isPubliclyAvailable,
        property: prop,
      };
    });

    return res.status(200).json({ favorites });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch saved properties.' });
  }
}

/**
 * POST /api/seeker/favorites/:propertyId
 */
async function addSeekerFavorite(req, res) {
  const { propertyId } = req.params;
  if (!isValidUuid(propertyId)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  try {
    const { data: prop, error: propErr } = await req.supabase
      .from('properties')
      .select('id')
      .eq('id', propertyId)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to verify property availability.' });
    }
    if (!prop) {
      return res.status(404).json({ error: 'Property not found or unavailable to save.' });
    }

    const { data: existing } = await req.supabase
      .from('favorites')
      .select('id, property_id, created_at')
      .eq('user_id', req.user.id)
      .eq('property_id', propertyId)
      .maybeSingle();

    if (existing) {
      return res.status(200).json({
        message: 'Property is already in your saved stays.',
        favorite: existing,
      });
    }

    const { data: inserted, error: insertErr } = await req.supabase
      .from('favorites')
      .insert({
        user_id: req.user.id,
        property_id: propertyId,
      })
      .select('id, property_id, created_at')
      .single();

    if (insertErr) {
      return res.status(400).json({ error: insertErr.message || 'Failed to save property.' });
    }

    return res.status(201).json({
      message: 'Property saved to your account.',
      favorite: inserted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to save property.' });
  }
}

/**
 * DELETE /api/seeker/favorites/:propertyId
 */
async function removeSeekerFavorite(req, res) {
  const { propertyId } = req.params;
  if (!isValidUuid(propertyId)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  try {
    const { error } = await req.supabase
      .from('favorites')
      .delete()
      .eq('user_id', req.user.id)
      .eq('property_id', propertyId);

    if (error) {
      return res.status(400).json({ error: error.message || 'Failed to remove saved property.' });
    }

    return res.status(200).json({
      message: 'Property removed from saved stays.',
      property_id: propertyId,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to remove saved property.' });
  }
}

/**
 * GET /api/seeker/enquiries
 */
async function listSeekerEnquiries(req, res) {
  try {
    const { data, error } = await req.supabase
      .from('enquiries')
      .select(
        `id, property_id, enquiry_type, sender_name, sender_email, sender_phone, visit_date, visit_time, message, owner_reply, replied_at, status, created_at,
         properties (id, name, location, city, type, price, approval_status, is_available, is_archived)`
      )
      .eq('student_id', req.user.id)
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load your enquiries.' });
    }

    return res.status(200).json({
      enquiries: data || [],
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch enquiries.' });
  }
}

/**
 * POST /api/seeker/enquiries
 */
async function createSeekerEnquiry(req, res) {
  const body = req.body || {};
  const enquiryType = typeof body.enquiry_type === 'string' ? body.enquiry_type.trim() : '';
  if (!ALLOWED_ENQUIRY_TYPES.has(enquiryType)) {
    return res.status(400).json({
      error: 'Invalid enquiry_type. Must be one of: visit, owner_contact, general.',
    });
  }

  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (message.length < 3 || message.length > 2000) {
    return res.status(400).json({ error: 'Message must be between 3 and 2000 characters.' });
  }

  const senderName =
    typeof body.sender_name === 'string' && body.sender_name.trim()
      ? body.sender_name.trim().slice(0, 120)
      : req.user.full_name;
  const senderPhone =
    typeof body.sender_phone === 'string' && body.sender_phone.trim()
      ? body.sender_phone.trim().slice(0, 30)
      : req.user.phone || null;

  let visitDate = null;
  let visitTime = null;
  if (enquiryType === 'visit') {
    const visitCheck = validateVisitSchedule(body.visit_date, body.visit_time);
    if (visitCheck.error) {
      return res.status(400).json({ error: visitCheck.error });
    }
    visitDate = visitCheck.visitDate;
    visitTime = visitCheck.visitTime;
  }

  let propertyId = null;
  let ownerId = null;

  if (enquiryType === 'general') {
    if (body.property_id !== undefined && body.property_id !== null && body.property_id !== '') {
      return res.status(400).json({ error: 'General enquiries cannot target a specific property.' });
    }
  } else {
    if (!isValidUuid(body.property_id)) {
      return res.status(400).json({ error: 'A valid property_id UUID is required.' });
    }
    const { data: prop, error: propErr } = await req.supabase
      .from('properties')
      .select('id, owner_id')
      .eq('id', body.property_id)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to verify property.' });
    }
    if (!prop) {
      return res.status(404).json({ error: 'Property not found or unavailable for enquiries.' });
    }
    propertyId = prop.id;
    ownerId = prop.owner_id;
  }

  try {
    const { data: inserted, error: insertErr } = await req.supabase
      .from('enquiries')
      .insert({
        property_id: propertyId,
        student_id: req.user.id,
        owner_id: ownerId,
        enquiry_type: enquiryType,
        sender_name: senderName,
        sender_email: req.user.email,
        sender_phone: senderPhone,
        visit_date: visitDate,
        visit_time: visitTime,
        message,
        status: 'new',
      })
      .select(
        'id, property_id, enquiry_type, sender_name, sender_email, sender_phone, visit_date, visit_time, message, owner_reply, replied_at, status, created_at'
      )
      .single();

    if (insertErr) {
      if (insertErr.code === '23505') {
        return res.status(409).json({
          error: 'This visit time slot is already reserved. Please choose another available slot.',
        });
      }
      return res.status(400).json({ error: insertErr.message || 'Failed to submit enquiry.' });
    }

    return res.status(201).json({
      message: 'Enquiry submitted successfully.',
      enquiry: inserted,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to submit enquiry.' });
  }
}

/**
 * GET /api/seeker/movefit
 */
async function getMovefitData(req, res) {
  try {
    const { data: profile, error: mfErr } = await req.supabase
      .from('movefit_profiles')
      .select('*')
      .eq('user_id', req.user.id)
      .maybeSingle();

    if (mfErr) {
      return res.status(500).json({ error: 'Failed to load MoveFit preferences.' });
    }

    if (!profile) {
      return res.status(200).json({
        profile: null,
        matches: [],
        disclaimer: MOVEFIT_DISCLAIMER,
      });
    }

    let propQuery = req.supabase
      .from('properties')
      .select(PROPERTY_SELECT)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false);

    if (profile.preferred_city && profile.preferred_city.trim()) {
      propQuery = propQuery.ilike('city', `%${profile.preferred_city.trim()}%`);
    }
    if (profile.preferred_type && profile.preferred_type !== 'All') {
      propQuery = propQuery.eq('type', profile.preferred_type);
    }
    if (profile.preferred_gender && profile.preferred_gender !== 'All') {
      propQuery = propQuery.eq('gender', profile.preferred_gender);
    }

    const { data: propsData, error: propsErr } = await propQuery.limit(20);
    if (propsErr) {
      return res.status(500).json({ error: 'Failed to evaluate MoveFit matches.' });
    }

    const formatted = (propsData || []).map(formatProperty);
    const signed = await attachSignedUrlsToProperties(formatted, req.supabase);

    const matches = signed
      .map((prop) => ({
        property: prop,
        movefit: calculateMovefitScore(prop, profile),
      }))
      .sort((a, b) => b.movefit.totalScore - a.movefit.totalScore);

    return res.status(200).json({
      profile,
      matches,
      disclaimer: MOVEFIT_DISCLAIMER,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to compute MoveFit suitability.' });
  }
}

/**
 * PUT /api/seeker/movefit
 */
async function upsertMovefitProfile(req, res) {
  const body = req.body || {};
  const monthlyAllowance = Number.parseInt(String(body.monthly_allowance), 10);
  const maxRentBudget = Number.parseInt(String(body.max_rent_budget), 10);

  if (!Number.isFinite(monthlyAllowance) || monthlyAllowance <= 0) {
    return res.status(400).json({ error: 'Monthly allowance must be a positive number.' });
  }
  if (!Number.isFinite(maxRentBudget) || maxRentBudget <= 0) {
    return res.status(400).json({ error: 'Max rent budget must be a positive number.' });
  }

  const preferredType =
    typeof body.preferred_type === 'string' && ALLOWED_MOVEFIT_TYPES.has(body.preferred_type.trim())
      ? body.preferred_type.trim()
      : 'All';

  const preferredGender =
    typeof body.preferred_gender === 'string' && ALLOWED_MOVEFIT_GENDERS.has(body.preferred_gender.trim())
      ? body.preferred_gender.trim()
      : 'All';

  const preferredCity =
    typeof body.preferred_city === 'string' && body.preferred_city.trim()
      ? body.preferred_city.trim().slice(0, 80)
      : null;

  const preferredAmenities = Array.isArray(body.preferred_amenities)
    ? body.preferred_amenities.map((a) => String(a).trim()).filter(Boolean).slice(0, 20)
    : [];

  const mealsRequired = Boolean(body.meals_required);

  try {
    const { data: savedProfile, error: upsertErr } = await req.supabase
      .from('movefit_profiles')
      .upsert(
        {
          user_id: req.user.id,
          monthly_allowance: monthlyAllowance,
          max_rent_budget: maxRentBudget,
          preferred_city: preferredCity,
          preferred_type: preferredType,
          preferred_gender: preferredGender,
          preferred_amenities: preferredAmenities,
          meals_required: mealsRequired,
        },
        { onConflict: 'user_id' }
      )
      .select('*')
      .single();

    if (upsertErr) {
      return res.status(400).json({ error: upsertErr.message || 'Failed to save MoveFit preferences.' });
    }

    return res.status(200).json({
      message: 'MoveFit preferences saved successfully.',
      profile: savedProfile,
      disclaimer: MOVEFIT_DISCLAIMER,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to save MoveFit preferences.' });
  }
}

/**
 * GET /api/properties/:id/visit-slots?date=YYYY-MM-DD
 * Calls public.get_unavailable_visit_slots(uuid, date) RPC to return available & booked slots (zero PII).
 */
async function getPropertyVisitSlots(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const rawCandidate = typeof req.query?.date === 'string'
    ? req.query.date
    : (typeof req.query?.visit_date === 'string' ? req.query.visit_date : '');
  const rawDate = rawCandidate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return res.status(400).json({ error: 'A valid date query parameter (YYYY-MM-DD) is required.' });
  }

  try {
    const { data, error } = await req.supabase.rpc('get_unavailable_visit_slots', {
      p_property_id: id,
      p_visit_date: rawDate,
    });

    if (error) {
      const msg = error.message || 'Unable to load visit slots.';
      const status = msg.toLowerCase().includes('not available') ? 404 : 400;
      return res.status(status).json({ error: msg });
    }

    const unavailable = new Set((data || []).map((row) => row.visit_time).filter(Boolean));
    return res.status(200).json({
      date: rawDate,
      slots: APPROVED_VISIT_SLOTS.map((slot) => {
        const isBooked = unavailable.has(slot);
        const scheduleCheck = validateVisitSchedule(rawDate, slot);
        const isPast = Boolean(scheduleCheck.error);
        return {
          slot,
          available: !isBooked && !isPast,
          unavailable_reason: isBooked ? 'booked' : (isPast ? 'past' : null),
        };
      }),
      unavailableSlots: [...unavailable],
    });
  } catch {
    return res.status(500).json({ error: 'Unable to check visit slot availability.' });
  }
}

module.exports = {
  getSeekerOverview,
  listSeekerFavorites,
  addSeekerFavorite,
  removeSeekerFavorite,
  listSeekerEnquiries,
  createSeekerEnquiry,
  getPropertyVisitSlots,
  getMovefitData,
  upsertMovefitProfile,
};
