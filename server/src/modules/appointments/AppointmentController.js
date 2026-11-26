const db = require('../../db');
const AvailabilityService = require('../../services/AvailabilityService');
const WhatsAppController = require('../whatsapp/WhatsAppController');
const messaging = require('../../services/messaging');
const calendarSync = require('../../services/calendarSync');

module.exports = (client) => {
    return {
        async getAvailability(req, res) {
            const { specialtyId, date } = req.query;
            if (!specialtyId || !date) {
                return res.status(400).json({ error: 'specialtyId and date are required' });
            }

            try {
                // 1. Get specialty duration (validating it exists in this org)
                const specialtyRes = await db.query('SELECT duration_minutes FROM specialties WHERE id = $1 AND organization_id = $2', [specialtyId, req.organizationId]);
                if (specialtyRes.rows.length === 0) return res.status(404).json({ error: 'Specialty not found' });

                // 2. Find doctors for this specialty via many-to-many join
                const doctorsRes = await db.query(`
                    SELECT d.id, d.full_name FROM doctors d
                    JOIN doctor_specialties ds ON d.id = ds.doctor_id
                    WHERE ds.specialty_id = $1 AND d.is_active = TRUE AND d.organization_id = $2
                `, [specialtyId, req.organizationId]);
                const doctors = doctorsRes.rows;

                const availableSlots = [];

                for (const doctor of doctors) {
                    // Use shared service logic
                    const slots = await AvailabilityService.getAvailableSlots(doctor.id, date, specialtyId);

                    if (slots.length > 0) {
                        availableSlots.push({
                            doctorId: doctor.id,
                            doctorName: doctor.full_name,
                            slots: slots
                        });
                    }
                }

                res.json(availableSlots);
            } catch (err) {
                console.error('Error getting availability:', err);
                res.status(500).json({ error: err.message });
            }
        },

        async create(req, res) {
            const { patient_id, doctor_id, specialty_id, start_datetime, source, patient_phone, patient_name, total_price, notes } = req.body;
            // patient_phone/name might be needed if patient_id is not passed or for notifications

            try {
                // Get duration and capacity from specialty (scoped to org)
                const specRes = await db.query('SELECT name, duration_minutes, capacity FROM specialties WHERE id = $1 AND organization_id = $2', [specialty_id, req.organizationId]);
                if (specRes.rows.length === 0) return res.status(404).json({ error: 'Specialty not found' });

                const { duration_minutes, name: specialtyName, capacity } = specRes.rows[0];

                // Check availability
                const existingAppts = await db.query(
                    "SELECT count(*) FROM appointments WHERE doctor_id = $1 AND start_datetime = $2 AND status != 'CANCELLED' AND organization_id = $3",
                    [doctor_id, start_datetime, req.organizationId]
                );

                if (parseInt(existingAppts.rows[0].count) >= capacity) {
                    return res.status(400).json({ error: 'El horario seleccionado ya no tiene cupos disponibles.' });
                }

                const end_datetime = new Date(new Date(start_datetime).getTime() + duration_minutes * 60000);
                const confCode = Math.random().toString(36).substring(2, 8).toUpperCase();

                // Insert appointment
                const result = await db.query(
                    `INSERT INTO appointments
             (organization_id, patient_id, doctor_id, specialty_id, start_datetime, end_datetime, duration_minutes, source, confirmation_code, status, total_price, notes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'BOOKED', $10, $11)
             RETURNING *`,
                    [req.organizationId, patient_id, doctor_id, specialty_id, start_datetime, end_datetime, duration_minutes, source || 'ADMIN', confCode, total_price || null, notes || null]
                );

                const appointment = result.rows[0];

                // Mirror into the org's GHL calendar (best-effort; no-op if not connected).
                calendarSync.pushAppointment(appointment.id, req.organizationId)
                    .catch(err => console.error('Calendar sync failed:', err.message));

                // Send WhatsApp Notification (if client is available and we have phone number)
                if (client) {
                    // Fetch patient phone if not in body
                    let phone = patient_phone;
                    let pName = patient_name;

                    if (!phone || !pName) {
                        const patRes = await db.query('SELECT phone, full_name FROM patients WHERE id = $1 AND organization_id = $2', [patient_id, req.organizationId]);
                        if (patRes.rows.length > 0) {
                            phone = patRes.rows[0].phone;
                            pName = patRes.rows[0].full_name;
                        }
                    }

                    if (phone) {
                        const [docRes, userSetRes] = await Promise.all([
                            db.query('SELECT phone, full_name FROM doctors WHERE id = $1 AND organization_id = $2', [doctor_id, req.organizationId]),
                            db.query('SELECT notify_personal_phone FROM users WHERE (reference_id = $1 OR id = $1) AND organization_id = $2', [patient_id, req.organizationId]) // Case patient
                        ]);

                        const doctorName = docRes.rows[0]?.full_name;
                        const doctorPhone = docRes.rows[0]?.phone;
                        const patientNotifyEnabled = userSetRes.rows.length === 0 || userSetRes.rows[0].notify_personal_phone !== false;

                        // Use WhatsAppController helper
                        if (patientNotifyEnabled) {
                            WhatsAppController.sendBookingConfirmation(
                                client,
                                phone,
                                appointment,
                                specialtyName,
                                doctorName,
                                pName
                            ).catch(err => console.error('Failed to send confirmation:', err));
                        }

                        // Delayed notification to doctor (Check if enabled via env var, user setting and apply 15s delay)
                        if (doctorPhone && process.env.ENABLE_DOCTOR_NOTIFICATIONS !== 'false') {
                            const docSetRes = await db.query('SELECT notify_personal_phone FROM users WHERE reference_id = $1 AND organization_id = $2', [doctor_id, req.organizationId]);
                            const docNotifyEnabled = docSetRes.rows.length === 0 || docSetRes.rows[0].notify_personal_phone !== false;

                            if (docNotifyEnabled) {
                                setTimeout(async () => {
                                    try {
                                        const dateStr = new Date(appointment.start_datetime).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
                                        const timeStr = new Date(appointment.start_datetime).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Bogota' });
                                        const docMessage = `🔔 *¡Nueva Cita Agendada!*\n\nHola Dr. ${doctorName}, tienes un nuevo paciente (agendado por administración):\n\n👤 Paciente: ${pName}\n📱 Teléfono: ${phone}\n📅 Fecha: ${dateStr}\n⏰ Hora: ${timeStr}\n🏥 Especialidad: ${specialtyName || ''}`;
                                        await messaging.notify(req.organizationId, doctorPhone, docMessage);
                                    } catch (e) {
                                        console.error('Doctor notification failed:', e.message);
                                    }
                                }, 15000); // 15 sec delay to avoid suspension
                            }
                        }
                    }
                }

                res.status(201).json(appointment);
            } catch (err) {
                console.error('Error creating appointment:', err);
                res.status(500).json({ error: err.message });
            }
        },

        async validateCode(req, res) {
            const { code } = req.body;
            if (!code) return res.status(400).json({ error: 'Code is required' });

            try {
                const result = await db.query(
                    `SELECT a.*, 
                            p.full_name as patient_name, 
                            p.phone as patient_phone,
                            d.full_name as doctor_name,
                            s.name as specialty_name
                     FROM appointments a
                     JOIN patients p ON a.patient_id = p.id
                     JOIN doctors d ON a.doctor_id = d.id
                     LEFT JOIN specialties s ON a.specialty_id = s.id
                     WHERE a.confirmation_code = $1 AND a.status IN ('BOOKED', 'CONFIRMED') AND a.organization_id = $2`,
                    [code.toUpperCase(), req.organizationId]
                );

                if (result.rows.length === 0) {
                    return res.status(404).json({ error: 'Código inválido o cita ya atendida/cancelada.' });
                }

                const appointment = result.rows[0];

                // Parse notes JSON for EPS/entity details
                let notesData = {};
                if (appointment.notes) {
                    try { notesData = JSON.parse(appointment.notes); } catch (e) { /* ignore */ }
                }

                // Update status to COMPLETED
                await db.query("UPDATE appointments SET status = 'COMPLETED' WHERE id = $1 AND organization_id = $2", [appointment.id, req.organizationId]);

                res.json({
                    success: true,
                    message: 'Cita validada y completada exitosamente.',
                    appointment: {
                        ...appointment,
                        entidad: notesData.entidad || null,
                        regimen: notesData.regimen || null,
                        autorizacion: notesData.autorizacion || null,
                        consultation_type: notesData.consultation_type || null
                    }
                });

            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        },

        async getAll(req, res) {
            try {
                const result = await db.query(`
                    SELECT 
                        a.*, 
                        p.full_name as patient_name, 
                        p.phone as patient_phone,
                        d.full_name as doctor_name, 
                        s.name as specialty_name
                    FROM appointments a
                    LEFT JOIN patients p ON a.patient_id = p.id
                    LEFT JOIN doctors d ON a.doctor_id = d.id
                    LEFT JOIN specialties s ON a.specialty_id = s.id
                    WHERE a.organization_id = $1
                    ORDER BY a.start_datetime DESC
                `, [req.organizationId]);
                res.json(result.rows);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        },

        async update(req, res) {
            const { id } = req.params;
            const { start_datetime, doctor_id } = req.body;

            try {
                if (start_datetime && doctor_id) {
                    const date = start_datetime.split('T')[0];
                    const time = start_datetime.split('T')[1].substring(0, 5); // HH:MM

                    const blockRes = await db.query(
                        'SELECT * FROM doctor_blocks WHERE doctor_id = $1 AND date = $2 AND start_time <= $3 AND end_time > $3 AND organization_id = $4',
                        [doctor_id, date, time, req.organizationId]
                    );

                    if (blockRes.rows.length > 0) {
                        return res.status(400).json({ error: 'El médico no está disponible en este horario (Bloqueado/Vacaciones).' });
                    }
                }

                const result = await db.query(
                    'UPDATE appointments SET start_datetime = COALESCE($1, start_datetime), doctor_id = COALESCE($2, doctor_id) WHERE id = $3 AND organization_id = $4 RETURNING *',
                    [start_datetime, doctor_id, id, req.organizationId]
                );

                if (result.rows.length === 0) return res.status(404).json({ error: 'Appointment not found' });
                const updatedApt = result.rows[0];

                // Reflect the reschedule in the org's GHL calendar (best-effort).
                if (start_datetime) {
                    calendarSync.pushAppointment(id, req.organizationId)
                        .catch(err => console.error('Calendar sync failed:', err.message));
                }

                // Notify patient on rescheduling
                if (client && start_datetime) {
                    try {
                        const patRes = await db.query(`
                            SELECT p.phone, p.full_name, s.name as spec_name, d.full_name as doc_name, u.notify_personal_phone 
                            FROM patients p 
                            JOIN appointments a ON a.patient_id = p.id
                            JOIN specialties s ON a.specialty_id = s.id
                            JOIN doctors d ON a.doctor_id = d.id
                            LEFT JOIN users u ON u.reference_id = p.id
                            WHERE a.id = $1
                        `, [id]);

                        if (patRes.rows.length > 0) {
                            const { phone, full_name, spec_name, doc_name, notify_personal_phone } = patRes.rows[0];
                            if (notify_personal_phone !== false) {
                                const dateLabel = new Date(start_datetime).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'America/Bogota' });
                                const timeLabel = new Date(start_datetime).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Bogota' });
                                const message = `🔄 *Aviso de Reprogramación*\n\nHola ${full_name}, te informamos que tu cita de *${spec_name}* ha sido reprogramada por administración:\n\n📅 Nueva Fecha: ${dateLabel}\n⏰ Nueva Hora: ${timeLabel}\n👨‍⚕️ Dr. ${doc_name}`;
                                messaging.notify(req.organizationId, phone, message).catch(err => console.error('Failed to send update notification:', err));
                            }
                        }
                    } catch (notifyErr) {
                        console.error('Error sending reschedule notification:', notifyErr);
                    }
                }

                res.json(updatedApt);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        },

        async cancel(req, res) {
            const { id } = req.params;
            try {
                const result = await db.query(
                    "UPDATE appointments SET status = 'CANCELLED' WHERE id = $1 AND organization_id = $2 RETURNING *",
                    [id, req.organizationId]
                );
                if (result.rows.length === 0) return res.status(404).json({ error: 'Appointment not found' });
                const cancelledApt = result.rows[0];

                // Cancel the mirrored GHL calendar event (best-effort).
                calendarSync.cancelAppointment(id, req.organizationId)
                    .catch(err => console.error('Calendar cancel failed:', err.message));

                // Notify patient on cancellation
                if (client) {
                    try {
                        const patRes = await db.query(`
                            SELECT p.phone, p.full_name, s.name as spec_name, u.notify_personal_phone 
                            FROM patients p 
                            JOIN appointments a ON a.patient_id = p.id
                            JOIN specialties s ON a.specialty_id = s.id
                            LEFT JOIN users u ON u.reference_id = p.id
                            WHERE a.id = $1
                        `, [id]);

                        if (patRes.rows.length > 0) {
                            const { phone, full_name, spec_name, notify_personal_phone } = patRes.rows[0];
                            if (notify_personal_phone !== false) {
                                const message = `🚫 *Cita Cancelada*\n\nHola ${full_name}, te informamos que tu cita de *${spec_name}* ha sido cancelada por administración. Si tienes dudas, por favor contáctanos.`;
                                messaging.notify(req.organizationId, phone, message).catch(err => console.error('Failed to send cancel notification:', err));
                            }
                        }
                    } catch (notifyErr) {
                        console.error('Error sending cancel notification:', notifyErr);
                    }
                }

                res.json(cancelledApt);
            } catch (err) {
                res.status(500).json({ error: err.message });
            }
        },

        // NOTE (multi-tenant): both background jobs run platform-wide across all orgs.
        // updateNoShows is org-agnostic (status transition only). sendReminders dispatches
        // per organization through the messaging service, which routes each reminder to
        // that org's channel (GHL Conversations, or the legacy WhatsApp fallback).
        async updateNoShows() {
            try {
                const result = await db.query(
                    "UPDATE appointments SET status = 'NO_SHOW' WHERE status = 'BOOKED' AND end_datetime < NOW() RETURNING *"
                );
                if (result.rows.length > 0) {
                    console.log(`[Auto-Job] Marked ${result.rows.length} appointments as NO_SHOW.`);
                }
            } catch (err) {
                console.error('[Auto-Job Error] Failed to update no-shows:', err);
            }
        },

        async sendReminders() {
            try {
                const res = await db.query(`
                    SELECT a.id, a.organization_id, a.patient_id, a.start_datetime,
                           p.phone, p.full_name as patient_name, s.name as spec_name, d.full_name as doc_name
                    FROM appointments a
                    JOIN patients p ON a.patient_id = p.id
                    JOIN specialties s ON a.specialty_id = s.id
                    JOIN doctors d ON a.doctor_id = d.id
                    WHERE a.status = 'BOOKED'
                    AND a.reminder_sent = FALSE
                    AND a.start_datetime > CURRENT_TIMESTAMP
                    AND a.start_datetime <= CURRENT_TIMESTAMP + INTERVAL '60 minutes'
                `);

                for (let apt of res.rows) {
                    if (!apt.phone) continue;
                    if (!(await messaging.hasChannel(apt.organization_id))) continue;

                    // Check if patient has notifications enabled
                    const userRes = await db.query('SELECT notify_personal_phone FROM users WHERE reference_id = $1', [apt.patient_id]);
                    const notifyEnabled = userRes.rows.length === 0 || userRes.rows[0].notify_personal_phone !== false;

                    if (notifyEnabled) {
                        const timeStr = new Date(apt.start_datetime).toLocaleTimeString('es-ES', {
                            hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'America/Bogota'
                        });
                        const message = `🔔 *Recordatorio de Cita*\n\nHola ${apt.patient_name}, te recordamos que tienes una cita programada en aproximadamente 1 hora:\n\n⏰ Hora: ${timeStr}\n🏥 Especialidad: ${apt.spec_name}\n👨‍⚕️ Dr. ${apt.doc_name}\n\n¡Por favor sé puntual!`;
                        try {
                            await messaging.notify(apt.organization_id, apt.phone, message);
                            console.log(`[Auto-Job] Sent 1-hour reminder for appointment ${apt.id}`);
                        } catch (sendErr) {
                            console.error(`[Auto-Job] Reminder send failed for ${apt.id}:`, sendErr.message);
                            continue; // leave reminder_sent FALSE to retry next cycle
                        }
                    } else {
                        console.log(`[Auto-Job] Skipping reminder for appointment ${apt.id} (Notifications disabled by user)`);
                    }

                    await db.query('UPDATE appointments SET reminder_sent = TRUE WHERE id = $1', [apt.id]);
                }
            } catch (err) {
                console.error('[Auto-Job Error] Failed to send reminders:', err);
            }
        }
    };
};
