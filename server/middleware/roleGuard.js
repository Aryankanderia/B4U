/**
 * Restricts route access to users whose database profile role matches one of
 * the allowed roles ('student', 'owner', 'admin').
 */
const ALLOWED_ADMIN_EMAIL = 'tomararyan86627@gmail.com';

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Authentication required.',
      });
    }

    if (!allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
    }

    if (
      req.user.role === 'admin' &&
      String(req.user.email || '').trim().toLowerCase() !== ALLOWED_ADMIN_EMAIL
    ) {
      return res.status(403).json({
        error: 'Administrator access is restricted to the authorized administrator account.',
      });
    }

    return next();
  };
}

module.exports = { requireRole };
