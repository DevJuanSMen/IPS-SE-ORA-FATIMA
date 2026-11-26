const db = require('../db');

/**
 * Tenant resolution for the SaaS multi-tenant model.
 *
 * Resolves the current organization (tenant) for each request and attaches it as
 * `req.tenant` (the organization row) and `req.organizationId` (its id). Resolution
 * order:
 *   1. `X-Org-Slug` header        — explicit; used by the SPA in local dev where
 *                                    there is no real subdomain, and by native apps.
 *   2. Host subdomain             — production: `clinica.tuapp.com` -> slug `clinica`.
 *
 * This middleware only *attaches* the tenant when it can resolve one; it never
 * blocks a request. Use `requireTenant` to enforce presence on tenant-scoped routes,
 * and leave it off SUPERADMIN / health routes that operate across organizations.
 */

// Subdomains that never map to a tenant (apex, marketing, api, superadmin console).
const RESERVED_SUBDOMAINS = new Set(
  (process.env.RESERVED_SUBDOMAINS || 'www,app,api,admin,superadmin,localhost')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
);

// Base domain, e.g. "tuapp.com". Everything to its left is treated as the tenant slug.
const BASE_DOMAIN = (process.env.APP_BASE_DOMAIN || '').toLowerCase();

function slugFromHost(host) {
  if (!host) return null;
  const hostname = host.split(':')[0].toLowerCase(); // strip port
  if (!hostname || hostname === 'localhost') return null;

  // Plain IP address -> no subdomain routing.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return null;

  let label;
  if (BASE_DOMAIN && hostname.endsWith(`.${BASE_DOMAIN}`)) {
    label = hostname.slice(0, -(`.${BASE_DOMAIN}`.length)).split('.')[0];
  } else {
    const parts = hostname.split('.');
    if (parts.length < 3) return null; // no subdomain (apex domain)
    label = parts[0];
  }

  if (!label || RESERVED_SUBDOMAINS.has(label)) return null;
  return label;
}

/** Resolve a tenant slug from the request, without hitting the DB. */
function resolveSlug(req) {
  // Single-tenant deployments (e.g. one clinic on a plain Railway domain) pin the
  // tenant via FORCE_TENANT_SLUG so host/subdomain resolution is bypassed entirely.
  if (process.env.FORCE_TENANT_SLUG) return process.env.FORCE_TENANT_SLUG.trim().toLowerCase();

  const header = req.headers['x-org-slug'];
  if (header && typeof header === 'string' && header.trim()) {
    const s = header.trim().toLowerCase();
    if (!RESERVED_SUBDOMAINS.has(s)) return s;
  }
  return slugFromHost(req.headers.host);
}

/** Attach req.tenant / req.organizationId when a tenant can be resolved. */
const tenantResolver = async (req, res, next) => {
  try {
    const slug = resolveSlug(req);
    if (!slug) return next();

    const { rows } = await db.query(
      'SELECT * FROM organizations WHERE slug = $1 LIMIT 1',
      [slug]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: `Organización no encontrada: ${slug}` });
    }

    // Attach the tenant even if suspended. Suspension is NOT enforced here, because
    // that would block the login endpoint (and lock out the SUPERADMIN, who signs in
    // through a tenant subdomain in dev). Enforcement happens downstream: authMiddleware
    // blocks tenant users of a suspended org, and login refuses to issue their tokens.
    req.tenant = rows[0];
    req.organizationId = rows[0].id;
    next();
  } catch (err) {
    console.error('[TENANT] Resolution error:', err);
    res.status(500).json({ error: 'Error resolviendo la organización' });
  }
};

/** Guard for routes that must run inside a tenant context. */
const requireTenant = (req, res, next) => {
  if (!req.organizationId) {
    return res.status(400).json({ error: 'No se pudo determinar la organización (subdominio o X-Org-Slug)' });
  }
  next();
};

module.exports = { tenantResolver, requireTenant, resolveSlug };
