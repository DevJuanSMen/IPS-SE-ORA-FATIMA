/**
 * Sedes (branches) CRUD. A branch belongs to one organization; all branches of an
 * org share the org's single GHL Location/number, and each branch maps to its own
 * GHL calendar (ghl_calendar_id) for segmented scheduling.
 */

const db = require('../../db');

/** Resolve the org the caller is operating on (own org, or any via ?organizationId for SUPERADMIN). */
function orgIdFor(req) {
  if (req.user && req.user.role === 'SUPERADMIN') {
    return req.query.organizationId || req.body.organization_id || req.organizationId || null;
  }
  return req.organizationId || null;
}

const list = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  try {
    const { rows } = await db.query(
      `SELECT * FROM branches WHERE organization_id = $1 ORDER BY created_at ASC`,
      [organizationId]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const create = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  const { name, city, address, phone, ghl_calendar_id } = req.body;
  if (!name) return res.status(400).json({ error: 'name es requerido' });
  try {
    const { rows } = await db.query(
      `INSERT INTO branches (organization_id, name, city, address, phone, ghl_calendar_id)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [organizationId, name, city || null, address || null, phone || null, ghl_calendar_id || null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const update = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  const { name, city, address, phone, ghl_calendar_id, is_active } = req.body;
  try {
    const { rows } = await db.query(
      `UPDATE branches SET
          name = COALESCE($3, name),
          city = COALESCE($4, city),
          address = COALESCE($5, address),
          phone = COALESCE($6, phone),
          ghl_calendar_id = COALESCE($7, ghl_calendar_id),
          is_active = COALESCE($8, is_active),
          updated_at = NOW()
        WHERE id = $1 AND organization_id = $2
        RETURNING *`,
      [req.params.id, organizationId, name ?? null, city ?? null, address ?? null,
        phone ?? null, ghl_calendar_id ?? null, is_active ?? null]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Sede no encontrada' });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const remove = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  try {
    const { rowCount } = await db.query(
      `DELETE FROM branches WHERE id = $1 AND organization_id = $2`,
      [req.params.id, organizationId]
    );
    if (rowCount === 0) return res.status(404).json({ error: 'Sede no encontrada' });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { list, create, update, remove };
