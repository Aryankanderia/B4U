const express = require('express');
const { supabase, isSupabaseConfigured, checkSupabaseConnection } = require('../config/supabase');

const router = express.Router();

/**
 * GET /api/health
 * Basic liveness and environment readiness check for the B4Umove backend.
 */
router.get('/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'b4umove-api',
    supabaseConfigured: isSupabaseConfigured,
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/health/supabase
 * Verifies live connectivity to the configured Supabase project without mutating data.
 */
router.get('/health/supabase', async (req, res) => {
  const result = await checkSupabaseConnection();

  if (!result.ok) {
    return res.status(503).json({
      status: 'error',
      service: 'supabase',
      connected: false,
      message: result.message,
      timestamp: new Date().toISOString(),
    });
  }

  return res.status(200).json({
    status: 'ok',
    service: 'supabase',
    connected: true,
    message: result.message,
    timestamp: new Date().toISOString(),
  });
});

/**
 * GET /api/public-stats
 * Returns real aggregate platform counts (monthly Seekers & Owners excluding Developer/Admin,
 * plus live verified listings) from Supabase.
 */
router.get('/public-stats', async (req, res) => {
  if (!isSupabaseConfigured || !supabase) {
    return res.status(503).json({ error: 'Statistics service is not configured.' });
  }

  try {
    const { data, error } = await supabase.rpc('get_public_platform_stats');
    if (error) {
      return res.status(500).json({ error: 'Unable to load platform statistics.' });
    }
    const row = Array.isArray(data) ? data[0] : data;
    return res.status(200).json({
      monthlyUsers: Number(row?.monthly_users ?? 0),
      verifiedListings: Number(row?.verified_listings ?? 0),
      avgRating:
        row?.avg_rating !== null && row?.avg_rating !== undefined
          ? Number(row.avg_rating)
          : null,
      totalReviews: Number(row?.total_reviews ?? 0),
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load platform statistics.' });
  }
});

module.exports = router;
