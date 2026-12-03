import { Router } from 'express';
import {
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
} from '../../controllers/accountController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { createAccountBodySchema, updateAccountBodySchema } from '../../validators/account.js';
import { idParamsSchema } from '../../validators/common.js';

const router = Router();

router.use(requireAuth);
router.get('/', asyncHandler(listAccounts));
router.post('/', validate({ body: createAccountBodySchema }), asyncHandler(createAccount));
router.patch('/:id', validate({ params: idParamsSchema, body: updateAccountBodySchema }), asyncHandler(updateAccount));
router.delete('/:id', validate({ params: idParamsSchema }), asyncHandler(deleteAccount));

export default router;
