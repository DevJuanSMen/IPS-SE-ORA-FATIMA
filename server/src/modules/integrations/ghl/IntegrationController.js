/**
 * GHL integration endpoints: start the OAuth connect flow, handle the callback,
 * and report/clear connection status for an organization.
 */

const jwt = require('jsonwebtoken');
const db = require('../../../db');
const cfg = require('./ghlConfig');
const ghl = require('./ghlService');

const STATE_SECRET = process.env.JWT_SECRET || 'change-me';
const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.CLIENT_URL || '').replace(/\/$/, '');

/** Which org is this request acting on? SUPERADMIN may target any via ?organizationId. */
function targetOrgId(req) {
  if (req.user && req.user.role === 'SUPERADMIN' && req.query.organizationId) {
    return req.query.organizationId;
  }
  return req.organizationId || (req.user && req.user.organization_id) || null;
}

/** Start the OAuth flow: returns the GHL authorize URL to redirect the admin to. */
const connect = async (req, res) => {
  if (!cfg.isConfigured()) {
    return res.status(503).json({
      error: 'Integración GHL no configurada en el servidor (faltan GHL_CLIENT_ID / GHL_CLIENT_SECRET / GHL_REDIRECT_URI)',
    });
  }
  const organizationId = targetOrgId(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });

  // Signed, short-lived state carries the org through the redirect round-trip.
  const state = jwt.sign({ organizationId }, STATE_SECRET, { expiresIn: '10m' });
  const url = ghl.buildAuthUrl(state);

  // Support both a JSON response (SPA opens the URL) and a direct 302 (?redirect=1).
  if (req.query.redirect === '1') return res.redirect(url);
  res.json({ url });
};

/** OAuth callback hit by GHL in the browser. Exchanges the code, then redirects back. */
const callback = async (req, res) => {
  const { code, state } = req.query;
  const back = (ok, extra = '') =>
    FRONTEND_URL
      ? res.redirect(`${FRONTEND_URL}/superadmin?ghl=${ok ? 'connected' : 'error'}${extra}`)
      : res.status(ok ? 200 : 400).json({ ghl: ok ? 'connected' : 'error' });

  if (!code || !state) return back(false, '&reason=missing_params');

  let organizationId;
  try {
    ({ organizationId } = jwt.verify(state, STATE_SECRET));
  } catch {
    return back(false, '&reason=invalid_state');
  }

  try {
    await ghl.exchangeCode(organizationId, code);
    return back(true);
  } catch (err) {
    console.error('[GHL] OAuth callback failed:', err.response ? err.response.data : err.message);
    return back(false, '&reason=exchange_failed');
  }
};

/** Non-sensitive connection status for an organization (never returns tokens). */
const status = async (req, res) => {
  const organizationId = targetOrgId(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  try {
    const row = await ghl.getIntegration(organizationId);
    res.json({
      configured: cfg.isConfigured(),
      connected: Boolean(row && row.status === 'connected'),
      status: row ? row.status : 'disconnected',
      location_id: row ? row.location_id : null,
      scopes: row ? row.scopes : null,
      connected_at: row ? row.connected_at : null,
      last_error: row ? row.last_error : null,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

/** Remove the stored integration for an organization. */
const disconnect = async (req, res) => {
  const organizationId = targetOrgId(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  try {
    await db.query(`DELETE FROM ghl_integrations WHERE organization_id = $1`, [organizationId]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { connect, callback, status, disconnect };
