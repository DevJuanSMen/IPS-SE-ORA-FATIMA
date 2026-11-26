/**
 * GHL → conversational bot bridge, with sede routing, attention hours and advisor
 * handoff (all admin-configurable). Inbound GHL messages flow:
 *
 *   1. Tag the conversation to a SEDE (single WhatsApp line, 3 sedes): if the org has
 *      >1 sede and the chat has none yet, the bot shows a sede menu and captures the
 *      pick; a single-sede org auto-assigns. The sede drives who sees the chat.
 *   2. ATTENTION HOURS: inside the full-bot window (default 6pm–9am) the full booking
 *      engine (WhatsAppController) runs; outside it the bot serves the configured
 *      general info and HANDS OFF to the sede's advisor in GHL.
 *
 * Advisors answer in GHL's native inbox; on handoff we assign the contact to the
 * sede's GHL user so only that sede sees it. See [[dental-mvp-client]].
 */

const db = require('../../db');
const messaging = require('../../services/messaging');
const botConfig = require('../../services/botConfig');
const WhatsAppController = require('../whatsapp/WhatsAppController');
const ghlContacts = require('../integrations/ghl/ghlContacts');

function makeGhlClient(organizationId) {
  return {
    async getNumberId() { return null; },
    async sendMessage(chatId, text) {
      const phone = String(chatId).split('@')[0];
      return messaging.notify(organizationId, phone, text);
    },
  };
}

async function loadSedes(organizationId) {
  const { rows } = await db.query(
    `SELECT id, name, city, ghl_user_id FROM branches
      WHERE organization_id = $1 AND is_active = TRUE ORDER BY created_at ASC`,
    [organizationId]
  );
  return rows;
}

async function setSessionBranch(organizationId, phone, branchId) {
  await db.query(
    `UPDATE conversation_sessions SET branch_id = $1, updated_at = NOW()
      WHERE organization_id = $2 AND phone = $3`,
    [branchId, organizationId, phone]
  );
}

/** Match a user's reply to a sede: by list number, city, or name. */
function matchSede(sedes, text) {
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const t = norm(text.trim());
  const n = parseInt(t, 10);
  if (!isNaN(n) && n >= 1 && n <= sedes.length) return sedes[n - 1];
  return sedes.find((s) =>
    (s.city && t.includes(norm(s.city))) ||
    (s.name && t.includes(norm(s.name)))
  ) || null;
}

function sedeMenu(sedes) {
  const lines = sedes.map((s, i) => `${i + 1}. ${s.name}${s.city ? ` (${s.city})` : ''}`);
  return `👋 ¡Hola! ¿Con cuál de nuestras sedes deseas comunicarte?\n\n${lines.join('\n')}\n\nResponde con el número o el nombre de la ciudad.`;
}

function composeInfo(info) {
  const blocks = [];
  if (info.general) blocks.push(info.general);
  if (info.services) blocks.push(`🦷 *Servicios*\n${info.services}`);
  if (info.prices) blocks.push(`💲 *Precios*\n${info.prices}`);
  if (info.hours) blocks.push(`🕐 *Horarios*\n${info.hours}`);
  if (info.addresses) blocks.push(`📍 *Direcciones*\n${info.addresses}`);
  return blocks.length ? blocks.join('\n\n') : 'Gracias por escribirnos. En breve te atendemos.';
}

/** Stop the bot for this chat and route it to the sede's advisor in GHL. */
async function handoff(organizationId, phone, contactId, sede) {
  await db.query(
    `UPDATE conversation_sessions SET is_bot_active = FALSE, advisor_requested = TRUE, updated_at = NOW()
      WHERE organization_id = $1 AND phone = $2`,
    [organizationId, phone]
  );
  if (contactId && sede && sede.ghl_user_id) {
    try {
      await ghlContacts.assignContactToUser(organizationId, contactId, sede.ghl_user_id);
    } catch (err) {
      console.error('[BOT] GHL assign on handoff failed:', err.response ? err.response.data : err.message);
    }
  }
}

async function handleInbound(organizationId, payload) {
  const rawPhone = payload.phone || (payload.contact && payload.contact.phone);
  const text = (payload.body || payload.message || '').trim();
  const contactId = payload.contactId || (payload.contact && payload.contact.id) || null;
  if (!rawPhone || !text) return;

  const phone = WhatsAppController.formatPhoneNumber(rawPhone);

  // Log inbound once here (engine is told to skip its own inbound log).
  await WhatsAppController.logMessage(phone, text, false, organizationId);

  const session = await WhatsAppController.getOrCreateSession(phone, organizationId);
  // Already handed to an advisor: the bot stays silent.
  if (session.is_bot_active === false) return;

  const sendReply = async (t) => {
    await messaging.notify(organizationId, phone, t);
    await WhatsAppController.logMessage(phone, t, true, organizationId);
  };

  // 1. Sede routing.
  const sedes = await loadSedes(organizationId);
  let currentBranch = sedes.find((s) => s.id === session.branch_id) || null;
  if (!currentBranch && sedes.length === 1) {
    currentBranch = sedes[0];
    await setSessionBranch(organizationId, phone, currentBranch.id);
  } else if (!currentBranch && sedes.length > 1) {
    const picked = matchSede(sedes, text);
    if (!picked) { await sendReply(sedeMenu(sedes)); return; }
    currentBranch = picked;
    await setSessionBranch(organizationId, phone, currentBranch.id);
    // fall through: greet + continue with this message's intent in the right window
  }

  // 2. Attention-hours window.
  const cfg = await botConfig.getConfig(organizationId);
  if (botConfig.isFullBotWindow(cfg.hours)) {
    // Full bot: hand to the booking engine (it replies via GHL).
    const client = makeGhlClient(organizationId);
    const msg = {
      from: phone, body: text, type: 'chat', isStatus: false, id: {},
      _organizationId: organizationId, _skipInboundLog: true,
      async reply(t) {
        await messaging.notify(organizationId, phone, t);
        await WhatsAppController.logMessage(phone, t, true, organizationId);
      },
    };
    await WhatsAppController.handleMessage(client, msg, true);
    return;
  }

  // 3. Info window: serve general info, then hand off to the sede's advisor.
  await sendReply(composeInfo(cfg.info));
  if (cfg.info.handoffMessage) await sendReply(cfg.info.handoffMessage);
  await handoff(organizationId, phone, contactId, currentBranch);
}

module.exports = { handleInbound };
