const express = require('express');
const router = express.Router();
const controller = require('./IntegrationController');
const authMiddleware = require('../../../middleware/authMiddleware');

// OAuth callback: hit by GHL in the browser (no auth header; authenticity is carried
// by the signed `state` param), so it must stay unauthenticated.
router.get('/callback', controller.callback);

// Everything else requires an admin of the org (or the platform SUPERADMIN).
router.get('/connect', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.connect);
router.get('/status', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.status);
router.delete('/', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.disconnect);

module.exports = router;
