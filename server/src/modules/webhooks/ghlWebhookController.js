/**
 * GHL webhook receiver. The Marketplace app subscribes to events (InboundMessage,
 * appointment changes, ...) which GHL POSTs here. We identify the tenant from the
 * payload's `locationId`, then dispatch per event type.
 *
 * Signature: GHL signs webhook payloads; set GHL_WEBHOOK_PUBLIC_KEY (PEM) to enforce
 * verification over the raw body (captured as req.rawBody in index.js). If the key is
 * absent we skip verification but log a warning — do NOT run that way in production.
 */

const crypto = require('crypto');
const db = require('../../db');
const botBridge = require('../chatbot/ghlBotBridge');

const PUBLIC_KEY = (process.env.GHL_WEBHOOK_PUBLIC_KEY || '').replace(/\\n/g, '\n');

function verifySignature(req) {
  if (!PUBLIC_KEY) {
    console.warn('[WH] GHL_WEBHOOK_PUBLIC_KEY not set — skipping webhook signature verification');
    return true;
  }
  const signature = req.headers['x-wh-signature'];
  if (!signature || !req.rawBody) return false;
  try {
    const verifier = crypto.createVerify('SHA256');
    verifier.update(req.rawBody);
    verifier.end();
    return verifier.verify(PUBLIC_KEY, signature, 'base64');
  } catch (err) {
    console.error('[WH] Signature verification error:', err.message);
    return false;
  }
}

async function orgForLocation(locationId) {
  if (!locationId) return null;
  const { rows } = await db.query(
    `SELECT organization_id FROM ghl_integrations WHERE location_id = $1 LIMIT 1`,
    [locationId]
  );
  return rows[0] ? rows[0].organization_id : null;
}

/**
 * Drive the conversational bot for an inbound message. The bot engine logs the
 * inbound message (tenant-scoped) and replies through GHL, so we don't store it
 * separately here. Only outbound (type === 'OutboundMessage') is skipped upstream.
 */
async function handleInboundMessage(organizationId, payload) {
  await botBridge.handleInbound(organizationId, payload);
}

/** Reflect a GHL-side appointment status change into our appointments table. */
async function handleAppointmentEvent(organizationId, type, payload) {
  const eventId = payload.appointmentId || payload.id || (payload.appointment && payload.appointment.id);
  if (!eventId) return;
  const status = type === 'AppointmentDelete'
    ? 'CANCELLED'
    : mapGhlStatus(payload.appointmentStatus || (payload.appointment && payload.appointment.appointmentStatus));
  if (!status) return;
  await db.query(
    `UPDATE appointments SET status = $1, updated_at = NOW()
      WHERE organization_id = $2 AND ghl_appointment_id = $3`,
    [status, organizationId, eventId]
  );
}

function mapGhlStatus(s) {
  switch ((s || '').toLowerCase()) {
    case 'confirmed': return 'CONFIRMED';
    case 'cancelled': return 'CANCELLED';
    case 'showed': return 'CONFIRMED';
    case 'noshow': return 'NO_SHOW';
    case 'booked':
    case 'new': return 'BOOKED';
    default: return null;
  }
}

const receive = async (req, res) => {
  // Always ack fast; GHL retries on non-2xx, so only fail for auth problems.
  if (!verifySignature(req)) {
    return res.status(401).json({ error: 'invalid signature' });
  }

  const payload = req.body || {};
  const type = payload.type || payload.eventType;
  const locationId = payload.locationId || (payload.location && payload.location.id);

  res.status(200).json({ received: true }); // ack immediately

  try {
    const organizationId = await orgForLocation(locationId);
    if (!organizationId) {
      console.warn(`[WH] No organization for locationId=${locationId} (event ${type})`);
      return;
    }

    switch (type) {
      case 'InboundMessage':
        await handleInboundMessage(organizationId, payload);
        break;
      case 'AppointmentCreate':
      case 'AppointmentUpdate':
      case 'AppointmentDelete':
        await handleAppointmentEvent(organizationId, type, payload);
        break;
      default:
        // Unhandled event types are ignored (contacts, opportunities, etc.).
        break;
    }
  } catch (err) {
    console.error('[WH] Error processing webhook:', err.message);
  }
};

module.exports = { receive };
