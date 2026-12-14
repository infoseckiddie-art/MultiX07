import env from '../config/env.js';
import { User } from '../models/User.js';
import { Plan } from '../models/Plan.js';
import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { DesktopSession } from '../models/DesktopSession.js';
import { ensurePlan } from '../services/authService.js';
import { unauthorized, forbidden, notFound, badRequest } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';
import { sha256, randomToken } from '../utils/ids.js';
import { desktopTtlMs, signDesktopToken } from '../utils/tokens.js';
import { audit } from '../utils/audit.js';
import { effectivePlatform, inferPlatform } from '../utils/platform.js';
import { generatePartitionName } from '../utils/partition.js';
import { normalizePlatform, normalizeSemver, isSemver } from '../utils/releaseStorage.js';
import { buildReleaseUpdate, findLatestRelease } from '../utils/releasePublic.js';

function fallbackTitle(slug) {
  if (!slug) return 'Basic';
  return slug.charAt(0).toUpperCase() + slug.slice(1);
}

function platformCounts(accounts) {
  const counts = {};
  for (const account of accounts) {
    const platform = effectivePlatform(account);
    counts[platform] = (counts[platform] || 0) + 1;
  }
  return counts;
}

function userPayload(user, plan) {
  return {
    id: user._id.toString(),
    username: user.username,
    email: user.email,
    inviteCode: user.inviteCode,
    planSlug: user.planSlug,
    planTitle: plan?.title || fallbackTitle(user.planSlug),
    subscriptionPlan: user.planSlug === 'pro' ? 'Pro' : 'Free',
    subscriptionExpiresAt: user.subscriptionExpiresAt || null,
    maxAccounts: plan?.maxAccounts ?? 3,
    createdAt: user.createdAt,
  };
}

async function planFor(user) {
  await ensurePlan(user);
  return Plan.findOne({ slug: user.planSlug });
}

export async function activate(req, res) {
  const { inviteCode, deviceId, deviceName, platform, appVersion } = req.body;

  const user = await User.findOne({ inviteCode });
  if (!user) throw unauthorized('Invalid invitation code');
  if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
    throw forbidden('This account is temporarily locked. Please try again later.');
  }

  const plan = await planFor(user);
  const deviceIdHash = sha256(deviceId);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + desktopTtlMs());

  let session = await DesktopSession.findOne({
    user: user._id,
    deviceIdHash,
    revokedAt: null,
    expiresAt: { $gt: now },
  });

  if (session) {
    session.jti = randomToken(24);
    session.deviceName = deviceName || session.deviceName;
    session.platform = platform || session.platform;
    session.appVersion = appVersion || session.appVersion;
    session.lastActiveAt = now;
    session.expiresAt = expiresAt;
  } else {
    const activeDevices = await DesktopSession.countDocuments({
      user: user._id,
      revokedAt: null,
      expiresAt: { $gt: now },
    });
    if (activeDevices >= env.DESKTOP_MAX_DEVICES) {
      throw forbidden('Maximum active devices reached for this invitation code');
    }
    session = new DesktopSession({
      user: user._id,
      jti: randomToken(24),
      deviceIdHash,
      deviceName,
      platform,
      appVersion,
      lastActiveAt: now,
      expiresAt,
    });
  }

  await session.save();
  const accessToken = signDesktopToken(user, session);

  req.user = user;
  await audit(req, {
    action: 'desktop.activate',
    targetType: 'user',
    targetId: user._id,
    metadata: { deviceIdHash, platform, appVersion, deviceName },
    actorRole: 'user',
  });

  return ok(res, { accessToken, user: userPayload(user, plan) });
}

export async function me(req, res) {
  const plan = await Plan.findOne({ slug: req.user.planSlug });
  return ok(res, { user: userPayload(req.user, plan) });
}

// Public desktop update check. Accepts win32/darwin/linux (and the canonical
// names) so the client can pass process.platform straight through.
export async function checkUpdate(req, res) {
  const platform = normalizePlatform(req.query.platform);
  const currentVersion = normalizeSemver(req.query.currentVersion);
  if (!isSemver(currentVersion)) throw badRequest('Invalid currentVersion');

  const latest = await findLatestRelease(platform);
  if (!latest) throw notFound('No releases published yet');

  // Newly published releases must be visible on the very next check.
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  return ok(res, buildReleaseUpdate(latest, { platform, currentVersion }));
}

export async function logout(req, res) {
  req.desktopSession.revokedAt = new Date();
  await req.desktopSession.save();
  await audit(req, {
    action: 'desktop.logout',
    targetType: 'desktop_session',
    targetId: req.desktopSession._id,
  });
  return ok(res, { loggedOut: true });
}

export async function listAccounts(req, res) {
  const [accounts, plan] = await Promise.all([
    ConnectedAccount.find({ user: req.user._id }).sort({ createdAt: -1 }).lean(),
    Plan.findOne({ slug: req.user.planSlug }),
  ]);

  return ok(res, accounts, {
    used: accounts.length,
    max: plan?.maxAccounts ?? 3,
    planSlug: req.user.planSlug,
    perPlatform: true,
    platforms: platformCounts(accounts),
  });
}

export async function createAccount(req, res) {
  const [plan, existing] = await Promise.all([
    Plan.findOne({ slug: req.user.planSlug }),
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
      `Your ${plan?.title || fallbackTitle(req.user.planSlug)} plan allows up to ${max} accounts per platform.`
    );
  }

  const account = await ConnectedAccount.create({
    accountName: req.body.accountName,
    platformUrl: req.body.platformUrl || '',
    platform,
    partitionName: generatePartitionName(req.user._id, platform),
    user: req.user._id,
  });
  await audit(req, {
    action: 'account.create',
    targetType: 'account',
    targetId: account._id,
  });
  return created(res, account);
}

async function deleteOwnedAccount(req, res, selector) {
  const filter = { user: req.user._id };
  if (selector.id) {
    if (/^[a-f\d]{24}$/i.test(selector.id)) filter._id = selector.id;
    else filter.partitionName = selector.id;
  } else if (selector.partitionName) {
    filter.partitionName = selector.partitionName;
  }

  const account = await ConnectedAccount.findOneAndDelete(filter);
  if (!account) throw notFound('Account not found');

  await audit(req, {
    action: 'account.delete',
    targetType: 'account',
    targetId: account._id,
  });
  return ok(res, { deleted: true, id: account._id.toString() });
}

export async function deleteAccounts(req, res) {
  return deleteOwnedAccount(req, res, req.body);
}

export async function deleteAccountById(req, res) {
  return deleteOwnedAccount(req, res, { id: req.params.id });
}

export { userPayload };
