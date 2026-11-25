const db = require('../../db');

const ScheduleController = {
    async getByDoctor(req, res) {
        const { doctorId } = req.params;
        try {
            const result = await db.query(
                'SELECT ds.*, s.name as specialty_name, s.color as specialty_color FROM doctor_schedules ds LEFT JOIN specialties s ON ds.specialty_id = s.id WHERE ds.doctor_id = $1 AND ds.organization_id = $2 AND ds.is_active = TRUE ORDER BY ds.special_date NULLS FIRST, ds.weekday ASC, ds.start_time ASC',
                [doctorId, req.organizationId]
            );
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async create(req, res) {
        const { doctor_id, specialty_id, weekdays, start_time, end_time, special_date, special_dates } = req.body;
        try {
            // Ensure the doctor belongs to the caller's organization.
            const doc = await db.query(
                'SELECT 1 FROM doctors WHERE id = $1 AND organization_id = $2',
                [doctor_id, req.organizationId]
            );
            if (doc.rows.length === 0) return res.status(404).json({ error: 'Doctor not found' });

            const results = [];

            if (special_date || special_dates) {
                // Special specific date schedule
                const dates = special_dates || [special_date];
                for (const date of dates) {
                    const result = await db.query(
                        'INSERT INTO doctor_schedules (organization_id, doctor_id, specialty_id, special_date, start_time, end_time) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
                        [req.organizationId, doctor_id, specialty_id || null, date, start_time, end_time]
                    );
                    results.push(result.rows[0]);
                }
            } else {
                // Regular recurring schedule
                // Handle both single day and multiple days
                const days = Array.isArray(weekdays) ? weekdays : [weekdays];

                for (const weekday of days) {
                    const result = await db.query(
                        'INSERT INTO doctor_schedules (organization_id, doctor_id, specialty_id, weekday, start_time, end_time) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
                        [req.organizationId, doctor_id, specialty_id || null, weekday, start_time, end_time]
                    );
                    results.push(result.rows[0]);
                }
            }

            res.status(201).json(results);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async delete(req, res) {
        const { id } = req.params;
        try {
            await db.query('UPDATE doctor_schedules SET is_active = FALSE WHERE id = $1 AND organization_id = $2', [id, req.organizationId]);
            res.json({ message: 'Schedule removed' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = ScheduleController;
