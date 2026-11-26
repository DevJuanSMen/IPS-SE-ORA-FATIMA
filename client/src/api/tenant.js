// Resolves the current organization (tenant) slug for the SPA.
//
// In production each clinic is served from its own subdomain (clinica.tuapp.com),
// so the slug comes from the hostname. In local dev there is no subdomain, so we
// support an override via `?org=slug` (persisted to localStorage) or the
// VITE_DEV_ORG_SLUG env var. The slug is sent to the API as the `X-Org-Slug`
// header (see api/client.js).

const RESERVED = new Set(['www', 'app', 'api', 'admin', 'superadmin', 'localhost', 'portal']);

function slugFromHost(hostname) {
  if (!hostname || hostname === 'localhost') return null;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return null; // plain IP

  const parts = hostname.split('.');
  if (parts.length < 3) return null; // apex domain, no subdomain
  const label = parts[0].toLowerCase();
  if (!label || RESERVED.has(label)) return null;
  return label;
}

// Persist a `?org=` override so it survives navigation during local dev.
function readOverride() {
  try {
    const param = new URLSearchParams(window.location.search).get('org');
    if (param) {
      localStorage.setItem('org_slug', param.toLowerCase());
      return param.toLowerCase();
    }
    return localStorage.getItem('org_slug') || import.meta.env.VITE_DEV_ORG_SLUG || null;
  } catch {
    return null;
  }
}

export function getOrgSlug() {
  // Single-tenant build (one clinic on a plain domain): pin the org at build time so
  // the deployment's own subdomain is never mistaken for a tenant slug.
  if (import.meta.env.VITE_FORCE_ORG_SLUG) return String(import.meta.env.VITE_FORCE_ORG_SLUG).toLowerCase();

  const fromHost = slugFromHost(window.location.hostname);
  if (fromHost) return fromHost;
  return readOverride();
}

export function setOrgSlug(slug) {
  if (slug) localStorage.setItem('org_slug', String(slug).toLowerCase());
  else localStorage.removeItem('org_slug');
}
