/**
 * Baseline security headers on every API response. The frontend is a separate
 * static site; its CSP is set on that service. These harden the API itself.
 */
export function securityHeaders(req, res, next) {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('X-Frame-Options', 'DENY');
  res.set('Referrer-Policy', 'no-referrer');
  // Same-site: photos are fetched by the frontend on the shared itadaki17.tech site.
  res.set('Cross-Origin-Resource-Policy', 'same-site');
  // The API itself never needs these powerful features.
  res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
}
