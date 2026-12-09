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
  sessionLimiter,
} from '../../middlewares/rateLimit.js';

const router = Router();

router.post('/register/request-otp', otpLimiter, validate({ body: emailBodySchema }), asyncHandler(requestRegisterOtp));
router.post('/register/verify-otp', otpVerifyLimiter, validate({ body: verifyOtpBodySchema }), asyncHandler(verifyRegisterOtp));
router.post('/register', validate({ body: registerBodySchema }), asyncHandler(register));
router.post('/login', loginLimiter, validate({ body: loginBodySchema }), asyncHandler(login));
router.post('/refresh', sessionLimiter, asyncHandler(refresh));
router.post('/logout', sessionLimiter, asyncHandler(logout));
router.get('/me', requireAuth, asyncHandler(me));
router.post('/forgot-password', otpLimiter, validate({ body: emailBodySchema }), asyncHandler(forgotPassword));
router.post('/reset-password/verify-otp', otpVerifyLimiter, validate({ body: verifyOtpBodySchema }), asyncHandler(verifyResetOtp));
router.post('/reset-password', otpVerifyLimiter, validate({ body: resetPasswordBodySchema }), asyncHandler(resetPassword));

export default router;
