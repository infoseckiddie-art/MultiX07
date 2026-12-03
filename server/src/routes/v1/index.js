import { Router } from 'express';
import publicRoutes from './publicRoutes.js';
import authRoutes from './authRoutes.js';
import userRoutes from './userRoutes.js';
import accountRoutes from './accountRoutes.js';
import subscriptionRoutes from './subscriptionRoutes.js';
import desktopRoutes from './desktopRoutes.js';

const router = Router();

router.use(publicRoutes);
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/accounts', accountRoutes);
router.use('/subscription', subscriptionRoutes);
router.use('/desktop', desktopRoutes);

export default router;
