import { Router } from 'express';
import * as rentals from '../controllers/rentalController.js';
import * as payments from '../controllers/paymentController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.use(requireAuth);
router.get('/', rentals.list);
router.post('/quote', rentals.quote);
router.post('/', rentals.create);
router.get('/:id', rentals.getOne);
router.put('/:id', rentals.update);
router.patch('/:id/status', rentals.changeStatus);
router.post('/:id/return', requireRole('owner', 'staff'), rentals.checkIn);
router.post('/:id/notify', requireRole('owner', 'staff'), rentals.notify);
router.delete('/:id', requireRole('owner'), rentals.remove);

// Payments that belong to one rental
router.post('/:id/payments', requireRole('owner', 'staff'), payments.record);
router.post('/:id/checkout', payments.checkout);

export default router;
