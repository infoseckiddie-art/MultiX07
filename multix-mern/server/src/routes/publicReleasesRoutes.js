import { Router } from 'express';
import {
  listReleases,
  latestReleasesByPlatform,
  downloadLatestRelease,
  downloadRelease,
  checkReleaseUpdate,
} from '../controllers/publicController.js';
import { validate } from '../middlewares/validate.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { releaseIdParamsSchema } from '../validators/admin.js';
import { publicWriteLimiter } from '../middlewares/rateLimit.js';

const router = Router();

router.get('/', asyncHandler(listReleases));
router.get('/latest', asyncHandler(latestReleasesByPlatform));
router.get('/latest/platforms', asyncHandler(latestReleasesByPlatform));
router.get('/platforms', asyncHandler(latestReleasesByPlatform));
router.get('/latest/download', publicWriteLimiter, asyncHandler(downloadLatestRelease));
router.get('/check', asyncHandler(checkReleaseUpdate));
router.get('/download/:id', publicWriteLimiter, validate({ params: releaseIdParamsSchema }), asyncHandler(downloadRelease));
router.get('/:id/download', publicWriteLimiter, validate({ params: releaseIdParamsSchema }), asyncHandler(downloadRelease));

export default router;
