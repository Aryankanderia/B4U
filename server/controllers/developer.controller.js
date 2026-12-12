const { supabaseService, isSupabaseConfigured } = require('../config/supabase');
const { version: APP_VERSION } = require('../../package.json');

const ALLOWED_ROLE_FILTERS = new Set(['all', 'admin', 'owner', 'student']);

/**
 * GET /api/developer/access
 * Confirms exclusive access after requireAuth + requireDeveloper.
 */
function getDeveloperAccess(req, res) {
  return res.status(200).json({ allowed: true });
}

/**
 * GET /api/developer/overview
 * Returns read-only Application Overview metrics and System Health diagnostics.
 */
async function getDeveloperOverview(req, res) {
  const startedAt = Date.now();
  let supabaseHealthy = false;
  let dbLatencyMs = null;

  try {
    const [propsRes, enqRes, favRes] = await Promise.all([
      req.supabase.from('properties').select('id, approval_status'),
      req.supabase.from('enquiries').select('id', { count: 'exact', head: true }),
      req.supabase.from('favorites').select('id', { count: 'exact', head: true }),
    ]);

    dbLatencyMs = Date.now() - startedAt;

    if (propsRes.error || enqRes.error || favRes.error) {
      return res.status(500).json({ error: 'Failed to load developer overview metrics.' });
    }

    supabaseHealthy = true;
    const props = propsRes.data || [];

    return res.status(200).json({
      applicationOverview: {
        totalProperties: props.length,
        pendingProperties: props.filter((p) => p.approval_status === 'pending').length,
        approvedProperties: props.filter((p) => p.approval_status === 'approved').length,
        rejectedProperties: props.filter((p) => p.approval_status === 'rejected').length,
        totalEnquiries: enqRes.count ?? 0,
        totalFavorites: favRes.count ?? 0,
      },
      systemHealth: {
        backendStatus: 'ok',
        apiStatus: 'ok',
        supabaseConfigured: Boolean(isSupabaseConfigured),
        supabaseConnectivity: supabaseHealthy ? 'connected' : 'error',
        dbLatencyMs,
        applicationVersion: APP_VERSION || '2.0.0',
        timestamp: new Date().toISOString(),
      },
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load developer overview.' });
  }
}

/**
 * GET /api/developer/users
 * Read-only user directory with role counts, search, and role filtering.
 * Never returns passwords, password hashes, or auth tokens.
 */
async function listDeveloperUsers(req, res) {
  try {
    const roleFilter = String(req.query?.role || 'all').trim().toLowerCase();
    if (!ALLOWED_ROLE_FILTERS.has(roleFilter)) {
      return res.status(400).json({ error: 'Invalid role filter. Expected all, admin, owner, or student.' });
    }
    const searchTerm = typeof req.query?.search === 'string' ? req.query.search.trim().toLowerCase() : '';

    const { data: profiles, error } = await req.supabase
      .from('profiles')
      .select('id, full_name, email, role, created_at')
      .order('created_at', { ascending: false });

    if (error) {
      return res.status(500).json({ error: 'Failed to load user directory.' });
    }

    const allProfiles = profiles || [];
    const counts = {
      total: allProfiles.length,
      admin: allProfiles.filter((u) => u.role === 'admin').length,
      owner: allProfiles.filter((u) => u.role === 'owner').length,
      student: allProfiles.filter((u) => u.role === 'student').length,
    };

    // Enrich genuine email verification status from Supabase Auth (RPC locked to owner admin UUID, or service client)
    const verifiedMap = new Map();
    verifiedMap.set(req.user.id, Boolean(req.user.email_verified));
    let verificationSource = 'self_only';

    try {
      const { data: rpcRows, error: rpcErr } = await req.supabase.rpc(
        'get_developer_user_verification'
      );
      if (!rpcErr && Array.isArray(rpcRows)) {
        verificationSource = 'supabase_auth_rpc';
        for (const row of rpcRows) {
          if (row?.id) {
            verifiedMap.set(row.id, Boolean(row.email_verified));
          }
        }
      }
    } catch {
      // Fallback to service client or self_only if RPC is unavailable
    }

    if (verificationSource === 'self_only' && supabaseService) {
      try {
        const { data: authList, error: authErr } = await supabaseService.auth.admin.listUsers({
          page: 1,
          perPage: 1000,
        });
        if (!authErr && Array.isArray(authList?.users)) {
          verificationSource = 'supabase_auth_admin';
          for (const au of authList.users) {
            verifiedMap.set(au.id, Boolean(au.email_confirmed_at || au.confirmed_at));
          }
        }
      } catch {
        // Keep self_only fallback without failing directory load
      }
    }

    let users = allProfiles.map((u) => ({
      id: u.id,
      full_name: u.full_name || '—',
      email: u.email || '—',
      role: u.role,
      email_verified: verifiedMap.has(u.id) ? verifiedMap.get(u.id) : null,
      created_at: u.created_at,
    }));

    if (roleFilter !== 'all') {
      users = users.filter((u) => u.role === roleFilter);
    }

    if (searchTerm) {
      users = users.filter(
        (u) =>
          String(u.id).toLowerCase().includes(searchTerm) ||
          String(u.full_name).toLowerCase().includes(searchTerm) ||
          String(u.email).toLowerCase().includes(searchTerm)
      );
    }

    return res.status(200).json({
      counts,
      verificationSource,
      users,
    });
  } catch {
    return res.status(500).json({ error: 'Unable to load user directory.' });
  }
}

module.exports = {
  getDeveloperAccess,
  getDeveloperOverview,
  listDeveloperUsers,
};
