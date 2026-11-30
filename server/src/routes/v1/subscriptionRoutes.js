import { Router } from 'express';
import { getMine, redeem, contact } from '../../controllers/subscriptionController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { redeemBodySchema } from '../../validators/subscription.js';
import { redeemLimiter } from '../../middlewares/rateLimit.js';

const router = Router();

router.use(requireAuth);
router.get('/', getMine);
router.post('/redeem', redeemLimiter, validate({ body: redeemBodySchema }), redeem);
router.get('/contact', contact);

export default router;
