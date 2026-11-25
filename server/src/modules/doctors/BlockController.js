const db = require('../../db');

const BlockController = {
    async getByDoctor(req, res) {
        const { doctorId } = req.params;
        try {
            const result = await db.query(
                'SELECT * FROM doctor_blocks WHERE doctor_id = $1 AND organization_id = $2 ORDER BY date ASC, start_time ASC',
                [doctorId, req.organizationId]
            );
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async create(req, res) {
        const { doctor_id, date, start_time, end_time, reason } = req.body;
        try {
            // Ensure the doctor belongs to the caller's organization.
            const doc = await db.query(
                'SELECT 1 FROM doctors WHERE id = $1 AND organization_id = $2',
                [doctor_id, req.organizationId]
            );
            if (doc.rows.length === 0) return res.status(404).json({ error: 'Doctor not found' });

            const result = await db.query(
                'INSERT INTO doctor_blocks (organization_id, doctor_id, date, start_time, end_time, reason) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
                [req.organizationId, doctor_id, date, start_time, end_time, reason]
            );
            res.status(201).json(result.rows[0]);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async delete(req, res) {
        const { id } = req.params;
        try {
            const result = await db.query('DELETE FROM doctor_blocks WHERE id = $1 AND organization_id = $2 RETURNING *', [id, req.organizationId]);
            if (result.rows.length === 0) return res.status(404).json({ error: 'Block not found' });
            res.json({ message: 'Block removed' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = BlockController;
