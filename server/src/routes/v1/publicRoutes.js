import { Router } from 'express';
import {
  health,
  listPlans,
  listAds,
  listReleases,
  latestRelease,
  notifyRelease,
  trackDownloadInterest,
  submitFeedback,
} from '../../controllers/publicController.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getLanding } from '../../controllers/landingController.js';
import { feedbackBodySchema, notifyBodySchema, releaseIdParamsSchema } from '../../validators/admin.js';
import { publicWriteLimiter, feedbackLimiter } from '../../middlewares/rateLimit.js';

const router = Router();

router.get('/health', asyncHandler(health));
router.get('/plans', asyncHandler(listPlans));
router.get('/ads/active', asyncHandler(listAds));
router.get('/releases', asyncHandler(listReleases));
router.get('/releases/latest', asyncHandler(latestRelease));
router.post(
  '/releases/:id/notify',
  publicWriteLimiter,
  validate({ params: releaseIdParamsSchema, body: notifyBodySchema }),
  asyncHandler(notifyRelease)
);
router.post(
  '/releases/:id/download-interest',
  publicWriteLimiter,
  validate({ params: releaseIdParamsSchema }),
  asyncHandler(trackDownloadInterest)
);
router.post('/feedback', feedbackLimiter, validate({ body: feedbackBodySchema }), asyncHandler(submitFeedback));

router.get('/landing', asyncHandler(getLanding));

export default router;
