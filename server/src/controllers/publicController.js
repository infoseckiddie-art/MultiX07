import { Plan } from '../models/Plan.js';
import { AdPromo } from '../models/AdPromo.js';
import { Release } from '../models/Release.js';
import { ReleaseNotification } from '../models/ReleaseNotification.js';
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
  const releases = await Release.find().sort({ releasedAt: -1 }).lean();
  return ok(res, releases);
}

export async function latestRelease(_req, res) {
  const release =
    (await Release.findOne({ isLatest: true }).sort({ releasedAt: -1 })) ||
    (await Release.findOne().sort({ releasedAt: -1 }));
  if (!release) throw notFound('No releases published yet');
  return ok(res, release);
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
