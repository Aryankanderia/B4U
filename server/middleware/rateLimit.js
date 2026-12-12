const buckets = new Map();

/**
 * Lightweight in-memory rate limiter for authentication endpoints.
 */
function createRateLimiter({ windowMs = 5 * 60 * 1000, maxRequests = 15, keyPrefix = 'auth', message } = {}) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();

    let entry = buckets.get(key);
    if (!entry || now > entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
    }

    entry.count += 1;
    buckets.set(key, entry);

    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (now > v.resetAt) buckets.delete(k);
      }
    }

    if (entry.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.set('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: message || `Too many requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
    }

    return next();
  };
}

module.exports = { createRateLimiter };
