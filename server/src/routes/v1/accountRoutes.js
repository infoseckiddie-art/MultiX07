import { Router } from 'express';
import {
  listAccounts,
  createAccount,
  updateAccount,
  deleteAccount,
} from '../../controllers/accountController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { createAccountBodySchema, updateAccountBodySchema } from '../../validators/account.js';
import { idParamsSchema } from '../../validators/common.js';

const router = Router();

router.use(requireAuth);
router.get('/', listAccounts);
router.post('/', validate({ body: createAccountBodySchema }), createAccount);
router.patch('/:id', validate({ params: idParamsSchema, body: updateAccountBodySchema }), updateAccount);
router.delete('/:id', validate({ params: idParamsSchema }), deleteAccount);

export default router;
