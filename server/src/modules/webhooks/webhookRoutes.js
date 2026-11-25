const express = require('express');
const router = express.Router();
const controller = require('./ghlWebhookController');

// Public endpoint hit by GHL. Authenticity is verified via the signed payload
// (x-wh-signature) against GHL_WEBHOOK_PUBLIC_KEY, not via our auth middleware.
router.post('/ghl', controller.receive);

module.exports = router;
