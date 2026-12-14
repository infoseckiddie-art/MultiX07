import { Router } from 'express';
import {
  activate,
  me,
  logout,
  checkUpdate,
  listAccounts,
  createAccount,
  deleteAccounts,
  deleteAccountById,
} from '../../controllers/desktopController.js';
import { requireDesktopAuth } from '../../middlewares/desktopAuth.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { loginLimiter, translateLimiter } from '../../middlewares/rateLimit.js';
import { getTranslateStatus, translateText } from '../../controllers/translationController.js';
import {
  activateBodySchema,
  createDesktopAccountBodySchema,
  deleteDesktopAccountBodySchema,
  desktopAccountIdParamsSchema,
  translateBodySchema,
} from '../../validators/desktop.js';

const router = Router();

router.post(
  '/activate',
  loginLimiter,
  validate({ body: activateBodySchema }),
  asyncHandler(activate)
);

// Update checks are intentionally public: the client polls them before and
// after activation, and they only expose already-published release metadata.
router.get('/update-check', asyncHandler(checkUpdate));
router.get('/updates/check', asyncHandler(checkUpdate));
router.get('/releases/check', asyncHandler(checkUpdate));

router.use(requireDesktopAuth);

router.get('/me', asyncHandler(me));
router.post('/logout', asyncHandler(logout));

router.get('/translate/status', translateLimiter, asyncHandler(getTranslateStatus));
router.post(
  '/translate',
  translateLimiter,
  validate({ body: translateBodySchema }),
  asyncHandler(translateText)
);

router.get('/accounts', asyncHandler(listAccounts));
router.post(
  '/accounts',
  validate({ body: createDesktopAccountBodySchema }),
  asyncHandler(createAccount)
);
router.delete(
  '/accounts',
  validate({ body: deleteDesktopAccountBodySchema }),
  asyncHandler(deleteAccounts)
);
router.delete(
  '/accounts/:id',
  validate({ params: desktopAccountIdParamsSchema }),
  asyncHandler(deleteAccountById)
);

export default router;
