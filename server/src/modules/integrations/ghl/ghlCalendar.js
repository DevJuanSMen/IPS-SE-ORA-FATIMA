/**
 * GHL Calendars API. Each branch (sede) maps to one GHL calendar
 * (branches.ghl_calendar_id); appointments are mirrored as calendar events and the
 * GHL event id is cached on appointments.ghl_appointment_id.
 *
 * Endpoints (API v2):
 *   GET    /calendars/{calendarId}/free-slots?startDate&endDate&timezone   (epoch ms)
 *   POST   /calendars/events/appointments
 *   PUT    /calendars/events/appointments/{eventId}
 *   DELETE /calendars/events/appointments/{eventId}
 */

const ghl = require('./ghlService');

/** Free slots for a calendar between two Dates. Returns the raw GHL payload. */
async function getFreeSlots(organizationId, calendarId, { startDate, endDate, timezone }) {
  const client = await ghl.apiClient(organizationId);
  const { data } = await client.get(`/calendars/${calendarId}/free-slots`, {
    params: {
      startDate: new Date(startDate).getTime(),
      endDate: new Date(endDate).getTime(),
      timezone: timezone || process.env.DEFAULT_TIMEZONE || 'America/Bogota',
    },
  });
  return data;
}

/** Create a calendar appointment/event. Returns the created event (with its id). */
async function createEvent(organizationId, { calendarId, contactId, startTime, endTime, title, notes }) {
  const integration = await ghl.getIntegration(organizationId);
  const client = await ghl.apiClient(organizationId);
  const { data } = await client.post('/calendars/events/appointments', {
    calendarId,
    locationId: integration && integration.location_id,
    contactId,
    startTime, // ISO 8601 with offset, e.g. 2026-01-01T09:00:00-05:00
    endTime,
    title,
    appointmentStatus: 'confirmed',
    notes,
  });
  return data;
}

async function updateEvent(organizationId, eventId, fields) {
  const client = await ghl.apiClient(organizationId);
  const { data } = await client.put(`/calendars/events/appointments/${eventId}`, fields);
  return data;
}

async function cancelEvent(organizationId, eventId) {
  const client = await ghl.apiClient(organizationId);
  // Soft-cancel keeps the record in GHL; use DELETE to remove entirely.
  const { data } = await client.put(`/calendars/events/appointments/${eventId}`, {
    appointmentStatus: 'cancelled',
  });
  return data;
}

async function deleteEvent(organizationId, eventId) {
  const client = await ghl.apiClient(organizationId);
  const { data } = await client.delete(`/calendars/events/appointments/${eventId}`);
  return data;
}

module.exports = { getFreeSlots, createEvent, updateEvent, cancelEvent, deleteEvent };
