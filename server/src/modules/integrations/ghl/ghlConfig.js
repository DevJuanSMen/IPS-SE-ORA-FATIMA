/**
 * GoHighLevel (HighLevel) API v2 configuration.
 *
 * We integrate as an OAuth 2.0 Marketplace App: each organization connects one GHL
 * sub-account (Location), and we store location-level access/refresh tokens.
 *
 * All values are overridable via env so the actual Marketplace app credentials can be
 * wired in later without code changes. Create the app at https://marketplace.gohighlevel.com
 * (developer account), set the redirect URI to GHL_REDIRECT_URI, and request the scopes below.
 */

const MARKETPLACE_BASE =
  process.env.GHL_MARKETPLACE_URL || 'https://marketplace.gohighlevel.com';
const API_BASE =
  process.env.GHL_API_BASE || 'https://services.leadconnectorhq.com';

// Default scopes for messaging (Meta: WhatsApp/FB/IG) + calendar + contacts. Adjust
// to match exactly what the Marketplace app is granted.
const DEFAULT_SCOPES = [
  'contacts.readonly', 'contacts.write',
  'conversations.readonly', 'conversations.write',
  'conversations/message.readonly', 'conversations/message.write',
  'calendars.readonly', 'calendars.write',
  'calendars/events.readonly', 'calendars/events.write',
  'locations.readonly',
  'users.readonly',
];

module.exports = {
  MARKETPLACE_BASE,
  API_BASE,
  API_VERSION: process.env.GHL_API_VERSION || '2021-07-28',
  CLIENT_ID: process.env.GHL_CLIENT_ID || '',
  CLIENT_SECRET: process.env.GHL_CLIENT_SECRET || '',
  REDIRECT_URI: process.env.GHL_REDIRECT_URI || '',
  SCOPES: (process.env.GHL_SCOPES || DEFAULT_SCOPES.join(' ')).trim(),
  AUTHORIZE_URL: `${MARKETPLACE_BASE}/oauth/chooselocation`,
  TOKEN_URL: `${API_BASE}/oauth/token`,
  // Treat a token as expired this many ms before its real expiry (refresh margin).
  REFRESH_SKEW_MS: 60 * 1000,
  isConfigured() {
    return Boolean(this.CLIENT_ID && this.CLIENT_SECRET && this.REDIRECT_URI);
  },
};
