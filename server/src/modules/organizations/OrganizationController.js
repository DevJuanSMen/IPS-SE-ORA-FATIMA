const db = require('../../db');
const bcrypt = require('bcryptjs');
const { getVertical, isValidVertical, DEFAULT_VERTICAL } = require('../../config/verticals');

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/; // dns-safe subdomain label
const RESERVED = new Set(['www', 'app', 'api', 'admin', 'superadmin', 'localhost']);

/** Public: branding for the current tenant (used by the SPA before login). */
const getBranding = async (req, res) => {
    if (!req.tenant) {
        return res.status(404).json({ error: 'Organización no encontrada' });
    }
    const t = req.tenant;
    res.json({
        id: t.id,
        slug: t.slug,
        name: t.name,
        logo_url: t.logo_url,
        primary_color: t.primary_color,
        contact_email: t.contact_email,
        contact_phone: t.contact_phone,
        contact_url: t.contact_url,
        vertical: t.vertical || DEFAULT_VERTICAL,
        // Terminology the SPA uses to label things (Paciente vs Mascota, etc.);
        // per-org overrides in `config.terms` win over the vertical preset.
        terms: { ...getVertical(t.vertical).terms, ...((t.config && t.config.terms) || {}) },
    });
};

/**
 * DEV ONLY: public minimal list of organizations, used by the login-page tenant
 * picker in local development. Returns 404 unless ENABLE_DEV_ORG_PICKER=true, so it
 * never exposes the tenant list in production.
 */
const listPublic = async (req, res) => {
    if (process.env.ENABLE_DEV_ORG_PICKER !== 'true') {
        return res.status(404).json({ error: 'Not found' });
    }
    try {
        const { rows } = await db.query(
            'SELECT slug, name, primary_color, is_active FROM organizations ORDER BY name ASC'
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

/** SUPERADMIN: list every organization. */
const list = async (req, res) => {
    try {
        const { rows } = await db.query(
            `SELECT o.*,
                    (SELECT COUNT(*) FROM users u WHERE u.organization_id = o.id) AS user_count
               FROM organizations o
              ORDER BY o.created_at DESC`
        );
        res.json(rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

/**
 * SUPERADMIN: provision a new tenant. Creates the organization, its first ADMIN
 * user, and seeds a default catalog + settings, all in one transaction.
 */
const create = async (req, res) => {
    const { name, slug, admin_username, admin_password, primary_color, logo_url,
        contact_email, contact_phone, contact_url, vertical } = req.body;

    if (!name || !slug) {
        return res.status(400).json({ error: 'name y slug son requeridos' });
    }
    const normalizedSlug = String(slug).trim().toLowerCase();
    if (!SLUG_RE.test(normalizedSlug) || RESERVED.has(normalizedSlug)) {
        return res.status(400).json({ error: 'slug inválido (usa minúsculas, números y guiones; no reservado)' });
    }
    if (!admin_username || !admin_password) {
        return res.status(400).json({ error: 'admin_username y admin_password son requeridos' });
    }
    const orgVertical = vertical && isValidVertical(vertical) ? vertical : DEFAULT_VERTICAL;
    const preset = getVertical(orgVertical);

    const client = await db.pool.connect();
    try {
        await client.query('BEGIN');

        const exists = await client.query('SELECT 1 FROM organizations WHERE slug = $1', [normalizedSlug]);
        if (exists.rows.length > 0) {
            await client.query('ROLLBACK');
            return res.status(409).json({ error: 'Ya existe una organización con ese slug' });
        }

        const orgRes = await client.query(
            `INSERT INTO organizations (name, slug, primary_color, logo_url, contact_email, contact_phone, contact_url, vertical)
             VALUES ($1, $2, COALESCE($3, '#3B82F6'), $4, $5, $6, $7, $8)
             RETURNING *`,
            [name, normalizedSlug, primary_color || null, logo_url || null,
                contact_email || null, contact_phone || null, contact_url || null, orgVertical]
        );
        const org = orgRes.rows[0];

        const hash = await bcrypt.hash(admin_password, await bcrypt.genSalt(10));
        await client.query(
            `INSERT INTO users (organization_id, username, password_hash, role)
             VALUES ($1, $2, $3, 'ADMIN')`,
            [org.id, admin_username, hash]
        );

        await client.query(
            `INSERT INTO settings (organization_id, key, value) VALUES ($1, 'is_bot_enabled', 'true')
             ON CONFLICT (organization_id, key) DO NOTHING`,
            [org.id]
        );
        for (const s of preset.defaultServices) {
            await client.query(
                `INSERT INTO services (organization_id, name) VALUES ($1, $2)
                 ON CONFLICT (organization_id, name) DO NOTHING`,
                [org.id, s]
            );
        }
        for (const e of preset.defaultEntities) {
            await client.query(
                `INSERT INTO entities (organization_id, name) VALUES ($1, $2)
                 ON CONFLICT (organization_id, name) DO NOTHING`,
                [org.id, e]
            );
        }

        await client.query('COMMIT');
        res.status(201).json(org);
    } catch (err) {
        await client.query('ROLLBACK');
        console.error('Error creating organization:', err);
        res.status(500).json({ error: 'Error creando organización: ' + err.message });
    } finally {
        client.release();
    }
};

/** SUPERADMIN: suspend / reactivate a tenant. */
const toggleActive = async (req, res) => {
    try {
        const { rows } = await db.query(
            'UPDATE organizations SET is_active = NOT is_active, updated_at = NOW() WHERE id = $1 RETURNING id, name, slug, is_active',
            [req.params.id]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Organización no encontrada' });
        res.json(rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

/**
 * Update branding. SUPERADMIN may update any org (via :id); an org ADMIN may update
 * only their own organization (id taken from their tenant context).
 */
const update = async (req, res) => {
    const isSuper = req.user && req.user.role === 'SUPERADMIN';
    const orgId = isSuper && req.params.id ? req.params.id : req.organizationId;
    if (!orgId) return res.status(400).json({ error: 'No se pudo determinar la organización' });

    const { name, logo_url, primary_color, contact_email, contact_phone, contact_url } = req.body;
    try {
        const { rows } = await db.query(
            `UPDATE organizations SET
                name = COALESCE($2, name),
                logo_url = COALESCE($3, logo_url),
                primary_color = COALESCE($4, primary_color),
                contact_email = COALESCE($5, contact_email),
                contact_phone = COALESCE($6, contact_phone),
                contact_url = COALESCE($7, contact_url),
                updated_at = NOW()
             WHERE id = $1
             RETURNING *`,
            [orgId, name || null, logo_url || null, primary_color || null,
                contact_email || null, contact_phone || null, contact_url || null]
        );
        if (rows.length === 0) return res.status(404).json({ error: 'Organización no encontrada' });
        res.json(rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

module.exports = { getBranding, listPublic, list, create, toggleActive, update };
