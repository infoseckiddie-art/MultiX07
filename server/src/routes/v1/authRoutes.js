import { Router } from 'express';
import {
  requestRegisterOtp,
  verifyRegisterOtp,
  register,
  login,
  refresh,
  logout,
  me,
  forgotPassword,
  verifyResetOtp,
  resetPassword,
} from '../../controllers/authController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  emailBodySchema,
  verifyOtpBodySchema,
  registerBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
} from '../../validators/auth.js';
import {
  loginLimiter,
  otpLimiter,
  otpVerifyLimiter,
} from '../../middlewares/rateLimit.js';

const router = Router();

router.post('/register/request-otp', otpLimiter, validate({ body: emailBodySchema }), requestRegisterOtp);
router.post('/register/verify-otp', otpVerifyLimiter, validate({ body: verifyOtpBodySchema }), verifyRegisterOtp);
router.post('/register', validate({ body: registerBodySchema }), register);
router.post('/login', loginLimiter, validate({ body: loginBodySchema }), login);
router.post('/refresh', asyncHandler(refresh));
router.post('/logout', logout);
router.get('/me', requireAuth, me);
router.post('/forgot-password', otpLimiter, validate({ body: emailBodySchema }), forgotPassword);
router.post('/reset-password/verify-otp', otpVerifyLimiter, validate({ body: verifyOtpBodySchema }), verifyResetOtp);
router.post('/reset-password', otpVerifyLimiter, validate({ body: resetPasswordBodySchema }), resetPassword);

export default router;
