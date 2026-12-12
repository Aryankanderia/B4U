const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_TYPES = ['PG', 'Flat', 'Hostel', 'Room'];
const ALLOWED_GENDERS = ['Boys', 'Girls', 'Co-ed', 'Family / Bachelors'];
const FORBIDDEN_MODERATION_FIELDS = [
  'owner_id',
  'approval_status',
  'is_verified',
  'verified',
  'featured',
  'rating',
  'reviews_count',
  'id',
  'created_at',
  'updated_at',
];

function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

/**
 * Checks if the payload attempts to set or modify protected moderation/ownership fields.
 */
function findForbiddenFields(body) {
  if (!body || typeof body !== 'object') return [];
  return FORBIDDEN_MODERATION_FIELDS.filter((field) =>
    Object.prototype.hasOwnProperty.call(body, field)
  );
}

function normalizeAmenities(raw) {
  if (raw === undefined) return undefined;
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return null;
}

/**
 * Validates payload for POST /api/properties.
 */
function validateCreateProperty(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const forbidden = findForbiddenFields(body);
  if (forbidden.length > 0) {
    return {
      status: 403,
      error: `Cannot supply protected field(s): ${forbidden.join(', ')}.`,
    };
  }

  const name = typeof body.name === 'string' ? body.name.trim() : '';
  const description = typeof body.description === 'string' ? body.description.trim() : '';
  const type = typeof body.type === 'string' ? body.type.trim() : '';
  const location = typeof body.location === 'string' ? body.location.trim() : '';
  const city = typeof body.city === 'string' ? body.city.trim() : '';
  const gender = typeof body.gender === 'string' ? body.gender.trim() : '';
  const sharing = typeof body.sharing === 'string' ? body.sharing.trim() : '';
  const meals = typeof body.meals === 'string' ? body.meals.trim() : '';
  const curfew = typeof body.curfew === 'string' ? body.curfew.trim() : '';
  const distance = typeof body.distance === 'string' ? body.distance.trim() : '';

  const price = Number(body.price);
  const deposit = body.deposit === undefined || body.deposit === '' ? 0 : Number(body.deposit);
  const distanceMeters =
    body.distance_meters === undefined || body.distance_meters === null || body.distance_meters === ''
      ? null
      : Number(body.distance_meters);

  if (!name) return { error: 'Property name is required.' };
  if (!description) return { error: 'Property description is required.' };
  if (!ALLOWED_TYPES.includes(type)) {
    return { error: `Property type must be one of: ${ALLOWED_TYPES.join(', ')}.` };
  }
  if (!location) return { error: 'Location is required.' };
  if (!city) return { error: 'City is required.' };
  if (!Number.isInteger(price) || price <= 0) {
    return { error: 'Monthly rent (price) must be a positive integer.' };
  }
  if (!Number.isInteger(deposit) || deposit < 0) {
    return { error: 'Deposit must be a non-negative integer.' };
  }
  if (!ALLOWED_GENDERS.includes(gender)) {
    return { error: `Gender must be one of: ${ALLOWED_GENDERS.join(', ')}.` };
  }
  if (!sharing) return { error: 'Sharing details are required.' };
  if (!meals) return { error: 'Meal information is required.' };
  if (!curfew) return { error: 'Curfew information is required.' };
  if (!distance) return { error: 'Distance label is required.' };
  if (distanceMeters !== null && (!Number.isInteger(distanceMeters) || distanceMeters < 0)) {
    return { error: 'distance_meters must be a non-negative integer.' };
  }

  const amenities = normalizeAmenities(body.amenities ?? []);
  if (amenities === null) {
    return { error: 'Amenities must be an array of strings or comma-separated text.' };
  }

  const isAvailable = body.is_available === undefined ? true : Boolean(body.is_available);

  return {
    data: {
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
      distance_meters: distanceMeters,
      amenities,
      is_available: isAvailable,
    },
  };
}

/**
 * Validates partial update payload for PATCH /api/properties/:id.
 */
function validateUpdateProperty(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Request body must be a JSON object.' };
  }

  const forbidden = findForbiddenFields(body);
  if (forbidden.length > 0) {
    return {
      status: 403,
      error: `Cannot modify protected field(s): ${forbidden.join(', ')}.`,
    };
  }

  const updates = {};

  const stringFields = ['name', 'description', 'location', 'city', 'sharing', 'meals', 'curfew', 'distance'];
  for (const field of stringFields) {
    if (body[field] !== undefined) {
      if (typeof body[field] !== 'string' || !body[field].trim()) {
        return { error: `${field} must be a non-empty string.` };
      }
      updates[field] = body[field].trim();
    }
  }

  if (body.type !== undefined) {
    const type = typeof body.type === 'string' ? body.type.trim() : '';
    if (!ALLOWED_TYPES.includes(type)) {
      return { error: `Property type must be one of: ${ALLOWED_TYPES.join(', ')}.` };
    }
    updates.type = type;
  }

  if (body.gender !== undefined) {
    const gender = typeof body.gender === 'string' ? body.gender.trim() : '';
    if (!ALLOWED_GENDERS.includes(gender)) {
      return { error: `Gender must be one of: ${ALLOWED_GENDERS.join(', ')}.` };
    }
    updates.gender = gender;
  }

  if (body.price !== undefined) {
    const price = Number(body.price);
    if (!Number.isInteger(price) || price <= 0) {
      return { error: 'Monthly rent (price) must be a positive integer.' };
    }
    updates.price = price;
  }

  if (body.deposit !== undefined) {
    const deposit = Number(body.deposit);
    if (!Number.isInteger(deposit) || deposit < 0) {
      return { error: 'Deposit must be a non-negative integer.' };
    }
    updates.deposit = deposit;
  }

  if (body.distance_meters !== undefined) {
    if (body.distance_meters === null || body.distance_meters === '') {
      updates.distance_meters = null;
    } else {
      const dm = Number(body.distance_meters);
      if (!Number.isInteger(dm) || dm < 0) {
        return { error: 'distance_meters must be a non-negative integer.' };
      }
      updates.distance_meters = dm;
    }
  }

  if (body.amenities !== undefined) {
    const amenities = normalizeAmenities(body.amenities);
    if (amenities === null) {
      return { error: 'Amenities must be an array of strings or comma-separated text.' };
    }
    updates.amenities = amenities;
  }

  if (body.is_available !== undefined) {
    if (typeof body.is_available !== 'boolean') {
      return { error: 'is_available must be a boolean.' };
    }
    updates.is_available = body.is_available;
  }

  if (body.is_archived !== undefined) {
    if (typeof body.is_archived !== 'boolean') {
      return { error: 'is_archived must be a boolean.' };
    }
    updates.is_archived = body.is_archived;
  }

  if (Object.keys(updates).length === 0) {
    return { error: 'No valid updatable fields provided.' };
  }

  return { data: updates };
}

module.exports = {
  isValidUuid,
  validateCreateProperty,
  validateUpdateProperty,
};
