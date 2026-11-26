/**
 * Per-organization bot configuration, all editable from the admin panel.
 *
 * Stored in the `settings` table (org-scoped key/value) as JSON under two keys:
 *   - `bot_hours`: attention-hours window. The bot runs FULL (booking engine) inside
 *     [fullStart, fullEnd) and only gives general info + hands off to an advisor
 *     outside it. The window may cross midnight (e.g. 18:00 -> 09:00).
 *   - `bot_info`: the general information the bot serves during the info window
 *     (atención, precios, servicios, horarios, direcciones).
 */

const db = require('../db');

const DEFAULT_HOURS = {
  enabled: true,
  timezone: process.env.DEFAULT_TIMEZONE || 'America/Bogota',
  fullStart: '18:00', // bot attends fully from 6pm...
  fullEnd: '09:00',   // ...to 9am (crosses midnight)
  everyday: true,
};

const DEFAULT_INFO = {
  general: '',
  prices: '',
  services: '',
  hours: '',
  addresses: '',
  handoffMessage: 'En un momento un asesor continuará tu atención. 🙌',
};

const KEYS = { hours: 'bot_hours', info: 'bot_info' };

function parse(value, fallback) {
  if (!value) return fallback;
  try { return { ...fallback, ...JSON.parse(value) }; } catch { return fallback; }
}

/** Current config for an org (defaults merged with stored overrides). */
async function getConfig(organizationId) {
  const { rows } = await db.query(
    `SELECT key, value FROM settings WHERE organization_id = $1 AND key = ANY($2)`,
    [organizationId, [KEYS.hours, KEYS.info]]
  );
  const byKey = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  return {
    hours: parse(byKey[KEYS.hours], DEFAULT_HOURS),
    info: parse(byKey[KEYS.info], DEFAULT_INFO),
  };
}

async function setSection(organizationId, key, patchObj) {
  await db.query(
    `INSERT INTO settings (organization_id, key, value, updated_at)
     VALUES ($1, $2, $3, NOW())
     ON CONFLICT (organization_id, key)
     DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [organizationId, key, JSON.stringify(patchObj)]
  );
}

/** Persist hours and/or info (each a full object; caller merges before saving). */
async function saveConfig(organizationId, { hours, info }) {
  if (hours) await setSection(organizationId, KEYS.hours, { ...DEFAULT_HOURS, ...hours });
  if (info) await setSection(organizationId, KEYS.info, { ...DEFAULT_INFO, ...info });
  return getConfig(organizationId);
}

function toMinutes(hhmm) {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/** Current wall-clock minutes-of-day in a given IANA timezone. */
function nowMinutesInTz(timezone, date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, hour12: false, hour: '2-digit', minute: '2-digit',
  }).formatToParts(date);
  const h = Number(parts.find((p) => p.type === 'hour').value);
  const m = Number(parts.find((p) => p.type === 'minute').value);
  return (h % 24) * 60 + m;
}

/** True when `now` falls inside the full-bot window (handles midnight wrap). */
function isFullBotWindow(hours, date = new Date()) {
  if (!hours || hours.enabled === false) return false;
  const start = toMinutes(hours.fullStart);
  const end = toMinutes(hours.fullEnd);
  const now = nowMinutesInTz(hours.timezone || DEFAULT_HOURS.timezone, date);
  if (start === end) return true; // 24h
  return start < end ? (now >= start && now < end) : (now >= start || now < end);
}

module.exports = { getConfig, saveConfig, isFullBotWindow, DEFAULT_HOURS, DEFAULT_INFO };
