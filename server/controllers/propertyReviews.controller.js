const { supabase, isSupabaseConfigured } = require('../config/supabase');
const { isValidUuid } = require('../validators/property.validator');

/**
 * GET /api/properties/:id/reviews
 * Public reviews list for an approved, available, non-archived property.
 */
async function listPropertyReviews(req, res) {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Database service is not configured.' });
  }

  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  try {
    const { data: prop, error: propErr } = await supabase
      .from('properties')
      .select('id, rating, reviews_count')
      .eq('id', id)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to load property.' });
    }
    if (!prop) {
      return res.status(404).json({ error: 'Property not found.' });
    }

    const { data: reviews, error: revErr } = await supabase
      .from('property_reviews')
      .select('id, property_id, user_id, rating, comment, created_at, updated_at')
      .eq('property_id', id)
      .order('created_at', { ascending: false });

    if (revErr) {
      return res.status(500).json({ error: 'Failed to load property reviews.' });
    }

    return res.status(200).json({
      rating: prop.rating !== null && prop.rating !== undefined ? Number(prop.rating) : null,
      reviews_count: prop.reviews_count ?? 0,
      reviews: (reviews || []).map((r) => ({
        id: r.id,
        property_id: r.property_id,
        user_id: r.user_id,
        reviewer_name: 'Verified Property Seeker',
        rating: r.rating,
        comment: r.comment,
        created_at: r.created_at,
        updated_at: r.updated_at,
      })),
    });
  } catch {
    return res.status(500).json({ error: 'Unable to fetch property reviews.' });
  }
}

/**
 * POST /api/properties/:id/reviews
 * Allows authenticated Property Seekers ('student') to submit or update their review on an approved listing.
 */
async function upsertPropertyReview(req, res) {
  const { id } = req.params;
  if (!isValidUuid(id)) {
    return res.status(400).json({ error: 'Invalid property ID format.' });
  }

  const body = req.body || {};
  const rating = Number(body.rating);
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return res.status(400).json({ error: 'Rating must be a whole number between 1 and 5.' });
  }
  if (comment.length < 5 || comment.length > 1000) {
    return res.status(400).json({ error: 'Review comment must be between 5 and 1000 characters.' });
  }

  try {
    const { data: prop, error: propErr } = await req.supabase
      .from('properties')
      .select('id')
      .eq('id', id)
      .eq('approval_status', 'approved')
      .eq('is_available', true)
      .eq('is_archived', false)
      .maybeSingle();

    if (propErr) {
      return res.status(500).json({ error: 'Failed to verify property.' });
    }
    if (!prop) {
      return res.status(404).json({ error: 'Only approved, available properties can be reviewed.' });
    }

    const { data: saved, error: saveErr } = await req.supabase
      .from('property_reviews')
      .upsert(
        {
          property_id: id,
          user_id: req.user.id,
          rating,
          comment,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'property_id,user_id' }
      )
      .select('id, property_id, user_id, rating, comment, created_at, updated_at')
      .single();

    if (saveErr || !saved) {
      return res.status(400).json({ error: saveErr?.message || 'Unable to save review.' });
    }

    const { data: updatedProp } = await req.supabase
      .from('properties')
      .select('rating, reviews_count')
      .eq('id', id)
      .single();

    return res.status(201).json({
      message: 'Review saved successfully.',
      review: {
        ...saved,
        reviewer_name: req.user.full_name || 'Verified User',
      },
      rating:
        updatedProp?.rating !== null && updatedProp?.rating !== undefined
          ? Number(updatedProp.rating)
          : null,
      reviews_count: updatedProp?.reviews_count ?? 0,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to submit review.' });
  }
}

/**
 * DELETE /api/properties/:id/reviews/:reviewId
 * Allows a Property Seeker to delete their own review.
 */
async function deletePropertyReview(req, res) {
  const { id, reviewId } = req.params;
  if (!isValidUuid(id) || !isValidUuid(reviewId)) {
    return res.status(400).json({ error: 'Invalid property or review ID format.' });
  }

  try {
    const { data: deleted, error: delErr } = await req.supabase
      .from('property_reviews')
      .delete()
      .eq('id', reviewId)
      .eq('property_id', id)
      .eq('user_id', req.user.id)
      .select('id')
      .maybeSingle();

    if (delErr) {
      return res.status(400).json({ error: delErr.message || 'Failed to delete review.' });
    }
    if (!deleted) {
      return res.status(404).json({ error: 'Review not found or permission denied.' });
    }

    const { data: updatedProp } = await req.supabase
      .from('properties')
      .select('rating, reviews_count')
      .eq('id', id)
      .single();

    return res.status(200).json({
      message: 'Review deleted successfully.',
      rating:
        updatedProp?.rating !== null && updatedProp?.rating !== undefined
          ? Number(updatedProp.rating)
          : null,
      reviews_count: updatedProp?.reviews_count ?? 0,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to delete review.' });
  }
}

module.exports = {
  listPropertyReviews,
  upsertPropertyReview,
  deletePropertyReview,
};
