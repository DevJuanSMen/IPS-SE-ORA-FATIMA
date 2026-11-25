const db = require('../../db');

const SpecialtyController = {
    async getAll(req, res) {
        try {
            const result = await db.query(`
                SELECT sp.*, se.name as service_name
                FROM specialties sp
                LEFT JOIN services se ON sp.service_id = se.id
                WHERE sp.organization_id = $1
                ORDER BY sp.name ASC
            `, [req.organizationId]);
            res.json(result.rows);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async create(req, res) {
        const { name, description, duration_minutes, service_id, color } = req.body;
        try {
            const result = await db.query(
                'INSERT INTO specialties (organization_id, name, description, duration_minutes, service_id, color) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
                [req.organizationId, name, description, duration_minutes, service_id || null, color || '#3B82F6']
            );
            res.status(201).json(result.rows[0]);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async update(req, res) {
        const { id } = req.params;
        const { name, description, duration_minutes, is_active, service_id, color } = req.body;
        try {
            const result = await db.query(
                'UPDATE specialties SET name = $1, description = $2, duration_minutes = $3, is_active = $4, service_id = $5, color = $6 WHERE id = $7 AND organization_id = $8 RETURNING *',
                [name, description, duration_minutes, is_active !== undefined ? is_active : true, service_id || null, color || '#3B82F6', id, req.organizationId]
            );
            if (result.rows.length === 0) return res.status(404).json({ error: 'Specialty not found' });
            res.json(result.rows[0]);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    },

    async delete(req, res) {
        const { id } = req.params;
        try {
            // Soft delete
            const result = await db.query(
                'UPDATE specialties SET is_active = FALSE WHERE id = $1 AND organization_id = $2 RETURNING *',
                [id, req.organizationId]
            );
            if (result.rows.length === 0) return res.status(404).json({ error: 'Specialty not found' });
            res.json({ message: 'Specialty deactivated' });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    }
};

module.exports = SpecialtyController;
