import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { Plan } from '../models/Plan.js';
import { ensurePlan } from '../services/authService.js';
import { forbidden, notFound } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';
import { audit } from '../utils/audit.js';

async function planFor(user) {
  await ensurePlan(user);
  return Plan.findOne({ slug: user.planSlug });
}

export async function listAccounts(req, res) {
  const [accounts, plan, count] = await Promise.all([
    ConnectedAccount.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
    planFor(req.user),
    ConnectedAccount.countDocuments({ user: req.user._id }),
  ]);
  return ok(res, accounts, {
    used: count,
    max: plan?.maxAccounts ?? 3,
    planSlug: req.user.planSlug,
  });
}

export async function createAccount(req, res) {
  const [plan, count] = await Promise.all([
    planFor(req.user),
    ConnectedAccount.countDocuments({ user: req.user._id }),
  ]);
  const max = plan?.maxAccounts ?? 3;
  if (max !== 0 && count >= max) {
    throw forbidden(`Your ${plan?.title || 'current'} plan allows up to ${max} accounts.`);
  }

  const account = await ConnectedAccount.create({ ...req.body, user: req.user._id });
  await audit(req, { action: 'account.create', targetType: 'account', targetId: account._id });
  return created(res, account);
}

export async function updateAccount(req, res) {
  const account = await ConnectedAccount.findOne({ _id: req.params.id, user: req.user._id });
  if (!account) throw notFound('Account not found');
  const { accountName, partitionName, platformUrl } = req.body;
  if (accountName !== undefined) account.accountName = accountName;
  if (partitionName !== undefined) account.partitionName = partitionName;
  if (platformUrl !== undefined) account.platformUrl = platformUrl;
  await account.save();
  await audit(req, { action: 'account.update', targetType: 'account', targetId: account._id });
  return ok(res, account);
}

export async function deleteAccount(req, res) {
  const account = await ConnectedAccount.findOneAndDelete({
    _id: req.params.id,
    user: req.user._id,
  });
  if (!account) throw notFound('Account not found');
  await audit(req, { action: 'account.delete', targetType: 'account', targetId: account._id });
  return ok(res, { deleted: true });
}
