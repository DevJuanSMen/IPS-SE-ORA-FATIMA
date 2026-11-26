/**
 * Foundations migration (SaaS + GoHighLevel integration groundwork).
 *
 * Runs AFTER db/schema.js and db/multitenant.js. Idempotent and safe on every boot.
 *
 * Adds the structures the GHL-hub SaaS needs:
 *  - organizations.vertical / organizations.config  -> multi-vertical support
 *    (medical, veterinary, ...), with per-vertical terminology/catalog in `config`.
 *  - branches                                        -> a clinic/IPS has several sedes
 *    (cities), all sharing ONE GHL Location (one number); each sede maps to its own
 *    GHL calendar.
 *  - ghl_integrations                                -> per-organization GHL OAuth
 *    tokens (one GHL Location per organization). Tokens are stored encrypted at rest.
 *  - branch_id on doctors/schedules/blocks/appointments/users (staff) -> per-sede scope.
 *  - external-id mapping columns (ghl_contact_id, ghl_appointment_id) -> keep our rows
 *    linked to their GHL counterparts.
 */

const { pool } = require('./index');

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

async function addColumn(client, table, column, ddl) {
  if (!(await tableExists(client, table))) return;
  if (!(await columnExists(client, table, column))) {
    await client.query(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`[FND] Added ${table}.${column}`);
  }
}

async function migrate() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Multi-vertical support on organizations.
    await addColumn(client, 'organizations', 'vertical',
      `vertical VARCHAR(50) NOT NULL DEFAULT 'medical'`);
    await addColumn(client, 'organizations', 'config',
      `config JSONB NOT NULL DEFAULT '{}'::jsonb`);

    // 2. Sedes (branches). All sedes of one org share a single GHL Location/number;
    //    each sede is backed by its own GHL calendar.
    await client.query(`
      CREATE TABLE IF NOT EXISTS branches (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        name VARCHAR(200) NOT NULL,
        city VARCHAR(120),
        address TEXT,
        phone VARCHAR(30),
        ghl_calendar_id VARCHAR(100),
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_branches_org ON branches (organization_id)`);

    // 3. GHL integration: one GHL Location (sub-account) per organization. Tokens
    //    (access/refresh) are encrypted with utils/crypto before being stored here.
    await client.query(`
      CREATE TABLE IF NOT EXISTS ghl_integrations (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        organization_id UUID UNIQUE NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        company_id VARCHAR(100),          -- GHL agency/company id
        location_id VARCHAR(100),         -- GHL sub-account (Location) id
        access_token TEXT,                -- encrypted
        refresh_token TEXT,               -- encrypted
        token_expires_at TIMESTAMPTZ,
        scopes TEXT,
        user_type VARCHAR(20) DEFAULT 'Location',
        status VARCHAR(30) DEFAULT 'disconnected', -- disconnected, connected, error
        last_error TEXT,
        connected_at TIMESTAMPTZ,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await client.query(
      `CREATE INDEX IF NOT EXISTS idx_ghl_integrations_location ON ghl_integrations (location_id)`
    );

    // 4. Per-sede scoping. Nullable so existing rows (and single-sede orgs) keep
    //    working until assigned. conversation_sessions gets branch_id so an inbound
    //    chat can be tagged to the sede it belongs to (single-line sede routing).
    for (const table of ['doctors', 'doctor_schedules', 'doctor_blocks', 'appointments', 'users', 'conversation_sessions']) {
      await addColumn(client, table, 'branch_id',
        `branch_id UUID REFERENCES branches(id) ON DELETE SET NULL`);
    }

    // Each sede can map to a GHL user/team (the advisor who handles that sede's chats)
    // so the bot can assign the conversation on handoff.
    await addColumn(client, 'branches', 'ghl_user_id', `ghl_user_id VARCHAR(100)`);

    // 5. External-id mapping to GHL resources.
    await addColumn(client, 'patients', 'ghl_contact_id', `ghl_contact_id VARCHAR(100)`);
    await addColumn(client, 'appointments', 'ghl_appointment_id', `ghl_appointment_id VARCHAR(100)`);

    await client.query('COMMIT');
    console.log('[FND] Foundations migration completed successfully');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[FND] Foundations migration failed:', err);
    throw err;
  } finally {
    client.release();
  }
}

if (require.main === module) {
  migrate().then(() => process.exit()).catch(() => process.exit(1));
}

module.exports = migrate;
