/**
 * GoHighLevel OAuth + API client service.
 *
 * Responsibilities:
 *  - Build the OAuth authorize URL and exchange the authorization code for tokens.
 *  - Persist per-organization tokens (encrypted) in `ghl_integrations`.
 *  - Hand out an authenticated axios client that auto-refreshes the access token.
 *
 * One GHL Location per organization (see db/foundations.js). All API calls here are
 * made with that Location's token, so they are inherently tenant-scoped.
 */

const axios = require('axios');
const qs = require('querystring');
const db = require('../../../db');
const cfg = require('./ghlConfig');
const { encrypt, decrypt } = require('../../../utils/crypto');

/** Build the URL the admin is redirected to in order to authorize a Location. */
function buildAuthUrl(state) {
  const params = qs.stringify({
    response_type: 'code',
    redirect_uri: cfg.REDIRECT_URI,
    client_id: cfg.CLIENT_ID,
    scope: cfg.SCOPES,
    state,
  });
  return `${cfg.AUTHORIZE_URL}?${params}`;
}

/** Low-level token request (authorization_code or refresh_token grant). */
async function requestToken(grantFields) {
  const body = qs.stringify({
    client_id: cfg.CLIENT_ID,
    client_secret: cfg.CLIENT_SECRET,
    user_type: 'Location',
    redirect_uri: cfg.REDIRECT_URI,
    ...grantFields,
  });
  const { data } = await axios.post(cfg.TOKEN_URL, body, {
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    timeout: 20000,
  });
  return data; // { access_token, refresh_token, expires_in, scope, locationId, companyId, userType, ... }
}

function expiryFromNow(expiresInSec) {
  return new Date(Date.now() + (Number(expiresInSec) || 0) * 1000);
}

/** Upsert the encrypted token set for an organization. */
async function saveTokens(organizationId, tok) {
  await db.query(
    `INSERT INTO ghl_integrations
        (organization_id, company_id, location_id, access_token, refresh_token,
         token_expires_at, scopes, user_type, status, last_error, connected_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'connected', NULL, NOW(), NOW())
     ON CONFLICT (organization_id) DO UPDATE SET
        company_id = EXCLUDED.company_id,
        location_id = EXCLUDED.location_id,
        access_token = EXCLUDED.access_token,
        refresh_token = EXCLUDED.refresh_token,
        token_expires_at = EXCLUDED.token_expires_at,
        scopes = EXCLUDED.scopes,
        user_type = EXCLUDED.user_type,
        status = 'connected',
        last_error = NULL,
        connected_at = COALESCE(ghl_integrations.connected_at, NOW()),
        updated_at = NOW()`,
    [
      organizationId,
      tok.companyId || null,
      tok.locationId || null,
      encrypt(tok.access_token),
      encrypt(tok.refresh_token),
      expiryFromNow(tok.expires_in),
      tok.scope || cfg.SCOPES,
      tok.userType || 'Location',
    ]
  );
}

/** Exchange an OAuth authorization code and store the resulting tokens. */
async function exchangeCode(organizationId, code) {
  const tok = await requestToken({ grant_type: 'authorization_code', code });
  await saveTokens(organizationId, tok);
  return tok;
}

/** Fetch the raw integration row for an organization (tokens still encrypted). */
async function getIntegration(organizationId) {
  const { rows } = await db.query(
    `SELECT * FROM ghl_integrations WHERE organization_id = $1`,
    [organizationId]
  );
  return rows[0] || null;
}

/** Refresh and persist the access token using the stored refresh token. */
async function refresh(organizationId, integration) {
  const row = integration || (await getIntegration(organizationId));
  if (!row || !row.refresh_token) {
    throw new Error('No hay refresh_token almacenado para esta organización');
  }
  try {
    const tok = await requestToken({
      grant_type: 'refresh_token',
      refresh_token: decrypt(row.refresh_token),
    });
    // Preserve location/company if the refresh response omits them.
    tok.locationId = tok.locationId || row.location_id;
    tok.companyId = tok.companyId || row.company_id;
    await saveTokens(organizationId, tok);
    return decrypt((await getIntegration(organizationId)).access_token);
  } catch (err) {
    await db.query(
      `UPDATE ghl_integrations SET status = 'error', last_error = $2, updated_at = NOW()
        WHERE organization_id = $1`,
      [organizationId, (err.response && JSON.stringify(err.response.data)) || err.message]
    );
    throw err;
  }
}

/** Return a currently-valid access token, refreshing first if near expiry. */
async function getValidAccessToken(organizationId) {
  const row = await getIntegration(organizationId);
  if (!row || !row.access_token) {
    throw new Error('Organización no conectada a GoHighLevel');
  }
  const expMs = row.token_expires_at ? new Date(row.token_expires_at).getTime() : 0;
  if (!expMs || expMs - cfg.REFRESH_SKEW_MS <= Date.now()) {
    return refresh(organizationId, row);
  }
  return decrypt(row.access_token);
}

/**
 * Authenticated axios client bound to an organization's GHL Location. Retries once
 * on a 401 by forcing a token refresh.
 */
async function apiClient(organizationId) {
  const token = await getValidAccessToken(organizationId);
  const instance = axios.create({
    baseURL: cfg.API_BASE,
    timeout: 20000,
    headers: {
      Authorization: `Bearer ${token}`,
      Version: cfg.API_VERSION,
      Accept: 'application/json',
    },
  });

  instance.interceptors.response.use(
    (r) => r,
    async (error) => {
      const original = error.config || {};
      if (error.response && error.response.status === 401 && !original._retried) {
        original._retried = true;
        const fresh = await refresh(organizationId);
        original.headers = { ...original.headers, Authorization: `Bearer ${fresh}` };
        return instance.request(original);
      }
      return Promise.reject(error);
    }
  );

  return instance;
}

module.exports = {
  buildAuthUrl,
  exchangeCode,
  refresh,
  getIntegration,
  getValidAccessToken,
  apiClient,
};
