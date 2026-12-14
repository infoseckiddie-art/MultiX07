import { Router } from 'express';
import { listAccounts, createAccount, deleteAccount } from '../../controllers/accountController.js';
import { requireAuth } from '../../middlewares/auth.js';
import { validate } from '../../middlewares/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { createAccountBodySchema } from '../../validators/account.js';
import { idParamsSchema } from '../../validators/common.js';

const router = Router();

function rejectEdit(_req, res) {
  return res.status(405).json({
    success: false,
    error: {
      code: 'METHOD_NOT_ALLOWED',
      message: 'Connected accounts cannot be edited from the web dashboard',
    },
  });
}

router.use(requireAuth);
router.get('/', asyncHandler(listAccounts));
router.post('/', validate({ body: createAccountBodySchema }), asyncHandler(createAccount));
router.put('/:id', rejectEdit);
router.patch('/:id', rejectEdit);
router.delete('/:id', validate({ params: idParamsSchema }), asyncHandler(deleteAccount));

export default router;
