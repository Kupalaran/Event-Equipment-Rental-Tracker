import { Router } from 'express';
import * as equipment from '../controllers/equipmentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', requireAuth, equipment.list);
router.get('/availability', requireAuth, equipment.availability);
router.get('/units', requireRole('owner', 'staff'), equipment.listUnits);
router.patch('/units/:unitId', requireRole('owner', 'staff'), equipment.updateUnit);
router.delete('/units/:unitId', requireRole('owner'), equipment.removeUnit);
router.get('/:id/units', requireAuth, equipment.listItemUnits);
router.post('/:id/units', requireRole('owner', 'staff'), equipment.createUnit);
router.get('/:id', requireAuth, equipment.getOne);
router.post('/', requireRole('owner', 'staff'), equipment.create);
router.put('/:id', requireRole('owner', 'staff'), equipment.update);
router.delete('/:id', requireRole('owner'), equipment.remove);

export default router;
