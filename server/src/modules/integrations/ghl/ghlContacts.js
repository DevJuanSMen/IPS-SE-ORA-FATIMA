/**
 * GHL Contacts API. We mirror our `patients` to GHL contacts so messaging and
 * calendar events can reference a contactId. The GHL contact id is cached on
 * `patients.ghl_contact_id`.
 *
 * Endpoints (API v2): POST /contacts/upsert  (dedupes by phone/email within a Location).
 */

const db = require('../../../db');
const ghl = require('./ghlService');

function splitName(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/);
  if (parts.length <= 1) return { firstName: parts[0] || 'Paciente', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

/** Upsert a contact in GHL and return its id. */
async function upsertContact(organizationId, { phone, name, email }) {
  const integration = await ghl.getIntegration(organizationId);
  if (!integration || !integration.location_id) {
    throw new Error('Organización sin Location de GHL');
  }
  const client = await ghl.apiClient(organizationId);
  const { firstName, lastName } = splitName(name);

  const { data } = await client.post('/contacts/upsert', {
    locationId: integration.location_id,
    phone: phone || undefined,
    email: email || undefined,
    firstName,
    lastName,
    name: name || undefined,
  });
  // Upsert responses nest the contact under `contact`.
  return (data && (data.contact ? data.contact.id : data.id)) || null;
}

/**
 * Return a GHL contact id for a patient, creating/caching it if missing. `patient`
 * is a row from our `patients` table (has id, full_name, phone, ghl_contact_id).
 */
async function getOrCreateContactId(organizationId, patient) {
  if (patient.ghl_contact_id) return patient.ghl_contact_id;

  const contactId = await upsertContact(organizationId, {
    phone: patient.phone,
    name: patient.full_name,
  });
  if (contactId) {
    await db.query(
      `UPDATE patients SET ghl_contact_id = $1, updated_at = NOW() WHERE id = $2`,
      [contactId, patient.id]
    );
  }
  return contactId;
}

/**
 * Assign a contact (and thus its conversation) to a GHL user — used for sede routing:
 * the bot hands a Medellín chat to the Medellín advisor so only they see it.
 */
async function assignContactToUser(organizationId, contactId, userId) {
  if (!contactId || !userId) return null;
  const client = await ghl.apiClient(organizationId);
  const { data } = await client.put(`/contacts/${contactId}`, { assignedTo: userId });
  return data;
}

/** Look up one of our patients by the GHL contact id (used by inbound webhooks). */
async function findPatientByContactId(organizationId, contactId) {
  const { rows } = await db.query(
    `SELECT * FROM patients WHERE organization_id = $1 AND ghl_contact_id = $2 LIMIT 1`,
    [organizationId, contactId]
  );
  return rows[0] || null;
}

module.exports = { upsertContact, getOrCreateContactId, assignContactToUser, findPatientByContactId };
