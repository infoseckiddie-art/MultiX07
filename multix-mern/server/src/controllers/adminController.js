import { User } from '../models/User.js';
import { Plan } from '../models/Plan.js';
import { InviteCode } from '../models/InviteCode.js';
import { AdPromo } from '../models/AdPromo.js';
import { Feedback } from '../models/Feedback.js';
import { ConnectedAccount } from '../models/ConnectedAccount.js';
import { Release } from '../models/Release.js';
import { ReleaseNotification } from '../models/ReleaseNotification.js';
import * as releaseStorage from '../utils/releaseStorage.js';
import { streamReleaseDownload } from '../utils/releaseDownload.js';
import path from 'node:path';
import fs from 'node:fs';
import { AuthSession } from '../models/AuthSession.js';
import { DesktopSession } from '../models/DesktopSession.js';
import { OtpToken } from '../models/OtpToken.js';
import { AuditLog } from '../models/AuditLog.js';
import { loginUser, refreshSession, logoutSession } from '../services/authService.js';
import { revokeAllSessions } from '../services/sessionService.js';
import { adminStats } from '../services/statsService.js';
import { generateInviteCode } from '../utils/ids.js';
import { parsePagination, escapeRegex } from '../utils/pagination.js';
import { badRequest, conflict, notFound, unauthorized } from '../utils/AppError.js';
import { ok, created, paginated } from '../utils/response.js';
import {
  ACCESS_COOKIE,
  ADMIN_ACCESS_COOKIE,
  cookieNameForRole,
  refreshCookieOptions,
  clearCookieOptions,
} from '../utils/tokens.js';
import { audit } from '../utils/audit.js';
import { publicUser } from './authController.js';
import { toWebAccounts } from '../utils/accountView.js';

export async function adminLogin(req, res) {
  const { user, accessToken, refreshToken, cookieName } = await loginUser({
    email: req.body.email,
    password: req.body.password,
    req,
    requireAdmin: true,
  });
  res.cookie(cookieName, refreshToken, refreshCookieOptions());
  await audit(req, { action: 'admin.login', targetType: 'user', targetId: user._id, actorRole: 'admin' });
  return ok(res, { user: publicUser(user), accessToken });
}

export async function adminRefresh(req, res) {
  const cookies = req.cookies || {};
  const candidates = [
    { name: ADMIN_ACCESS_COOKIE, token: cookies[ADMIN_ACCESS_COOKIE] },
    { name: ACCESS_COOKIE, token: cookies[ACCESS_COOKIE] },
  ];

  let lastError;
  for (const { token } of candidates) {
    if (!token) continue;
    try {
      const result = await refreshSession({ token, req, requireAdmin: true });
      const activeCookies = new Set([cookieNameForRole(result.user.role)]);
      for (const candidate of candidates) {
        if (candidate.token) activeCookies.add(candidate.name);
      }
      for (const cookieName of activeCookies) {
        res.cookie(cookieName, result.refreshToken, refreshCookieOptions());
      }
      return ok(res, { user: publicUser(result.user), accessToken: result.accessToken });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || unauthorized('Session expired. Please sign in again.');
}

export async function adminLogout(req, res) {
  await logoutSession({ token: req.cookies?.[ADMIN_ACCESS_COOKIE], req });
  res.clearCookie(ADMIN_ACCESS_COOKIE, clearCookieOptions());
  return ok(res, { loggedOut: true });
}

export async function getStats(_req, res) {
  return ok(res, await adminStats());
}

function resolveDurationDays(code) {
  const value = Number(code.durationDays ?? code.duration ?? code.days);
  return Number.isFinite(value) && value > 0 ? value : 30;
}

function resolveRedeemedAt(code) {
  return code.usedAt || code.redeemedAt || code.updatedAt || null;
}

function attachAccessKeyAndRedeemedCodes(items, codes) {
  const sorted = [...codes].sort(
    (a, b) => new Date(resolveRedeemedAt(b) || 0) - new Date(resolveRedeemedAt(a) || 0)
  );
  const byUser = new Map();
  for (const code of sorted) {
    const key = String(code.usedBy);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push({
      code: code.code,
      plan: code.planSlug || code.plan || 'basic',
      durationDays: resolveDurationDays(code),
      redeemedAt: resolveRedeemedAt(code),
    });
  }
  return items.map((item) => {
    const redeemed = byUser.get(String(item._id)) || [];
    const accessKey = typeof item.inviteCode === 'string' && item.inviteCode ? item.inviteCode : null;
    return {
      ...item,
      accessKey,
      accessKeyHint: accessKey ? accessKey.slice(-4) : null,
      accessKeyHashOnly: false,
      latestInviteCode: redeemed.length > 0 ? redeemed[0] : null,
      inviteCodes: redeemed,
    };
  });
}

async function downgradeExpiredSubscriptions() {
  await User.updateMany(
    {
      role: 'user',
      planSlug: { $nin: ['basic', 'free'] },
      subscriptionExpiresAt: { $ne: null, $lte: new Date() },
    },
    { $set: { planSlug: 'basic', subscriptionExpiresAt: null } }
  );
}

export async function listUsers(req, res) {
  await downgradeExpiredSubscriptions();
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { role: 'user' };
  if (req.query.plan) filter.planSlug = req.query.plan;
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    const redeemedUserIds = await InviteCode.find({
      code: rx,
      usedBy: { $ne: null },
    }).distinct('usedBy');
    filter.$or = [
      { username: rx },
      { email: rx },
      { inviteCode: rx },
      { _id: { $in: redeemedUserIds } },
    ];
  }
  const [items, total] = await Promise.all([
    User.find(filter)
      .select(
        'username email role inviteCode planSlug subscriptionExpiresAt emailVerified emailVerifiedAt lastLoginAt failedLoginAttempts lockedUntil createdAt'
      )
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);

  const userIds = items.map((item) => item._id);
  const codes = userIds.length
    ? await InviteCode.find({ usedBy: { $in: userIds } })
        .sort({ usedAt: -1, updatedAt: -1 })
        .select(
          'code planSlug plan durationDays duration days usedAt redeemedAt usedBy updatedAt'
        )
        .lean()
    : [];

  return paginated(res, attachAccessKeyAndRedeemedCodes(items, codes), {
    page,
    limit,
    total,
  });
}

const DAY_MS = 86400000;

function isFreePlanSlug(slug) {
  return slug === 'basic' || slug === 'free';
}

function resolveSubscriptionExpiry(user, req, targetPlanSlug, previousPlanSlug) {
  const nowMs = Date.now();

  // Downgrading to a free plan always clears any paid expiry.
  if (isFreePlanSlug(targetPlanSlug)) return null;

  // Explicit lifetime/unlimited flag wins over every other input.
  if (req.body.lifetime === true) return null;

  const hasExplicitExpiry =
    req.body.subscriptionExpiresAt !== undefined || req.body.expiresAt !== undefined;
  if (hasExplicitExpiry) {
    const value =
      req.body.subscriptionExpiresAt !== undefined
        ? req.body.subscriptionExpiresAt
        : req.body.expiresAt;
    return value ? new Date(value) : null;
  }

  if (req.body.durationDays !== undefined) {
    const activeSamePlan =
      previousPlanSlug === targetPlanSlug &&
      user.subscriptionExpiresAt &&
      user.subscriptionExpiresAt.getTime() > nowMs;
    const baseMs = activeSamePlan ? user.subscriptionExpiresAt.getTime() : nowMs;
    return new Date(baseMs + req.body.durationDays * DAY_MS);
  }

  // Moving a user onto a paid plan without an explicit duration should grant a
  // finite default instead of silently creating a permanent subscription.
  if (targetPlanSlug !== previousPlanSlug) {
    return new Date(nowMs + 30 * DAY_MS);
  }

  return user.subscriptionExpiresAt;
}

export async function updateUser(req, res) {
  const user = await User.findById(req.params.id);
  if (!user) throw notFound('User not found');
  if (user.role === 'admin' && user._id.equals(req.user._id) && req.body.role === 'user') {
    throw badRequest('You cannot remove your own admin role');
  }

  const previousPlanSlug = user.planSlug;
  const previousSubscriptionExpiresAt = user.subscriptionExpiresAt;

  let targetPlanSlug = user.planSlug;
  if (req.body.planSlug) {
    const plan = await Plan.findOne({ slug: req.body.planSlug });
    if (!plan) throw badRequest('Plan not found');
    targetPlanSlug = plan.slug;
  }

  user.planSlug = targetPlanSlug;
  user.subscriptionExpiresAt = resolveSubscriptionExpiry(
    user,
    req,
    targetPlanSlug,
    previousPlanSlug
  );

  if (req.body.role) user.role = req.body.role;
  if (req.body.emailVerified !== undefined) {
    user.emailVerified = req.body.emailVerified;
    user.emailVerifiedAt = req.body.emailVerified ? new Date() : null;
  }
  if (req.body.locked !== undefined) {
    user.lockedUntil = req.body.locked ? new Date(Date.now() + 365 * DAY_MS) : null;
    user.failedLoginAttempts = 0;
  }
  await user.save();
  if (req.body.locked === true) {
    await revokeAllSessions(user._id);
  }
  await audit(req, {
    action: 'admin.user_update',
    targetType: 'user',
    targetId: user._id,
    metadata: {
      ...req.body,
      previousPlanSlug,
      planSlug: user.planSlug,
      previousSubscriptionExpiresAt: previousSubscriptionExpiresAt
        ? previousSubscriptionExpiresAt.toISOString()
        : null,
      subscriptionExpiresAt: user.subscriptionExpiresAt
        ? user.subscriptionExpiresAt.toISOString()
        : null,
    },
  });
  return ok(res, user);
}

export async function deleteUser(req, res) {
  if (String(req.user._id) === String(req.params.id)) {
    throw badRequest('You cannot delete your own account');
  }
  const user = await User.findById(req.params.id);
  if (!user) throw notFound('User not found');
  if (user.role === 'admin') throw badRequest('Admin accounts cannot be deleted here');

  await Promise.all([
    ConnectedAccount.deleteMany({ user: user._id }),
    AuthSession.deleteMany({ user: user._id }),
    DesktopSession.deleteMany({ user: user._id }),
    OtpToken.deleteMany({ email: user.email }),
    InviteCode.updateMany({ usedBy: user._id }, { $set: { usedBy: null } }),
    user.deleteOne(),
  ]);
  await audit(req, { action: 'admin.user_delete', targetType: 'user', targetId: user._id });
  return ok(res, { deleted: true });
}

export async function listPlans(_req, res) {
  return ok(res, await Plan.find().sort({ sortOrder: 1, amount: 1 }).lean());
}

export async function createPlan(req, res) {
  const plan = await Plan.create(req.body);
  await audit(req, { action: 'admin.plan_create', targetType: 'plan', targetId: plan._id });
  return created(res, plan);
}

export async function updatePlan(req, res) {
  const plan = await Plan.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });
  if (!plan) throw notFound('Plan not found');
  await audit(req, { action: 'admin.plan_update', targetType: 'plan', targetId: plan._id });
  return ok(res, plan);
}

export async function deletePlan(req, res) {
  const plan = await Plan.findById(req.params.id);
  if (!plan) throw notFound('Plan not found');
  const inUse = await User.countDocuments({ planSlug: plan.slug });
  if (inUse > 0) throw conflict('Move users off this plan before deleting it');
  await plan.deleteOne();
  await audit(req, { action: 'admin.plan_delete', targetType: 'plan', targetId: plan._id });
  return ok(res, { deleted: true });
}

export async function listInviteCodes(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.search) filter.code = new RegExp(escapeRegex(req.query.search), 'i');
  if (req.query.plan) filter.planSlug = req.query.plan;
  if (req.query.used === 'true') filter.isUsed = true;
  if (req.query.used === 'false') filter.isUsed = false;

  const [items, total] = await Promise.all([
    InviteCode.find(filter)
      .populate('usedBy', 'username email')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    InviteCode.countDocuments(filter),
  ]);
  return paginated(res, items, { page, limit, total });
}

export async function createInviteCode(req, res) {
  const planSlug = req.body.planSlug || 'pro';
  if (planSlug !== 'pro') {
    throw badRequest('Redeem codes can only grant the Pro plan. Basic is free by default.');
  }
  const plan = await Plan.findOne({ slug: 'pro' });
  if (!plan) throw badRequest('Plan not found');

  let code = req.body.code;
  if (!code) {
    for (let i = 0; i < 6; i += 1) {
      const candidate = generateInviteCode(12);
      if (!(await InviteCode.exists({ code: candidate }))) {
        code = candidate;
        break;
      }
    }
  }
  if (!code) throw conflict('Could not generate a unique code');

  const invite = await InviteCode.create({
    code,
    planSlug: plan.slug,
    maxDevices: req.body.maxDevices ?? 1,
    durationDays: req.body.durationDays ?? 30,
    expiresAt: req.body.expiresAt ? new Date(req.body.expiresAt) : null,
    createdBy: req.user._id,
  });
  await audit(req, {
    action: 'admin.invite_create',
    targetType: 'invite_code',
    targetId: invite._id,
  });
  return created(res, invite);
}

export async function updateInviteCode(req, res) {
  const invite = await InviteCode.findById(req.params.id);
  if (!invite) throw notFound('Invite code not found');
  if (
    req.body.planSlug !== undefined &&
    req.body.planSlug !== invite.planSlug &&
    req.body.planSlug !== 'pro'
  ) {
    throw badRequest('Redeem codes can only grant the Pro plan. Basic is free by default.');
  }
  for (const key of ['planSlug', 'maxDevices', 'durationDays', 'isUsed']) {
    if (req.body[key] !== undefined) invite[key] = req.body[key];
  }
  if (req.body.expiresAt !== undefined) {
    invite.expiresAt = req.body.expiresAt ? new Date(req.body.expiresAt) : null;
  }
  await invite.save();
  await audit(req, {
    action: 'admin.invite_update',
    targetType: 'invite_code',
    targetId: invite._id,
  });
  return ok(res, invite);
}

export async function deleteInviteCode(req, res) {
  const invite = await InviteCode.findByIdAndDelete(req.params.id);
  if (!invite) throw notFound('Invite code not found');
  await audit(req, {
    action: 'admin.invite_delete',
    targetType: 'invite_code',
    targetId: invite._id,
  });
  return ok(res, { deleted: true });
}

export async function listAds(_req, res) {
  return ok(res, await AdPromo.find().sort({ createdAt: -1 }).lean());
}

export async function createAd(req, res) {
  const ad = await AdPromo.create(req.body);
  await audit(req, { action: 'admin.ad_create', targetType: 'ad', targetId: ad._id });
  return created(res, ad);
}

export async function updateAd(req, res) {
  const ad = await AdPromo.findByIdAndUpdate(req.params.id, req.body, {
    new: true,
    runValidators: true,
  });
  if (!ad) throw notFound('Ad not found');
  await audit(req, { action: 'admin.ad_update', targetType: 'ad', targetId: ad._id });
  return ok(res, ad);
}

export async function deleteAd(req, res) {
  const ad = await AdPromo.findByIdAndDelete(req.params.id);
  if (!ad) throw notFound('Ad not found');
  await audit(req, { action: 'admin.ad_delete', targetType: 'ad', targetId: ad._id });
  return ok(res, { deleted: true });
}

function feedbackStatusOf(item) {
  if (item.status === 'new' || item.status === 'read') return item.status;
  return item.isRead === true ? 'read' : 'new';
}

function feedbackStatusFilter(status) {
  if (status === 'read') {
    return {
      $or: [{ status: 'read' }, { status: { $nin: ['new', 'read'] }, isRead: true }],
    };
  }
  return {
    $or: [{ status: 'new' }, { status: { $nin: ['new', 'read'] }, isRead: { $ne: true } }],
  };
}

export async function listFeedback(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  const and = [];
  const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
  if (status && status !== 'all') and.push(feedbackStatusFilter(status));
  if (req.query.search) {
    const rx = new RegExp(escapeRegex(req.query.search), 'i');
    and.push({ $or: [{ username: rx }, { email: rx }, { message: rx }] });
  }
  if (and.length) filter.$and = and;
  const [items, total] = await Promise.all([
    Feedback.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Feedback.countDocuments(filter),
  ]);
  return paginated(
    res,
    items.map((item) => ({ ...item, status: feedbackStatusOf(item) })),
    { page, limit, total }
  );
}

export async function updateFeedback(req, res) {
  const feedback = await Feedback.findByIdAndUpdate(
    req.params.id,
    { status: req.body.status },
    { new: true, runValidators: true }
  );
  if (!feedback) throw notFound('Feedback not found');
  return ok(res, feedback);
}

export async function deleteFeedback(req, res) {
  const feedback = await Feedback.findByIdAndDelete(req.params.id);
  if (!feedback) throw notFound('Feedback not found');
  await audit(req, { action: 'admin.feedback_delete', targetType: 'feedback', targetId: feedback._id });
  return ok(res, { deleted: true });
}

export async function listAccounts(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const [items, total] = await Promise.all([
    ConnectedAccount.find()
      .populate('user', 'username email planSlug')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    ConnectedAccount.countDocuments(),
  ]);
  return paginated(res, toWebAccounts(items), { page, limit, total });
}

export async function listReleases(_req, res) {
  const releases = await Release.find().sort({ isLatest: -1, createdAt: -1 }).lean();
  const enriched = releases.map((release) => {
    let fileExists = null;
    if (release.storageType === 'local') {
      fileExists = releaseStorage.fileExists(release.storageKey);
    }
    return {
      ...release,
      os: releaseStorage.normalizeReleaseOs(release.platform, release.os),
      fileExists,
    };
  });
  return ok(res, enriched);
}

async function syncLatest(id, platform) {
  await Release.updateMany(
    { _id: { $ne: id }, platform },
    { $set: { isLatest: false, isActive: false } }
  );
}

export async function createRelease(req, res) {
  req.setTimeout(10 * 60 * 1000);
  const isMultipart = Boolean(req.file);
  let payload = { ...req.body };
  payload.version = releaseStorage.normalizeSemver(payload.version);
  if (payload.minSupportedVersion) {
    payload.minSupportedVersion = releaseStorage.normalizeSemver(payload.minSupportedVersion);
  }
  let storageType = payload.storageType;
  let storageKey = '';
  let fileSize = payload.fileSize || 0;
  let sha256 = payload.sha256 || '';
  const platform = releaseStorage.normalizePlatform(payload.platform);

  if (isMultipart) {
    const file = req.file;
    const installerType =
      releaseStorage.installerTypeForFileName(file.originalname) ||
      releaseStorage.normalizeInstallerType(payload.installerType);
    if (!releaseStorage.isInstallerAllowed(platform, installerType)) {
      await releaseStorage.deleteLocalReleaseFile(path.basename(file.path));
      throw badRequest(`Installer type .${installerType} is not supported for ${platform}`);
    }
    const validMagic = await releaseStorage.verifyInstallerMagicBytes(file.path, installerType);
    if (!validMagic) {
      await releaseStorage.deleteLocalReleaseFile(path.basename(file.path));
      throw badRequest('Installer magic byte verification failed');
    }
    const duplicate = await Release.findOne({ version: payload.version, platform });
    if (duplicate) {
      await releaseStorage.deleteLocalReleaseFile(path.basename(file.path));
      throw conflict('Version already exists for this platform');
    }
    fileSize = file.size;
    sha256 = await releaseStorage.computeFileSha256(file.path);
    const safeKey = releaseStorage.generateSafeStorageKey(
      payload.version,
      releaseStorage.installerFileExtension(installerType),
      platform
    );
    const newPath = releaseStorage.resolveSafeReleasePath(safeKey);
    await fs.promises.rename(file.path, newPath);
    storageKey = safeKey;
    storageType = 'local';
    payload.installerType = installerType;
    payload.downloadFileName =
      payload.downloadFileName ||
      `MultiX-Setup-${payload.version}${releaseStorage.installerFileExtension(installerType)}`;
  } else {
    if (!storageType) storageType = payload.externalUrl ? 'external' : 'local';
    if (storageType === 'external') {
      if (!payload.externalUrl) throw badRequest('External URL is required');
    } else {
      throw badRequest('Local storage requires a file upload');
    }
    const duplicate = await Release.findOne({ version: payload.version, platform });
    if (duplicate) throw conflict('Version already exists for this platform');
    if (!payload.installerType) throw badRequest('Installer type is required');
    const installerType = releaseStorage.normalizeInstallerType(payload.installerType);
    if (!releaseStorage.isInstallerAllowed(platform, installerType)) {
      throw badRequest(`Installer type .${installerType} is not supported for ${platform}`);
    }
    payload.installerType = installerType;
  }

  const status = payload.publishNow
    ? 'published'
    : payload.status || (isMultipart ? 'published' : 'draft');
  const releaseNotes = releaseStorage.normalizeReleaseNotes(payload.releaseNotes);
  const fileName =
    payload.fileName ||
    payload.downloadFileName ||
    `MultiX-Setup-${payload.version}${releaseStorage.installerFileExtension(payload.installerType)}`;
  const shouldBeLatest =
    Boolean(payload.setAsLatest || payload.isLatest) || status === 'published';
  const release = await Release.create({
    version: payload.version,
    platform,
    architecture: payload.architecture || 'x64',
    os: releaseStorage.normalizeReleaseOs(platform, payload.os),
    installerType: payload.installerType,
    storageType,
    storageKey,
    externalUrl: payload.externalUrl || '',
    fileName,
    downloadFileName: fileName,
    fileSize,
    sha256,
    changelog: payload.changelog || releaseNotes.join('\n'),
    title: payload.title || '',
    summary: payload.summary || '',
    notesMarkdown: payload.notesMarkdown || '',
    releaseNotes,
    releasedAt: payload.releasedAt ? new Date(payload.releasedAt) : new Date(),
    status,
    isLatest: false,
    isActive: false,
    isMandatory: Boolean(payload.isMandatory),
    minSupportedVersion: payload.minSupportedVersion || '',
    createdBy: req.user?._id || null,
    updatedBy: req.user?._id || null,
  });

  release.downloadUrl = `/api/releases/download/${release._id}`;
  if (shouldBeLatest && status === 'published') {
    await syncLatest(release._id, release.platform);
    release.isLatest = true;
    release.isActive = true;
    release.publishedAt = new Date();
  }
  await release.save();

  await audit(req, { action: 'admin.release_create', targetType: 'release', targetId: release._id });
  return created(res, release);
}

export async function updateRelease(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release) throw notFound('Release not found');

  if (req.body.version !== undefined) {
    req.body.version = releaseStorage.normalizeSemver(req.body.version);
  }
  if (req.body.minSupportedVersion) {
    req.body.minSupportedVersion = releaseStorage.normalizeSemver(req.body.minSupportedVersion);
  }

  const previousPlatform = release.platform;
  const previousStatus = release.status;
  const uploading = Boolean(req.file);
  let oldLocalKey = null;

  if (uploading) {
    req.setTimeout(10 * 60 * 1000);
    const platform = releaseStorage.normalizePlatform(req.body.platform || release.platform);
    const installerType =
      releaseStorage.installerTypeForFileName(req.file.originalname) ||
      releaseStorage.normalizeInstallerType(req.body.installerType || release.installerType);
    if (!releaseStorage.isInstallerAllowed(platform, installerType)) {
      await releaseStorage.deleteLocalReleaseFile(path.basename(req.file.path));
      throw badRequest(`Installer type .${installerType} is not supported for ${platform}`);
    }
    const validMagic = await releaseStorage.verifyInstallerMagicBytes(req.file.path, installerType);
    if (!validMagic) {
      await releaseStorage.deleteLocalReleaseFile(path.basename(req.file.path));
      throw badRequest('Installer magic byte verification failed');
    }
    const fileSize = req.file.size;
    const sha256 = await releaseStorage.computeFileSha256(req.file.path);
    const safeKey = releaseStorage.generateSafeStorageKey(
      release.version,
      releaseStorage.installerFileExtension(installerType),
      platform
    );
    const newPath = releaseStorage.resolveSafeReleasePath(safeKey);
    await fs.promises.rename(req.file.path, newPath);
    if (release.storageType === 'local' && release.storageKey) oldLocalKey = release.storageKey;
    release.storageType = 'local';
    release.storageKey = safeKey;
    release.installerType = installerType;
    release.fileSize = fileSize;
    release.sha256 = sha256;
  } else if (release.storageType === 'local') {
    const targetUrl = req.body.externalUrl !== undefined ? req.body.externalUrl : release.externalUrl;
    if (req.body.storageType === 'external' && targetUrl) {
      oldLocalKey = release.storageKey;
      release.storageType = 'external';
      release.externalUrl = targetUrl;
      release.storageKey = '';
    }
  }

  if (!uploading) {
    const targetPlatform = releaseStorage.normalizePlatform(req.body.platform ?? release.platform);
    const targetInstaller = releaseStorage.normalizeInstallerType(
      req.body.installerType ?? release.installerType
    );
    if (!releaseStorage.isInstallerAllowed(targetPlatform, targetInstaller)) {
      throw badRequest(`Installer type .${targetInstaller} is not supported for ${targetPlatform}`);
    }
    if (req.body.installerType !== undefined) req.body.installerType = targetInstaller;
    if (req.body.platform !== undefined) req.body.platform = targetPlatform;
  }

  const fields = ['version', 'platform', 'architecture', 'os', 'installerType', 'storageType', 'externalUrl', 'fileName', 'downloadFileName', 'fileSize', 'sha256', 'changelog', 'title', 'summary', 'notesMarkdown', 'status', 'isMandatory', 'minSupportedVersion'];
  const skip = new Set();
  if (uploading) {
    ['installerType', 'storageType', 'fileSize', 'sha256'].forEach((key) => skip.add(key));
  } else if (release.storageType === 'local') {
    ['storageType', 'fileSize', 'sha256'].forEach((key) => skip.add(key));
  }
  for (const key of fields) {
    if (skip.has(key)) continue;
    if (req.body[key] !== undefined) release[key] = req.body[key];
  }
  if (req.body.os !== undefined) {
    release.os = releaseStorage.normalizeReleaseOs(release.platform, req.body.os);
  } else if (release.platform !== previousPlatform) {
    release.os = releaseStorage.defaultOsForPlatform(release.platform);
  } else {
    release.os = releaseStorage.normalizeReleaseOs(release.platform, release.os);
  }
  if (req.body.releaseNotes !== undefined) {
    const notes = releaseStorage.normalizeReleaseNotes(req.body.releaseNotes);
    release.releaseNotes = notes;
    if (!req.body.changelog) release.changelog = notes.join('\n');
  }
  if (req.body.downloadFileName && !req.body.fileName) {
    release.fileName = req.body.downloadFileName;
  } else if (req.body.fileName && !req.body.downloadFileName) {
    release.downloadFileName = req.body.fileName;
  }
  if (req.body.releasedAt) release.releasedAt = new Date(req.body.releasedAt);

  const wantLatest = req.body.isLatest === true || req.body.setAsLatest === true;
  let shouldPromote = wantLatest;
  if (!shouldPromote && release.status === 'published' && previousStatus !== 'published') {
    // Publishing a draft should surface it to desktop update checks, but never
    // silently roll back to an older version than the current latest release.
    const currentLatest = await Release.findOne({
      _id: { $ne: release._id },
      platform: release.platform,
      status: 'published',
      isLatest: true,
      isActive: { $ne: false },
    })
      .select('version')
      .lean();
    if (
      !currentLatest ||
      releaseStorage.compareSemver(release.version, currentLatest.version) >= 0
    ) {
      shouldPromote = true;
    }
  }
  if (shouldPromote) {
    if (release.status !== 'published') release.status = 'published';
    await syncLatest(release._id, release.platform);
    release.isLatest = true;
    release.publishedAt = new Date();
  }

  if (release.status === 'published') {
    if (!release.isLatest) {
      const otherLatest = await Release.exists({
        _id: { $ne: release._id },
        platform: release.platform,
        status: 'published',
        isLatest: true,
        isActive: { $ne: false },
      });
      if (!otherLatest) {
        release.isLatest = true;
        release.publishedAt = release.publishedAt || new Date();
      }
    }
    if (release.isLatest) release.isActive = true;
  } else {
    release.isLatest = false;
    release.isActive = false;
  }
  release.downloadUrl = `/api/releases/download/${release._id}`;
  release.updatedBy = req.user?._id || release.updatedBy;
  await release.save();

  if (oldLocalKey && oldLocalKey !== release.storageKey) {
    await releaseStorage.deleteLocalReleaseFile(oldLocalKey);
  }

  await audit(req, { action: 'admin.release_update', targetType: 'release', targetId: release._id });
  return ok(res, release);
}

export async function setLatestRelease(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release) throw notFound('Release not found');
  if (release.storageType === 'local') {
    if (!releaseStorage.fileExists(release.storageKey)) throw badRequest('Installer file missing on disk');
  }
  if (release.status !== 'published') release.status = 'published';
  await syncLatest(release._id, release.platform);
  release.isLatest = true;
  release.isActive = true;
  release.publishedAt = new Date();
  release.downloadUrl = `/api/releases/download/${release._id}`;
  await release.save();
  await audit(req, { action: 'admin.release_set_latest', targetType: 'release', targetId: release._id });
  return ok(res, release);
}

export async function deleteRelease(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release) throw notFound('Release not found');
  if (release.isLatest && req.query.force !== 'true') {
    throw badRequest('Cannot delete the active latest release unless force=true');
  }
  if (release.storageType === 'local' && release.storageKey) {
    await releaseStorage.deleteLocalReleaseFile(release.storageKey);
  }
  await ReleaseNotification.deleteMany({ release: release._id });
  await release.deleteOne();
  await audit(req, { action: 'admin.release_delete', targetType: 'release', targetId: release._id });
  return ok(res, { deleted: true });
}

export async function downloadReleaseAdmin(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release) throw notFound('Release not found');
  const result = await streamReleaseDownload(res, release, true);
  if (result.redirect) return res.redirect(302, result.redirect);
}

export async function releaseNotifications(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = { release: req.params.id };
  const [items, total] = await Promise.all([
    ReleaseNotification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    ReleaseNotification.countDocuments(filter),
  ]);
  return paginated(res, items, { page, limit, total });
}

export async function downloadStats(_req, res) {
  const releases = await Release.find()
    .select('version title releasedAt downloadCount downloadInterestCount notifyEnabled storageType storageKey externalUrl status')
    .sort({ releasedAt: -1 })
    .lean();
  const counts = await ReleaseNotification.aggregate([
    { $group: { _id: '$release', count: { $sum: 1 } } },
  ]);
  const map = new Map(counts.map((row) => [String(row._id), row.count]));
  return ok(
    res,
    releases.map(({ storageKey, ...release }) => ({
      ...release,
      notificationCount: map.get(String(release._id)) || 0,
      downloadAvailable: Boolean(
        (release.storageType === 'local' && storageKey) ||
          (release.storageType === 'external' && release.externalUrl)
      ),
    }))
  );
}

export async function listAuditLogs(req, res) {
  const { page, limit, skip } = parsePagination(req.query);
  const filter = {};
  if (req.query.action) filter.action = new RegExp(escapeRegex(req.query.action), 'i');
  const [items, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actor', 'username email role')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
  ]);
  return paginated(res, items, { page, limit, total });
}
