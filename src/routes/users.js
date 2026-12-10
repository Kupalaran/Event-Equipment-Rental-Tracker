import { Router } from 'express';
import * as users from '../controllers/userController.js';
import { requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/', requireRole('owner', 'staff'), users.list);
router.get('/:id', requireRole('owner', 'staff'), users.getOne);
router.post('/', requireRole('owner', 'staff'), users.create);
router.put('/:id', requireRole('owner'), users.update);
router.delete('/:id', requireRole('owner'), users.remove);

export default router;
