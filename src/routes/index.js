import { Router } from 'express';
import authRoutes from './auth.js';
import userRoutes from './users.js';
import equipmentRoutes from './equipment.js';
import rentalRoutes from './rentals.js';
import paymentRoutes from './payments.js';
import reportRoutes, { holidaysRouter } from './reports.js';

const api = Router();

api.get('/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));
api.use('/auth', authRoutes);
api.use('/users', userRoutes);
api.use('/equipment', equipmentRoutes);
api.use('/rentals', rentalRoutes);
api.use('/payments', paymentRoutes);
api.use('/reports', reportRoutes);
api.use('/holidays', holidaysRouter);

export default api;
