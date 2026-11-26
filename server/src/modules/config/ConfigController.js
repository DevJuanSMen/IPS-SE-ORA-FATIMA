/**
 * Admin-facing bot configuration: attention hours + the general info the bot serves
 * during the day. Backed by services/botConfig (stored in org-scoped settings).
 */

const botConfig = require('../../services/botConfig');

function orgIdFor(req) {
  if (req.user && req.user.role === 'SUPERADMIN' && req.query.organizationId) {
    return req.query.organizationId;
  }
  return req.organizationId || (req.user && req.user.organization_id) || null;
}

const get = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  try {
    res.json(await botConfig.getConfig(organizationId));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const update = async (req, res) => {
  const organizationId = orgIdFor(req);
  if (!organizationId) return res.status(400).json({ error: 'No se pudo determinar la organización' });
  const { hours, info } = req.body || {};
  if (!hours && !info) return res.status(400).json({ error: 'Nada que actualizar (hours/info)' });
  try {
    res.json(await botConfig.saveConfig(organizationId, { hours, info }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

module.exports = { get, update };
