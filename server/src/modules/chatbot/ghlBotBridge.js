/**
 * GHL → conversational bot bridge.
 *
 * Lets inbound messages received through GHL webhooks drive the SAME conversational
 * engine (WhatsAppController.handleMessage) that the legacy WhatsApp session uses,
 * without duplicating the ~1700-line booking state machine.
 *
 * It adapts the channel: we hand the engine a synthetic `client` and `msg` whose
 * send/reply operations go out through the messaging dispatcher (GHL Conversations).
 * The tenant travels on `msg._organizationId`, which the engine threads into its
 * shared session/logging layer.
 *
 * NOTE (multi-tenant hardening): the engine's deterministic booking queries
 * (specialties/services/doctors/appointments — 70+ queries) are NOT yet org-scoped,
 * so a fully correct multi-tenant bot still requires that follow-up pass, best done
 * against a live GHL + DB. This bridge makes the channel work; see
 * [[ghl-messaging-calendar]] / project notes.
 */

const messaging = require('../../services/messaging');
const WhatsAppController = require('../whatsapp/WhatsAppController');

/** A fake whatsapp-web.js client whose sends are routed to GHL for this org. */
function makeGhlClient(organizationId) {
  return {
    // The engine calls getNumberId for @c.us numbers; returning null makes it take
    // the simple fallback send path (client.sendMessage(`${phone}@lid`, text)).
    async getNumberId() { return null; },
    async sendMessage(chatId, text) {
      const phone = String(chatId).split('@')[0];
      return messaging.notify(organizationId, phone, text);
    },
  };
}

/** Build a synthetic inbound message object the engine understands. */
function makeMsg(organizationId, phone, text) {
  return {
    from: phone,
    body: text,
    type: 'chat',
    isStatus: false,
    id: {},
    _organizationId: organizationId,
    // Replies go straight out through GHL Conversations.
    async reply(responseText) {
      return messaging.notify(organizationId, phone, responseText);
    },
  };
}

/**
 * Entry point for a GHL inbound message. `payload` is the GHL webhook body.
 * Only real inbound text from contacts is processed.
 */
async function handleInbound(organizationId, payload) {
  const phone = payload.phone || (payload.contact && payload.contact.phone);
  const text = payload.body || payload.message || '';
  if (!phone || !text) return;

  const client = makeGhlClient(organizationId);
  const msg = makeMsg(organizationId, phone, text);

  // The global bot toggle only governs the legacy WA session; GHL-connected tenants
  // always run the bot (per-tenant enable/disable lives in conversation_sessions).
  await WhatsAppController.handleMessage(client, msg, true);
}

module.exports = { handleInbound };
