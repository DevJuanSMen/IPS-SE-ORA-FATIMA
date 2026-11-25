/**
 * Multi-tenant migration.
 *
 * Transforms the original single-tenant schema into a SaaS shared-database model
 * where every row belongs to an `organization` (tenant, resolved by subdomain).
 *
 * It is idempotent and safe to run on every boot:
 *  - On a fresh database it just fills in the per-tenant constraints/seed.
 *  - On the existing production database it adds `organization_id` to every
 *    tenant-scoped table, creates the default organization and backfills all
 *    pre-existing rows to it, then swaps global UNIQUE constraints for per-org ones.
 *
 * Runs AFTER db/schema.js (which already creates the `organizations`, `users`
 * and `doctors` tables with the correct shape for fresh installs).
 */

const { pool } = require('./index');
const bcrypt = require('bcryptjs');

// Tables that hold tenant-owned data. `users` and `doctors` already get their
// organization_id from schema.js, but we still ensure/backfill them here so an
// existing database is upgraded correctly.
const TENANT_TABLES = [
  'users',
  'doctors',
  'patients',
  'services',
  'specialties',
  'entities',
  'doctor_schedules',
  'doctor_blocks',
  'appointments',
  'conversation_sessions',
  'messages',
  'patient_results',
  'chatbot_faqs',
  'patient_messages',
  'settings',
];

// Default organization the legacy single-tenant data is migrated into. Kept generic
// on purpose; when upgrading a real single-tenant deployment, set DEFAULT_ORG_NAME /
// DEFAULT_ORG_SLUG env vars to that clinic's actual name/subdomain.
const DEFAULT_ORG = {
  name: process.env.DEFAULT_ORG_NAME || 'Clínica Demo',
  slug: process.env.DEFAULT_ORG_SLUG || 'demo',
  contactUrl: process.env.DEFAULT_ORG_CONTACT_URL || null,
};

async function tableExists(client, table) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_name = $1`,
    [table]
  );
  return rows.length > 0;
}

async function columnExists(client, table, column) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.columns WHERE table_name = $1 AND column_name = $2`,
    [table, column]
  );
  return rows.length > 0;
}

async function ensureDefaultOrg(client) {
  const existing = await client.query(
    `SELECT id FROM organizations WHERE slug = $1`,
    [DEFAULT_ORG.slug]
  );
  if (existing.rows.length > 0) return existing.rows[0].id;

  const inserted = await client.query(
    `INSERT INTO organizations (name, slug, contact_url)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [DEFAULT_ORG.name, DEFAULT_ORG.slug, DEFAULT_ORG.contactUrl]
  );
  console.log(`[MT] Default organization created: ${DEFAULT_ORG.name} (${DEFAULT_ORG.slug})`);
  return inserted.rows[0].id;
}

async function addOrgColumnAndBackfill(client, table, defaultOrgId) {
  if (!(await tableExists(client, table))) return;

  if (!(await columnExists(client, table, 'organization_id'))) {
    await client.query(
      `ALTER TABLE ${table} ADD COLUMN organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE`
    );
    console.log(`[MT] Added organization_id to ${table}`);
  }

  // Backfill legacy rows. SUPERADMIN users legitimately keep organization_id = NULL.
  if (table === 'users') {
    await client.query(
      `UPDATE ${table} SET organization_id = $1
       WHERE organization_id IS NULL AND role <> 'SUPERADMIN'`,
      [defaultOrgId]
    );
  } else {
    await client.query(
      `UPDATE ${table} SET organization_id = $1 WHERE organization_id IS NULL`,
      [defaultOrgId]
    );
  }

  await client.query(`CREATE INDEX IF NOT EXISTS idx_${table}_org ON ${table} (organization_id)`);
}

/**
 * Replace a global UNIQUE(col) constraint with a per-tenant UNIQUE(organization_id, col).
 * Drops any existing single-column unique constraint on `col` first.
 */
async function makePerOrgUnique(client, table, col) {
  if (!(await tableExists(client, table))) return;

  // Drop legacy single-column unique constraints referencing only `col`.
  const { rows: cons } = await client.query(
    `SELECT tc.constraint_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
      WHERE tc.table_name = $1
        AND tc.constraint_type = 'UNIQUE'
      GROUP BY tc.constraint_name
     HAVING COUNT(*) = 1
        AND MAX(kcu.column_name) = $2`,
    [table, col]
  );
  for (const c of cons) {
    await client.query(`ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${c.constraint_name}`);
    console.log(`[MT] Dropped legacy global unique ${c.constraint_name} on ${table}(${col})`);
  }

  const idxName = `uq_${table}_org_${col}`;
  await client.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS ${idxName} ON ${table} (organization_id, ${col})`
  );
}

/** Seed the default per-org settings row(s). */
async function seedOrgSettings(client, orgId) {
  if (!(await tableExists(client, 'settings'))) return;
  await client.query(
    `INSERT INTO settings (organization_id, key, value)
     VALUES ($1, 'is_bot_enabled', 'true')
     ON CONFLICT (organization_id, key) DO NOTHING`,
    [orgId]
  );
}

/**
 * Seed the default catalog (services + entities) for the given org, but only if
 * it has no services yet. This covers a fresh install of the default org; the
 * existing production org already has its catalog (backfilled above), and new
 * tenants get their own catalog seeded during onboarding.
 */
async function seedDefaultCatalog(client, orgId) {
  const { rows } = await client.query(
    `SELECT 1 FROM services WHERE organization_id = $1 LIMIT 1`,
    [orgId]
  );
  if (rows.length > 0) return;

  const services = [
    'Laboratorio Clinico', 'Medicina Especializada', 'Ecografia', 'Radiografias',
    'Fisioterapia', 'Odontologia', 'Enfermeria', 'Medicina General',
  ];
  for (const name of services) {
    await client.query(
      `INSERT INTO services (organization_id, name) VALUES ($1, $2)
       ON CONFLICT (organization_id, name) DO NOTHING`,
      [orgId, name]
    );
  }

  const entities = ['PARTICULAR', 'ARL', 'SOAT', 'MEDICINA PREPAGADA'];
  for (const name of entities) {
    await client.query(
      `INSERT INTO entities (organization_id, name) VALUES ($1, $2)
       ON CONFLICT (organization_id, name) DO NOTHING`,
      [orgId, name]
    );
  }
  console.log('[MT] Seeded default catalog (services + entities) for default org');
}

/**
 * Bootstrap the platform SUPERADMIN from env vars, if configured and not present.
 * SUPERADMIN accounts live outside any organization (organization_id = NULL) and
 * manage tenants via /api/organizations.
 */
async function ensureSuperadmin(client) {
  const username = process.env.SUPERADMIN_USERNAME;
  const password = process.env.SUPERADMIN_PASSWORD;
  if (!username || !password) return;

  const existing = await client.query(
    `SELECT 1 FROM users WHERE role = 'SUPERADMIN' AND username = $1 AND organization_id IS NULL`,
    [username]
  );
  if (existing.rows.length > 0) return;

  const hash = await bcrypt.hash(password, await bcrypt.genSalt(10));
  await client.query(
    `INSERT INTO users (organization_id, username, password_hash, role)
     VALUES (NULL, $1, $2, 'SUPERADMIN')`,
    [username, hash]
  );
  console.log(`[MT] SUPERADMIN account created: ${username}`);
}

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // settings originally had PRIMARY KEY (key); it must become (organization_id, key).
    if (await tableExists(client, 'settings')) {
      await client.query(`ALTER TABLE settings DROP CONSTRAINT IF EXISTS settings_pkey`);
    }

    const defaultOrgId = await ensureDefaultOrg(client);

    for (const table of TENANT_TABLES) {
      await addOrgColumnAndBackfill(client, table, defaultOrgId);
    }

    // Per-tenant uniqueness (was globally unique in the single-tenant schema).
    await makePerOrgUnique(client, 'users', 'username');
    await makePerOrgUnique(client, 'services', 'name');
    await makePerOrgUnique(client, 'entities', 'name');
    await makePerOrgUnique(client, 'patients', 'phone');
    await makePerOrgUnique(client, 'conversation_sessions', 'phone');

    // settings composite primary key.
    if (await tableExists(client, 'settings')) {
      await client.query(
        `DO $$ BEGIN
           IF NOT EXISTS (
             SELECT 1 FROM information_schema.table_constraints
             WHERE table_name = 'settings' AND constraint_type = 'PRIMARY KEY'
           ) THEN
             ALTER TABLE settings ADD PRIMARY KEY (organization_id, key);
           END IF;
         END $$;`
      );
    }

    await seedOrgSettings(client, defaultOrgId);
    await seedDefaultCatalog(client, defaultOrgId);
    await ensureSuperadmin(client);

    await client.query('COMMIT');
    console.log('[MT] Multi-tenant migration completed successfully');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[MT] Multi-tenant migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrate().then(() => process.exit()).catch(() => process.exit(1));
}

module.exports = migrate;
