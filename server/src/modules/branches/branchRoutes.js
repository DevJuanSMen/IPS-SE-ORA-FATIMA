const express = require('express');
const router = express.Router();
const controller = require('./BranchController');
const authMiddleware = require('../../middleware/authMiddleware');

router.get('/', authMiddleware(['ADMIN', 'SUPERADMIN', 'RECEPTIONIST', 'DOCTOR', 'LAB']), controller.list);
router.post('/', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.create);
router.put('/:id', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.update);
router.delete('/:id', authMiddleware(['ADMIN', 'SUPERADMIN']), controller.remove);

module.exports = router;
