import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { Plan } from '../models/Plan.js';
import { ensurePlan } from '../services/authService.js';
import { forbidden, notFound } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';
import { audit } from '../utils/audit.js';
import { effectivePlatform, inferPlatform } from '../utils/platform.js';
import { generatePartitionName } from '../utils/partition.js';
import { toWebAccount, toWebAccounts } from '../utils/accountView.js';

async function planFor(user) {
  await ensurePlan(user);
  return Plan.findOne({ slug: user.planSlug });
}

function platformCounts(accounts) {
  const counts = {};
  for (const account of accounts) {
    const platform = effectivePlatform(account);
    counts[platform] = (counts[platform] || 0) + 1;
  }
  return counts;
}

export async function listAccounts(req, res) {
  const [accounts, plan] = await Promise.all([
    ConnectedAccount.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
    planFor(req.user),
  ]);
  return ok(res, toWebAccounts(accounts), {
    used: accounts.length,
    max: plan?.maxAccounts ?? 3,
    planSlug: req.user.planSlug,
    perPlatform: true,
    platforms: platformCounts(accounts),
  });
}

export async function createAccount(req, res) {
  const [plan, existing] = await Promise.all([
    planFor(req.user),
    ConnectedAccount.find({ user: req.user._id })
      .select('platform platformUrl partitionName')
      .lean(),
  ]);
  const platform = inferPlatform({
    platform: req.body.platform,
    platformUrl: req.body.platformUrl,
  });
  const count = existing.filter((account) => effectivePlatform(account) === platform).length;
  const max = plan?.maxAccounts ?? 3;
  if (max !== 0 && count >= max) {
    throw forbidden(
      `Your ${plan?.title || 'current'} plan allows up to ${max} accounts per platform.`
    );
  }

  const account = await ConnectedAccount.create({
    accountName: req.body.accountName,
    platformUrl: req.body.platformUrl || '',
    platform,
    partitionName: generatePartitionName(req.user._id, platform),
    user: req.user._id,
  });
  await audit(req, { action: 'account.create', targetType: 'account', targetId: account._id });
  return created(res, toWebAccount(account));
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
