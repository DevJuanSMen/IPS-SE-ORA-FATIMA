require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Client, LocalAuth } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
const server = http.createServer(app);
const bcrypt = require('bcryptjs');
const initializeSchema = require('./db/schema');
const migrateMultiTenant = require('./db/multitenant');
const migrateFoundations = require('./db/foundations');
const poolDb = require('./db/index');

// Safety net: never let a stray unhandled rejection terminate the server (Node >=15
// would otherwise exit). Background notification sends and jobs are best-effort.
process.on('unhandledRejection', (err) => console.error('[UnhandledRejection]', err));

// Optionally seed a demo ADMIN in the default org (opt-in via env). Lets a fresh
// single-tenant deploy be usable immediately without manual superadmin steps.
async function seedDemoAdmin() {
  const username = process.env.DEMO_ADMIN_USERNAME;
  const password = process.env.DEMO_ADMIN_PASSWORD;
  if (!username || !password) return;
  const slug = process.env.DEFAULT_ORG_SLUG || 'demo';
  const org = await poolDb.query('SELECT id FROM organizations WHERE slug = $1', [slug]);
  if (!org.rows.length) return;
  const orgId = org.rows[0].id;
  const exists = await poolDb.query(
    'SELECT 1 FROM users WHERE organization_id = $1 AND username = $2', [orgId, username]);
  if (exists.rows.length) return;
  const hash = await bcrypt.hash(password, 10);
  await poolDb.query(
    "INSERT INTO users (organization_id, username, password_hash, role) VALUES ($1, $2, $3, 'ADMIN')",
    [orgId, username, hash]);
  console.log(`[SEED] Demo ADMIN '${username}' created in org '${slug}'`);
}

// Initialize Database, then apply the multi-tenant (SaaS) and foundations migrations
// (branches/sedes, GHL integration tables, multi-vertical support), then seed admin.
initializeSchema()
  .then(() => migrateMultiTenant())
  .then(() => migrateFoundations())
  .then(() => seedDemoAdmin())
  .catch(err => console.error('Database initialization error:', err));

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

app.use(cors());
// Capture the raw body so GHL webhook signatures can be verified over the exact bytes.
app.use(express.json({
  limit: '50mb',
  verify: (req, _res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

// Multi-tenant: resolve the organization (from subdomain or X-Org-Slug) for every
// request so downstream controllers can scope their queries by req.organizationId.
const { tenantResolver } = require('./middleware/tenantMiddleware');
app.use(tenantResolver);

// LEGACY: single global WhatsApp bot toggle, tied to the single whatsapp-web.js
// session. `settings` is now keyed per-organization (PK organization_id, key), so there
// is no single global row anymore; we treat the bot as enabled unless EVERY org has it
// disabled. This whole block is removed when messaging migrates to per-tenant GHL
// Conversations (see project-direction-ghl-saas).
let isBotEnabledGlobal = true; // Global in-memory state for the legacy WA session
const loadSettings = async () => {
  try {
    if (!poolDb || typeof poolDb.query !== 'function') {
      console.error('poolDb.query is not a function. Check db/index.js exports.');
      return;
    }
    const res = await poolDb.query(
      `SELECT bool_or(value = 'true') AS enabled FROM settings WHERE key = $1`,
      ['is_bot_enabled']
    );
    if (res.rows.length > 0 && res.rows[0].enabled !== null) {
      isBotEnabledGlobal = res.rows[0].enabled;
      console.log(`[SETTINGS] Global Bot Status: ${isBotEnabledGlobal ? 'ENABLED' : 'DISABLED'}`);
    }
  } catch (e) {
    console.error('Error loading settings:', e);
  }

};
loadSettings();


const port = process.env.PORT || 3001;

// Clear WhatsApp locks recursively if any
const SESSION_PATH = process.env.WHATSAPP_SESSION_PATH || './.wwebjs_auth';
const clearLocks = (dir) => {
  if (!fs.existsSync(dir)) return;
  const files = fs.readdirSync(dir);
  for (const file of files) {
    const fullPath = path.join(dir, file);
    if (fs.lstatSync(fullPath).isDirectory()) {
      clearLocks(fullPath);
    } else if (file === 'SingletonLock') {
      try {
        fs.unlinkSync(fullPath);
        console.log(`Stale Chromium lock removed at: ${fullPath}`);
      } catch (e) {
        console.error(`Error removing lock at ${fullPath}:`, e);
      }
    }
  }
};
clearLocks(SESSION_PATH);

// WhatsApp Client Setup
const client = new Client({
  authStrategy: new LocalAuth({
    clientId: "session", // Explicitly name the session
    dataPath: SESSION_PATH
  }),
  puppeteer: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu',
      '--disable-extensions',
      '--no-first-run',
      '--no-zygote',
      '--single-process',
    ],
    executablePath: process.env.CHROME_PATH || undefined
  }
});

let whatsappStatus = 'disconnected'; // disconnected, qr, ready, error

client.on('qr', (qr) => {
  console.log('QR RECEIVED', qr);
  whatsappStatus = 'qr';
  io.emit('qr', qr);
});

client.on('ready', () => {
  console.log('WhatsApp Client is ready!');
  whatsappStatus = 'ready';
  io.emit('ready');
});

client.on('authenticated', () => {
  console.log('WhatsApp Client authenticated');
  whatsappStatus = 'ready';
});

client.on('auth_failure', msg => {
  console.error('AUTHENTICATION FAILURE', msg);
  whatsappStatus = 'disconnected';
  io.emit('status_sync', { status: 'disconnected', message: 'Fallo de autenticación. Por favor, reinicia la sesión.' });
  try {
    if (fs.existsSync(SESSION_PATH)) {
      console.log('Borrando sesión corrupta después de auth_failure...');
      fs.rmSync(SESSION_PATH, { recursive: true, force: true, maxRetries: 3 });
    }
  } catch(e) { console.error('Error limpiando sesión en auth_failure:', e); }
});

const WhatsAppController = require('./modules/whatsapp/WhatsAppController');
WhatsAppController.setSocket(io);


const serverStartTime = Math.floor(Date.now() / 1000);

client.on('message', async msg => {
  // Ignorar mensajes antiguos del caché para no escribir a todo el mundo al iniciar
  if (msg.timestamp < serverStartTime) {
    console.log(`[BOT-DEBUG] Ignorando mensaje antiguo de ${msg.from}`);
    return;
  }

  // We no longer block messages globally here. We pass the flag to the controller
  // so it can allow messages from testing phones.

  console.log(`[BOT-DEBUG] Mensaje recibido: "${msg.body}" de ${msg.from}`);
  if (msg.body === '!ping') {
    msg.reply('pong');
    return;
  }

  await WhatsAppController.handleMessage(client, msg, isBotEnabledGlobal);
});

const initializeClient = async (isRetry = false) => {
  try {
    whatsappStatus = 'connecting';
    io.emit('status_sync', { status: 'connecting' });
    await client.initialize();
  } catch (err) {
    console.error('Initialization error:', err);

    // If init fails, we should try to close the browser before wiping files
    try {
      await client.destroy();
    } catch (destroyErr) {
      console.error('Error destroying client after init failure:', destroyErr);
    }

    if (!isRetry) {
      console.log('Attempting to recover by clearing session...');
      clearLocks(SESSION_PATH);

      // Add a small delay for OS to release file handles
      await new Promise(resolve => setTimeout(resolve, 1000));

      try {
        if (fs.existsSync(SESSION_PATH)) {
          fs.rmSync(SESSION_PATH, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
          console.log('Session folder wiped for recovery');
        }
      } catch (e) {
        console.error('Failed to wipe session folder (might be busy):', e.message);
      }

      // Wait a bit and retry
      setTimeout(() => initializeClient(true), 2000);
    } else {
      whatsappStatus = 'error';
      io.emit('status_sync', { status: 'error', message: err.message });
    }
  }
};

// Set DISABLE_WHATSAPP=true to run the backend as a pure API server (no Chromium /
// WhatsApp session). Useful for local development and testing the multi-tenant API.
const messaging = require('./services/messaging');
if (process.env.DISABLE_WHATSAPP === 'true') {
  whatsappStatus = 'disabled';
  console.log('[WA] WhatsApp integration disabled (DISABLE_WHATSAPP=true)');
} else {
  // Register the legacy WA session as the messaging fallback for orgs not yet on GHL.
  messaging.setLegacyClient(client);
  initializeClient();
}

// Socket.io connection
io.on('connection', (socket) => {
  console.log('Admin panel connected');

  // Allow manual reset from UI
  socket.emit('status_sync', {
    status: whatsappStatus,
    isBotEnabledGlobal
  });

  socket.on('toggle_global_bot', async (enabled) => {
    isBotEnabledGlobal = enabled;
    try {
      if (poolDb && typeof poolDb.query === 'function') {
        // LEGACY global toggle: applies to all orgs' is_bot_enabled rows (single WA session).
        await poolDb.query('UPDATE settings SET value = $1 WHERE key = $2', [String(enabled), 'is_bot_enabled']);
      }
      io.emit('status_sync', { status: whatsappStatus, isBotEnabledGlobal });
      console.log(`[SETTINGS] Global Bot ${enabled ? 'ENABLED' : 'DISABLED'} by admin`);
    } catch (e) {
      console.error('Error updating bot setting:', e);
    }

  });

  // Allow manual reset from UI

  socket.on('reset_session', async () => {
    console.log('Manual session reset requested');
    try {
      whatsappStatus = 'disconnected';
      io.emit('status_sync', { status: 'disconnected' });

      try {
        await client.destroy();
      } catch (e) {
        console.error('Error destroying client during manual reset:', e);
      }

      await new Promise(resolve => setTimeout(resolve, 1000));

      if (fs.existsSync(SESSION_PATH)) {
        fs.rmSync(SESSION_PATH, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
      }

      console.log('Manual reset complete, exiting for restart...');
      // Restart process (Nodemon or Docker restart policy will handle it)
      process.exit(0);
    } catch (e) {
      console.error('Error during manual reset:', e);
    }
  });
});

app.get('/status', (req, res) => {
  res.json({ status: 'running' });
});

// Routes
app.use('/api/organizations', require('./modules/organizations/organizationRoutes'));
app.use('/api/branches', require('./modules/branches/branchRoutes'));
app.use('/api/config', require('./modules/config/configRoutes'));
app.use('/api/integrations/ghl', require('./modules/integrations/ghl/integrationRoutes'));
// GHL webhooks (public, signature-verified) — inbound messages + appointment events.
app.use('/api/webhooks', require('./modules/webhooks/webhookRoutes'));
app.use('/api/auth', require('./modules/auth/authRoutes'));

const authMiddleware = require('./middleware/authMiddleware');

app.use('/api/services', authMiddleware(), require('./modules/services/serviceRoutes'));
app.use('/api/specialties', authMiddleware(), require('./modules/specialties/specialtyRoutes'));
app.use('/api/doctors', authMiddleware(), require('./modules/doctors/doctorRoutes'));
app.use('/api/entities', authMiddleware(), require('./modules/entities/entityRoutes'));

// Inject client into appointment routes
app.use('/api/appointments', authMiddleware(), require('./modules/appointments/appointmentRoutes')(client));

app.use('/api/chats', authMiddleware(), require('./modules/chat/chatRoutes')(client));
app.use('/api/patients', authMiddleware(), require('./modules/patients/patientRoutes'));
app.use('/api/reports', authMiddleware(), require('./modules/reports/reportsRoutes'));
app.use('/api/chatbot', require('./modules/chatbot/chatbotRoutes'));
app.use('/api/results', authMiddleware(), require('./modules/results/resultsRoutes'));

app.get('/api/catalog', authMiddleware(), (req, res) => {
  try {
    const catalogPath1 = path.join(__dirname, '../catalogos.json'); // /app/catalogos.json
    const catalogPath2 = path.join(__dirname, '../../catalogos.json'); // root fallback

    if (fs.existsSync(catalogPath1)) {
      const data = fs.readFileSync(catalogPath1, 'utf8');
      res.json(JSON.parse(data));
    } else if (fs.existsSync(catalogPath2)) {
      const data = fs.readFileSync(catalogPath2, 'utf8');
      res.json(JSON.parse(data));
    } else {
      res.status(404).json({ error: 'Catalog not found' });
    }
  } catch (error) {
    res.status(500).json({ error: 'Error loading catalog' });
  }
});

// Background Jobs
const AppointmentControllerFactory = require('./modules/appointments/AppointmentController');
const appointmentController = AppointmentControllerFactory(client);

// Check for no-shows and send reminders every 5 minutes
setInterval(() => {
  appointmentController.updateNoShows();
  appointmentController.sendReminders();
}, 5 * 60 * 1000);

// Single-service deploy: serve the built SPA (if present) and fall back to index.html
// for client-side routes. Must come after all /api routes. Skipped in local dev where
// the SPA is served by Vite.
const clientDist = process.env.CLIENT_DIST || path.join(__dirname, '../client-dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
    res.sendFile(path.join(clientDist, 'index.html'));
  });
  console.log('[WEB] Serving SPA from', clientDist);
}

server.listen(port, () => {
  console.log(`Server listening on port ${port}`);
});
