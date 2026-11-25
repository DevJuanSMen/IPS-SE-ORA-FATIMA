/**
 * Messaging dispatcher — the single outbound send path for the app.
 *
 * Chooses the channel per organization:
 *   - If the org has a CONNECTED GoHighLevel integration -> GHL Conversations
 *     (official WhatsApp/FB/IG). This is the target architecture.
 *   - Otherwise -> the legacy single-session whatsapp-web.js client, if registered.
 *     This fallback exists only during the transition and is removed once every
 *     tenant is on GHL. See project-direction-ghl-saas.
 *
 * Callers use notify(organizationId, phone, text, opts) and never talk to a
 * provider directly.
 */

const db = require('../../db');
const ghlService = require('../../modules/integrations/ghl/ghlService');
const ghlMessaging = require('../../modules/integrations/ghl/ghlMessaging');
const ghlContacts = require('../../modules/integrations/ghl/ghlContacts');

let legacyWaClient = null;

/** Register the legacy whatsapp-web.js client (called once from index.js). */
function setLegacyClient(client) {
  legacyWaClient = client;
}

async function isGhlConnected(organizationId) {
  if (!organizationId) return false;
  try {
    const row = await ghlService.getIntegration(organizationId);
    return Boolean(row && row.status === 'connected' && row.access_token);
  } catch {
    return false;
  }
}

async function findPatientByPhone(organizationId, phone) {
  const { rows } = await db.query(
    `SELECT * FROM patients WHERE organization_id = $1 AND phone = $2 LIMIT 1`,
    [organizationId, phone]
  );
  return rows[0] || null;
}

/**
 * Send a text message to a phone number within an organization.
 * opts: { type (WhatsApp|SMS|FB|IG), name (for ad-hoc contact creation), attachments }
 */
async function notify(organizationId, phone, text, opts = {}) {
  if (await isGhlConnected(organizationId)) {
    const patient = await findPatientByPhone(organizationId, phone);
    if (patient && patient.id) {
      return ghlMessaging.sendToPatient(organizationId, patient, text, opts);
    }
    // No local patient row: upsert a GHL contact on the fly and message it.
    const contactId = await ghlContacts.upsertContact(organizationId, { phone, name: opts.name });
    if (!contactId) throw new Error('No se pudo crear el contacto en GHL');
    return ghlMessaging.sendToContact(organizationId, contactId, text, opts);
  }

  if (legacyWaClient) {
    const WhatsAppController = require('../../modules/whatsapp/WhatsAppController');
    return WhatsAppController.sendMessage(legacyWaClient, phone, text);
  }

  throw new Error('No hay canal de mensajería disponible (GHL no conectado y WhatsApp legacy inactivo)');
}

/** True when SOME channel is available for the org (used for best-effort sends). */
async function hasChannel(organizationId) {
  return (await isGhlConnected(organizationId)) || Boolean(legacyWaClient);
}

module.exports = { notify, setLegacyClient, isGhlConnected, hasChannel };
