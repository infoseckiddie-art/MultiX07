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
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  updateProfileBodySchema,
  changePasswordBodySchema,
  changeEmailRequestBodySchema,
  changeEmailVerifyBodySchema,
} from '../../validators/user.js';
import { idParamsSchema } from '../../validators/common.js';
import {
  otpLimiter,
  otpVerifyLimiter,
  passwordChangeLimiter,
} from '../../middlewares/rateLimit.js';

const router = Router();

router.use(requireAuth);
router.patch('/me', validate({ body: updateProfileBodySchema }), asyncHandler(updateProfile));
router.patch('/me/password', passwordChangeLimiter, validate({ body: changePasswordBodySchema }), asyncHandler(changePassword));
router.post('/me/email/request-otp', otpLimiter, validate({ body: changeEmailRequestBodySchema }), asyncHandler(requestEmailChange));
router.post('/me/email/verify', otpVerifyLimiter, validate({ body: changeEmailVerifyBodySchema }), asyncHandler(verifyEmailChange));
router.get('/me/sessions', asyncHandler(getSessions));
router.delete('/me/sessions/:id', validate({ params: idParamsSchema }), asyncHandler(deleteSession));

export default router;
