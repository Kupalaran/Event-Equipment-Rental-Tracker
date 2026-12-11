import { Router } from 'express';
import * as payments from '../controllers/paymentController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Called by Xendit's servers, so no user session: protected by the x-callback-token check instead.
router.post('/xendit/webhook', payments.webhook);

router.use(requireAuth);
router.get('/', payments.list);
router.get('/online/status', payments.onlineStatus);
router.get('/:id', payments.getOne);
router.post('/:id/verify', payments.verify);
router.post('/:id/simulate', payments.simulate);

export default router;
