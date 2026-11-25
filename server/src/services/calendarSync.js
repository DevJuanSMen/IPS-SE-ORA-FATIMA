/**
 * Appointment <-> GHL calendar sync.
 *
 * Our DB remains the operational source of truth for the clinical appointment; we
 * mirror each appointment into the GHL calendar of its branch (sede) so it shows up
 * in GHL and drives GHL's reminders/automations. The GHL event id is cached on
 * appointments.ghl_appointment_id.
 *
 * All operations are best-effort and must never block the core booking flow: callers
 * wrap them in try/catch (or rely on the internal guards here) so a GHL outage cannot
 * break scheduling.
 */

const db = require('../db');
const ghlService = require('../modules/integrations/ghl/ghlService');
const ghlCalendar = require('../modules/integrations/ghl/ghlCalendar');
const ghlContacts = require('../modules/integrations/ghl/ghlContacts');

async function isConnected(organizationId) {
  if (!organizationId) return false;
  try {
    const row = await ghlService.getIntegration(organizationId);
    return Boolean(row && row.status === 'connected' && row.access_token);
  } catch {
    return false;
  }
}

/** Load the data needed to mirror an appointment: patient, branch calendar id. */
async function loadContext(appointmentId) {
  const { rows } = await db.query(
    `SELECT a.*, p.full_name AS patient_name, p.phone AS patient_phone,
            p.ghl_contact_id, b.ghl_calendar_id, s.name AS specialty_name
       FROM appointments a
       JOIN patients p ON p.id = a.patient_id
       LEFT JOIN branches b ON b.id = a.branch_id
       LEFT JOIN specialties s ON s.id = a.specialty_id
      WHERE a.id = $1`,
    [appointmentId]
  );
  return rows[0] || null;
}

/**
 * Create or update the GHL calendar event for an appointment. No-op (returns null)
 * if the org isn't connected or the appointment's branch has no GHL calendar yet.
 */
async function pushAppointment(appointmentId, organizationId) {
  if (!(await isConnected(organizationId))) return null;

  const ctx = await loadContext(appointmentId);
  if (!ctx) return null;
  if (!ctx.ghl_calendar_id) {
    console.warn(`[CAL] Appointment ${appointmentId}: branch has no ghl_calendar_id; skipping sync`);
    return null;
  }

  const contactId = await ghlContacts.getOrCreateContactId(organizationId, {
    id: ctx.patient_id,
    full_name: ctx.patient_name,
    phone: ctx.patient_phone,
    ghl_contact_id: ctx.ghl_contact_id,
  });

  const fields = {
    calendarId: ctx.ghl_calendar_id,
    contactId,
    startTime: new Date(ctx.start_datetime).toISOString(),
    endTime: new Date(ctx.end_datetime).toISOString(),
    title: `${ctx.specialty_name || 'Cita'} - ${ctx.patient_name}`,
    notes: ctx.notes || undefined,
  };

  try {
    if (ctx.ghl_appointment_id) {
      return await ghlCalendar.updateEvent(organizationId, ctx.ghl_appointment_id, fields);
    }
    const event = await ghlCalendar.createEvent(organizationId, fields);
    const eventId = event && (event.id || (event.appointment && event.appointment.id));
    if (eventId) {
      await db.query(
        `UPDATE appointments SET ghl_appointment_id = $1, updated_at = NOW() WHERE id = $2`,
        [eventId, appointmentId]
      );
    }
    return event;
  } catch (err) {
    console.error(`[CAL] Failed to sync appointment ${appointmentId}:`,
      err.response ? err.response.data : err.message);
    return null;
  }
}

/** Cancel the mirrored GHL event for an appointment, if any. */
async function cancelAppointment(appointmentId, organizationId) {
  if (!(await isConnected(organizationId))) return null;
  const ctx = await loadContext(appointmentId);
  if (!ctx || !ctx.ghl_appointment_id) return null;
  try {
    return await ghlCalendar.cancelEvent(organizationId, ctx.ghl_appointment_id);
  } catch (err) {
    console.error(`[CAL] Failed to cancel GHL event for appointment ${appointmentId}:`,
      err.response ? err.response.data : err.message);
    return null;
  }
}

module.exports = { pushAppointment, cancelAppointment, isConnected };
