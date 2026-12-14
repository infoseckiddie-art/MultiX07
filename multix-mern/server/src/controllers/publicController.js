import { Plan } from '../models/Plan.js';
import { AdPromo } from '../models/AdPromo.js';
import { Release } from '../models/Release.js';
import { ReleaseNotification } from '../models/ReleaseNotification.js';
import { normalizePlatform, normalizeSemver, isSemver } from '../utils/releaseStorage.js';
import { streamReleaseDownload } from '../utils/releaseDownload.js';
import {
  buildReleaseUpdate,
  findLatestRelease,
  getLatestReleaseGroups,
  toPublicRelease,
} from '../utils/releasePublic.js';
import { Feedback } from '../models/Feedback.js';
import { badRequest, notFound } from '../utils/AppError.js';
import { ok, created } from '../utils/response.js';

export async function health(_req, res) {
  return ok(res, {
    status: 'ok',
    service: 'multix-api',
    time: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
  });
}

export async function listPlans(_req, res) {
  const plans = await Plan.find({ active: true }).sort({ sortOrder: 1, amount: 1 }).lean();
  return ok(res, plans);
}

export async function listAds(_req, res) {
  const ads = await AdPromo.find({ active: true }).sort({ createdAt: -1 }).lean();
  return ok(res, ads);
}

export async function listReleases(_req, res) {
  const releases = await Release.find({ status: 'published' })
    .sort({ isLatest: -1, releasedAt: -1, createdAt: -1 })
    .lean();
  return ok(res, releases.map((release) => toPublicRelease(release)));
}

export async function latestReleasesByPlatform(_req, res) {
  const releases = await getLatestReleaseGroups();
  return ok(res, releases);
}

export async function latestRelease(req, res) {
  const platform = String(req.query.platform || 'windows').trim().toLowerCase();
  const release = await findLatestRelease(platform);
  if (!release) throw notFound('No releases published yet');
  return ok(res, toPublicRelease(release));
}

export async function downloadLatestRelease(req, res) {
  const platform = String(req.query.platform || 'windows').trim().toLowerCase();
  const found = await findLatestRelease(platform);
  if (!found) throw notFound('No releases published yet');
  const release = await Release.findById(found._id);
  if (!release) throw notFound('No releases published yet');
  await Release.findByIdAndUpdate(release._id, { $inc: { downloadCount: 1 } });
  const result = await streamReleaseDownload(res, release, false);
  if (result.redirect) return res.redirect(302, result.redirect);
}

export async function downloadRelease(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release || release.status !== 'published') throw notFound('Release not found');
  await Release.findByIdAndUpdate(release._id, { $inc: { downloadCount: 1 } });
  const result = await streamReleaseDownload(res, release, false);
  if (result.redirect) return res.redirect(302, result.redirect);
}

export async function checkReleaseUpdate(req, res) {
  const platform = normalizePlatform(req.query.platform);
  const currentVersion = normalizeSemver(req.query.currentVersion);
  if (!isSemver(currentVersion)) throw badRequest('Invalid currentVersion');
  // Reuse the same "latest" resolution as the public download endpoints so a
  // freshly published release is detected even if it was not flagged isLatest.
  const latest = await findLatestRelease(platform);
  if (!latest) throw notFound('No releases published yet');
  // Never let an intermediary cache an update check across a new publish.
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.set('Pragma', 'no-cache');
  return ok(res, buildReleaseUpdate(latest, { platform, currentVersion }));
}

export async function notifyRelease(req, res) {
  const release = await Release.findById(req.params.id);
  if (!release) throw notFound('Release not found');
  if (!release.notifyEnabled) throw badRequest('Notifications are closed for this release');

  await ReleaseNotification.updateOne(
    { release: release._id, email: req.body.email },
    { $setOnInsert: { release: release._id, email: req.body.email } },
    { upsert: true }
  );
  return created(res, { subscribed: true });
}

export async function trackDownloadInterest(req, res) {
  const release = await Release.findByIdAndUpdate(
    req.params.id,
    { $inc: { downloadInterestCount: 1 } },
    { new: true }
  );
  if (!release) throw notFound('Release not found');
  return ok(res, { downloadInterestCount: release.downloadInterestCount });
}

export async function submitFeedback(req, res) {
  const feedback = await Feedback.create({
    username: req.body.username || 'Guest',
    email: req.body.email || '',
    message: req.body.message,
    user: req.user?._id || null,
  });
  return created(res, { id: feedback._id, message: 'Thank you for your feedback.' });
}
