import { Router } from 'express';
import {
  updateProfile,
  changePassword,
  requestEmailChange,
  verifyEmailChange,
  getSessions,
  deleteSession,
} from '../../controllers/userController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import {
  updateProfileBodySchema,
  changePasswordBodySchema,
  changeEmailRequestBodySchema,
  changeEmailVerifyBodySchema,
} from '../../validators/user.js';
import { idParamsSchema } from '../../validators/common.js';
import { otpLimiter, otpVerifyLimiter } from '../../middlewares/rateLimit.js';

const router = Router();

router.use(requireAuth);
router.patch('/me', validate({ body: updateProfileBodySchema }), updateProfile);
router.patch('/me/password', validate({ body: changePasswordBodySchema }), changePassword);
router.post('/me/email/request-otp', otpLimiter, validate({ body: changeEmailRequestBodySchema }), requestEmailChange);
router.post('/me/email/verify', otpVerifyLimiter, validate({ body: changeEmailVerifyBodySchema }), verifyEmailChange);
router.get('/me/sessions', getSessions);
router.delete('/me/sessions/:id', validate({ params: idParamsSchema }), deleteSession);

export default router;
