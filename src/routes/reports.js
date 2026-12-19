import { Router } from 'express';
import * as reports from '../controllers/reportController.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

router.get('/summary', requireRole('owner', 'staff'), reports.summary);
router.get('/utilization', requireRole('owner', 'staff'), reports.utilization);
router.get('/email/status', requireRole('owner', 'staff'), reports.emailStatus);

export const holidaysRouter = Router();
holidaysRouter.get('/', requireAuth, reports.holidays);

export default router;
