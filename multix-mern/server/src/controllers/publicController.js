import { Plan } from '../models/Plan.js';
import { AdPromo } from '../models/AdPromo.js';
import { Release } from '../models/Release.js';
import { ReleaseNotification } from '../models/ReleaseNotification.js';
import * as releaseStorage from '../utils/releaseStorage.js';
import { streamReleaseDownload } from '../utils/releaseDownload.js';
import { getLatestReleaseGroups } from '../utils/releasePublic.js';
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
  const releases = await Release.find({ status: 'published' }).sort({ isLatest: -1, createdAt: -1 }).lean();
  return ok(
    res,
    releases.map(({ storageKey, ...release }) => {
      const downloadAvailable = Boolean(
        (release.storageType === 'local' && storageKey) ||
          (release.storageType === 'external' && release.externalUrl)
      );
      return {
        ...release,
        downloadAvailable,
        ...(downloadAvailable ? { downloadUrl: `/api/v1/releases/${release._id}/download` } : {}),
      };
    })
  );
}

export async function latestReleasesByPlatform(_req, res) {
  const releases = await getLatestReleaseGroups();
  return ok(res, releases);
}

export async function latestRelease(req, res) {
  const platform = req.query.platform || 'windows';
  const release = await Release.findOne({ platform, status: 'published', isLatest: true }).sort({ createdAt: -1 }).lean();
  if (!release) throw notFound('No releases published yet');
  const { storageKey, ...rest } = release;
  const downloadAvailable = Boolean(
    (rest.storageType === 'local' && storageKey) ||
      (rest.storageType === 'external' && rest.externalUrl)
  );
  return ok(res, {
    ...rest,
    downloadAvailable,
    ...(downloadAvailable
      ? { downloadUrl: `/api/v1/releases/latest/download?platform=${encodeURIComponent(platform)}` }
      : {}),
  });
}

export async function downloadLatestRelease(req, res) {
  const platform = req.query.platform || 'windows';
  const release = await Release.findOne({ platform, status: 'published', isLatest: true });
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
  const platform = req.query.platform || 'windows';
  const currentVersion = String(req.query.currentVersion || '').trim();
  if (!releaseStorage.isSemver(currentVersion)) throw badRequest('Invalid currentVersion');
  const latest = await Release.findOne({ platform, status: 'published', isLatest: true }).lean();
  if (!latest) throw notFound('No releases published yet');
  const updateAvailable = releaseStorage.compareSemver(currentVersion, latest.version) < 0;
  const mandatory =
    Boolean(latest.isMandatory) ||
    (latest.minSupportedVersion ? releaseStorage.compareSemver(currentVersion, latest.minSupportedVersion) < 0 : false);
  return ok(res, {
    updateAvailable,
    currentVersion,
    latestVersion: latest.version,
    installerType: latest.installerType,
    isMandatory: mandatory,
    minSupportedVersion: latest.minSupportedVersion || null,
    downloadUrl: updateAvailable ? `/api/v1/releases/latest/download?platform=${encodeURIComponent(platform)}` : null,
    downloadFileName: latest.downloadFileName,
    fileSize: latest.fileSize,
    sha256: latest.sha256,
    changelog: latest.changelog,
    publishedAt: latest.publishedAt,
  });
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
