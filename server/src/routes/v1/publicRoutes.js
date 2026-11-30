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
import { feedbackBodySchema, notifyBodySchema, releaseIdParamsSchema } from '../../validators/admin.js';
import { publicWriteLimiter, feedbackLimiter } from '../../middlewares/rateLimit.js';

const router = Router();

router.get('/health', health);
router.get('/plans', listPlans);
router.get('/ads/active', listAds);
router.get('/releases', listReleases);
router.get('/releases/latest', latestRelease);
router.post(
  '/releases/:id/notify',
  publicWriteLimiter,
  validate({ params: releaseIdParamsSchema, body: notifyBodySchema }),
  notifyRelease
);
router.post(
  '/releases/:id/download-interest',
  publicWriteLimiter,
  validate({ params: releaseIdParamsSchema }),
  trackDownloadInterest
);
router.post('/feedback', feedbackLimiter, validate({ body: feedbackBodySchema }), submitFeedback);

export default router;
