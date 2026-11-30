import { Router } from 'express';
import {
  adminLogin,
  adminRefresh,
  adminLogout,
  getStats,
  listUsers,
  updateUser,
  deleteUser,
  listPlans,
  createPlan,
  updatePlan,
  deletePlan,
  listInviteCodes,
  createInviteCode,
  updateInviteCode,
  deleteInviteCode,
  listAds,
  createAd,
  updateAd,
  deleteAd,
  listFeedback,
  updateFeedback,
  deleteFeedback,
  listAccounts,
  listReleases,
  createRelease,
  updateRelease,
  deleteRelease,
  setLatestRelease,
  downloadReleaseAdmin,
  releaseNotifications,
  downloadStats,
  listAuditLogs,
} from '../controllers/adminController.js';
import {
  getLandingAdmin,
  updateSectionOrder,
  updateSection,
  createItem,
  updateItem,
  deleteItem,
  reorderItems,
  resetLanding,
} from '../controllers/landingController.js';
import { requireAuth, requireAdmin } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema, pageQuerySchema, objectIdSchema } from '../validators/common.js';
import {
  adminUserQuerySchema,
  adminFeedbackQuerySchema,
  adminUserUpdateSchema,
  planBodySchema,
  planUpdateSchema,
  inviteCodeBodySchema,
  inviteCodeUpdateSchema,
  adBodySchema,
  releaseBodySchema,
  releaseUpdateSchema,
  feedbackStatusSchema,
} from '../validators/admin.js';
import {
  sectionOrderSchema,
  collectionKeySchema,
  sectionKeySchema,
  reorderSchema,
  resetSchema,
} from '../validators/landing.js';
import { loginBodySchema } from '../validators/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { adminLoginLimiter } from '../middlewares/rateLimit.js';
import { z } from 'zod';
import { releaseUpload } from '../utils/releaseStorage.js';
import { badRequest } from '../utils/AppError.js';

const router = Router();

function releaseUploadMiddleware(req, res, next) {
  releaseUpload.single('installer')(req, res, (error) => {
    if (!error) return next();
    if (error.code === 'LIMIT_FILE_SIZE') return next(badRequest('Installer file exceeds maximum size'));
    return next(error);
  });
}

router.post('/auth/login', adminLoginLimiter, validate({ body: loginBodySchema }), asyncHandler(adminLogin));
router.post('/auth/refresh', asyncHandler(adminRefresh));
router.post('/auth/logout', asyncHandler(adminLogout));

router.use(requireAuth, requireAdmin);

router.get('/stats', asyncHandler(getStats));

router.get('/users', validate({ query: adminUserQuerySchema }), asyncHandler(listUsers));
router.patch('/users/:id', validate({ params: idParamsSchema, body: adminUserUpdateSchema }), asyncHandler(updateUser));
router.delete('/users/:id', validate({ params: idParamsSchema }), asyncHandler(deleteUser));

router.get('/plans', asyncHandler(listPlans));
router.post('/plans', validate({ body: planBodySchema }), asyncHandler(createPlan));
router.patch('/plans/:id', validate({ params: idParamsSchema, body: planUpdateSchema }), asyncHandler(updatePlan));
router.delete('/plans/:id', validate({ params: idParamsSchema }), asyncHandler(deletePlan));

router.get('/invite-codes', validate({ query: pageQuerySchema }), asyncHandler(listInviteCodes));
router.post('/invite-codes', validate({ body: inviteCodeBodySchema }), asyncHandler(createInviteCode));
router.patch('/invite-codes/:id', validate({ params: idParamsSchema, body: inviteCodeUpdateSchema }), asyncHandler(updateInviteCode));
router.delete('/invite-codes/:id', validate({ params: idParamsSchema }), asyncHandler(deleteInviteCode));

router.get('/ads', asyncHandler(listAds));
router.post('/ads', validate({ body: adBodySchema }), asyncHandler(createAd));
router.patch('/ads/:id', validate({ params: idParamsSchema, body: adBodySchema.partial() }), asyncHandler(updateAd));
router.delete('/ads/:id', validate({ params: idParamsSchema }), asyncHandler(deleteAd));

router.get('/feedbacks', validate({ query: adminFeedbackQuerySchema }), asyncHandler(listFeedback));
router.patch('/feedbacks/:id', validate({ params: idParamsSchema, body: feedbackStatusSchema }), asyncHandler(updateFeedback));
router.delete('/feedbacks/:id', validate({ params: idParamsSchema }), asyncHandler(deleteFeedback));

router.get('/accounts', validate({ query: pageQuerySchema }), asyncHandler(listAccounts));

router.get('/releases', asyncHandler(listReleases));
router.post('/releases', releaseUploadMiddleware, validate({ body: releaseBodySchema }), asyncHandler(createRelease));
router.patch('/releases/:id', releaseUploadMiddleware, validate({ params: idParamsSchema, body: releaseUpdateSchema }), asyncHandler(updateRelease));
router.post('/releases/:id/set-latest', validate({ params: idParamsSchema }), asyncHandler(setLatestRelease));
router.get('/releases/:id/download', validate({ params: idParamsSchema }), asyncHandler(downloadReleaseAdmin));
router.delete('/releases/:id', validate({ params: idParamsSchema }), asyncHandler(deleteRelease));
router.get('/releases/:id/notifications', validate({ params: idParamsSchema, query: pageQuerySchema }), asyncHandler(releaseNotifications));

router.get('/downloads', asyncHandler(downloadStats));
router.get('/audit-logs', validate({ query: pageQuerySchema }), asyncHandler(listAuditLogs));

router.get('/landing', asyncHandler(getLandingAdmin));
router.patch('/landing/section-order', validate({ body: sectionOrderSchema }), asyncHandler(updateSectionOrder));
router.patch('/landing/sections/:sectionKey', validate({ params: z.object({ sectionKey: sectionKeySchema }), body: z.any() }), asyncHandler(updateSection));
router.post('/landing/items/:collectionKey', validate({ params: z.object({ collectionKey: collectionKeySchema }) }), asyncHandler(createItem));
router.patch('/landing/items/:collectionKey/reorder', validate({ params: z.object({ collectionKey: collectionKeySchema }), body: reorderSchema }), asyncHandler(reorderItems));
router.patch('/landing/items/:collectionKey/:itemId', validate({ params: z.object({ collectionKey: collectionKeySchema, itemId: objectIdSchema }) }), asyncHandler(updateItem));
router.delete('/landing/items/:collectionKey/:itemId', validate({ params: z.object({ collectionKey: collectionKeySchema, itemId: objectIdSchema }) }), asyncHandler(deleteItem));
router.post('/landing/reset', validate({ body: resetSchema }), asyncHandler(resetLanding));

export default router;
