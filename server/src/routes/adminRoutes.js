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
  releaseNotifications,
  downloadStats,
  listAuditLogs,
} from '../controllers/adminController.js';
import { requireAuth, requireAdmin } from '../middlewares/auth.js';
import { validate } from '../middlewares/validate.js';
import { idParamsSchema, pageQuerySchema } from '../validators/common.js';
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
import { loginBodySchema } from '../validators/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { adminLoginLimiter } from '../middlewares/rateLimit.js';

const router = Router();

router.post('/auth/login', adminLoginLimiter, validate({ body: loginBodySchema }), adminLogin);
router.post('/auth/refresh', asyncHandler(adminRefresh));
router.post('/auth/logout', adminLogout);

router.use(requireAuth, requireAdmin);

router.get('/stats', getStats);

router.get('/users', validate({ query: adminUserQuerySchema }), listUsers);
router.patch('/users/:id', validate({ params: idParamsSchema, body: adminUserUpdateSchema }), updateUser);
router.delete('/users/:id', validate({ params: idParamsSchema }), deleteUser);

router.get('/plans', listPlans);
router.post('/plans', validate({ body: planBodySchema }), createPlan);
router.patch('/plans/:id', validate({ params: idParamsSchema, body: planUpdateSchema }), updatePlan);
router.delete('/plans/:id', validate({ params: idParamsSchema }), deletePlan);

router.get('/invite-codes', validate({ query: pageQuerySchema }), listInviteCodes);
router.post('/invite-codes', validate({ body: inviteCodeBodySchema }), createInviteCode);
router.patch('/invite-codes/:id', validate({ params: idParamsSchema, body: inviteCodeUpdateSchema }), updateInviteCode);
router.delete('/invite-codes/:id', validate({ params: idParamsSchema }), deleteInviteCode);

router.get('/ads', listAds);
router.post('/ads', validate({ body: adBodySchema }), createAd);
router.patch('/ads/:id', validate({ params: idParamsSchema, body: adBodySchema.partial() }), updateAd);
router.delete('/ads/:id', validate({ params: idParamsSchema }), deleteAd);

router.get('/feedbacks', validate({ query: adminFeedbackQuerySchema }), listFeedback);
router.patch('/feedbacks/:id', validate({ params: idParamsSchema, body: feedbackStatusSchema }), updateFeedback);
router.delete('/feedbacks/:id', validate({ params: idParamsSchema }), deleteFeedback);

router.get('/accounts', validate({ query: pageQuerySchema }), listAccounts);

router.get('/releases', listReleases);
router.post('/releases', validate({ body: releaseBodySchema }), createRelease);
router.patch('/releases/:id', validate({ params: idParamsSchema, body: releaseUpdateSchema }), updateRelease);
router.delete('/releases/:id', validate({ params: idParamsSchema }), deleteRelease);
router.get('/releases/:id/notifications', validate({ params: idParamsSchema, query: pageQuerySchema }), releaseNotifications);

router.get('/downloads', downloadStats);
router.get('/audit-logs', validate({ query: pageQuerySchema }), listAuditLogs);

export default router;
