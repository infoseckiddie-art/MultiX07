import { Router } from 'express';
import {
  health,
  listPlans,
  listAds,
  listReleases,
  latestRelease,
  latestReleasesByPlatform,
  downloadLatestRelease,
  downloadRelease,
  checkReleaseUpdate,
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
router.get('/releases/latest/platforms', asyncHandler(latestReleasesByPlatform));
router.get('/releases/platforms', asyncHandler(latestReleasesByPlatform));
router.get('/releases/latest/download', publicWriteLimiter, asyncHandler(downloadLatestRelease));
router.get('/releases/:id/download', publicWriteLimiter, validate({ params: releaseIdParamsSchema }), asyncHandler(downloadRelease));
router.get('/releases/check', asyncHandler(checkReleaseUpdate));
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
