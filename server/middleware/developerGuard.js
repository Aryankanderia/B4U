const DEVELOPER_ADMIN_UUID =
  process.env.DEVELOPER_ADMIN_UUID?.trim() || '90b54277-461d-498a-bd2e-72a81a491ddf';

/**
 * Restricts Developer Control Center endpoints exclusively to the authorized
 * application owner's UUID AND authoritative `admin` role.
 */
function requireDeveloper(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  if (req.user.role !== 'admin' || req.user.id !== DEVELOPER_ADMIN_UUID) {
    return res.status(403).json({
      error: 'Developer Control Center access is restricted to the authorized application owner.',
    });
  }

  return next();
}

module.exports = { requireDeveloper };
