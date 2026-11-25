/**
 * GHL Conversations API — outbound messaging over the official Meta channels
 * (WhatsApp / Facebook / Instagram) plus SMS/Email.
 *
 * Endpoint (API v2): POST /conversations/messages
 *   body: { type, contactId, message, attachments? }
 *   type ∈ SMS | Email | WhatsApp | IG | FB | Custom | Live_Chat
 *
 * A contactId is required, so callers pass either a known contactId or a patient
 * row (we resolve/create the contact via ghlContacts).
 */

const ghl = require('./ghlService');
const contacts = require('./ghlContacts');

const DEFAULT_CHANNEL = (process.env.GHL_DEFAULT_CHANNEL || 'WhatsApp');

/** Send a message to a known GHL contactId. */
async function sendToContact(organizationId, contactId, message, opts = {}) {
  const client = await ghl.apiClient(organizationId);
  const body = {
    type: opts.type || DEFAULT_CHANNEL,
    contactId,
    message,
  };
  if (opts.attachments) body.attachments = opts.attachments;
  if (opts.appointmentId) body.appointmentId = opts.appointmentId;
  const { data } = await client.post('/conversations/messages', body);
  return data; // { conversationId, messageId, ... }
}

/**
 * Send to one of our patients (resolving/creating the GHL contact first).
 * `patient` must be a row from `patients`.
 */
async function sendToPatient(organizationId, patient, message, opts = {}) {
  const contactId = await contacts.getOrCreateContactId(organizationId, patient);
  if (!contactId) throw new Error('No se pudo resolver el contacto en GHL');
  return sendToContact(organizationId, contactId, message, opts);
}

module.exports = { sendToContact, sendToPatient, DEFAULT_CHANNEL };
