import { Router } from 'express';
import * as equipment from '../controllers/equipmentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, equipment.list);
router.get('/availability', requireAuth, equipment.availability);
router.get('/:id', requireAuth, equipment.getOne);
router.post('/', requireRole('owner', 'staff'), equipment.create);
router.put('/:id', requireRole('owner', 'staff'), equipment.update);
router.delete('/:id', requireRole('owner'), equipment.remove);

export default router;
