const express = require('express');
const router = express.Router();
const controller = require('./OrganizationController');
const authMiddleware = require('../../middleware/authMiddleware');

// Public: current tenant branding (resolved from subdomain / X-Org-Slug).
router.get('/branding', controller.getBranding);

// DEV ONLY (guarded by ENABLE_DEV_ORG_PICKER): list orgs for the login-page picker.
router.get('/dev-list', controller.listPublic);

// SUPERADMIN: manage tenants across the platform.
router.get('/', authMiddleware(['SUPERADMIN']), controller.list);
router.post('/', authMiddleware(['SUPERADMIN']), controller.create);
router.patch('/:id/toggle', authMiddleware(['SUPERADMIN']), controller.toggleActive);

// Update branding: SUPERADMIN (any org via :id) or org ADMIN (their own org).
router.put('/:id', authMiddleware(['SUPERADMIN']), controller.update);
router.put('/', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.update);

module.exports = router;
