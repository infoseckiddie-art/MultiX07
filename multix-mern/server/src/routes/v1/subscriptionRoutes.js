import { Router } from 'express';
import { getMine, redeem, contact } from '../../controllers/subscriptionController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { redeemBodySchema } from '../../validators/subscription.js';
import { redeemLimiter } from '../../middlewares/rateLimit.js';

const router = Router();

router.use(requireAuth);
router.get('/', asyncHandler(getMine));
router.post('/redeem', redeemLimiter, validate({ body: redeemBodySchema }), asyncHandler(redeem));
router.get('/contact', asyncHandler(contact));

export default router;
