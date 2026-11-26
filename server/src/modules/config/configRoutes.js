const express = require('express');
const router = express.Router();
const controller = require('./ConfigController');
const authMiddleware = require('../../middleware/authMiddleware');

router.get('/', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.get);
router.put('/', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.update);

module.exports = router;
