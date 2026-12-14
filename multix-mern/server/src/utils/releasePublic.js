import { Release } from '../models/Release.js';
import {
  RELEASE_PLATFORMS,
  compareSemver,
  formatFileSize,
  normalizePlatform,
  normalizeReleaseNotes,
  normalizeReleaseOs,
  normalizeSemver,
} from './releaseStorage.js';

export function toPublicRelease(release) {
  if (!release) return null;
  const { storageKey, externalUrl, ...rest } = release;
  const downloadAvailable = Boolean(
    (rest.storageType === 'local' && storageKey) ||
      (rest.storageType === 'external' && externalUrl)
  );
  const fileName = rest.fileName || rest.downloadFileName || '';
  const storedNotes = normalizeReleaseNotes(rest.releaseNotes);
  const releaseNotes = storedNotes.length
    ? storedNotes
    : normalizeReleaseNotes(rest.changelog || rest.notesMarkdown);
  return {
    _id: rest._id,
    version: rest.version,
    platform: rest.platform,
    architecture: rest.architecture || 'x64',
    os: normalizeReleaseOs(rest.platform, rest.os),
    installerType: rest.installerType,
    fileName,
    fileSize: rest.fileSize || 0,
    fileSizeLabel: formatFileSize(rest.fileSize),
    sha256: rest.sha256 || '',
    releaseNotes,
    downloadAvailable,
    downloadUrl: downloadAvailable ? `/api/releases/download/${rest._id}` : '',
    title: rest.title || '',
    summary: rest.summary || '',
    changelog: rest.changelog || '',
    notesMarkdown: rest.notesMarkdown || '',
    releasedAt: rest.releasedAt,
    publishedAt: rest.publishedAt || null,
    status: rest.status || 'published',
    isLatest: Boolean(rest.isLatest),
    isActive: rest.isActive !== false,
  };
}

export const LATEST_RELEASE_FILTER = (platform) => ({
  platform,
  status: 'published',
  isLatest: true,
  isActive: { $ne: false },
});

function newestRelease(releases) {
  return (releases || []).reduce((best, candidate) => {
    if (!best) return candidate;
    const cmp = compareSemver(candidate.version, best.version);
    if (cmp > 0) return candidate;
    if (cmp < 0) return best;
    const candidateAt = new Date(
      candidate.publishedAt || candidate.releasedAt || candidate.createdAt || 0
    ).getTime();
    const bestAt = new Date(best.publishedAt || best.releasedAt || best.createdAt || 0).getTime();
    return candidateAt > bestAt ? candidate : best;
  }, null);
}

export async function findLatestRelease(platform = 'windows') {
  const normalized = normalizePlatform(platform);
  let release = await Release.findOne(LATEST_RELEASE_FILTER(normalized)).sort({ createdAt: -1 }).lean();
  if (!release) {
    release = newestRelease(
      await Release.find({
        platform: normalized,
        status: 'published',
        isActive: { $ne: false },
      }).lean()
    );
  }
  if (!release) {
    release = newestRelease(
      await Release.find({ platform: normalized, status: 'published' }).lean()
    );
  }
  return release;
}

// Builds the desktop update-check payload from the resolved latest release.
// `hasUpdate` is the canonical field; `updateAvailable` is kept for older
// clients that already consume it.
export function buildReleaseUpdate(latest, { platform, currentVersion }) {
  const latestVersion = normalizeSemver(latest.version);
  const updateAvailable = compareSemver(currentVersion, latestVersion) < 0;
  const mandatory =
    Boolean(latest.isMandatory) ||
    (latest.minSupportedVersion
      ? compareSemver(currentVersion, latest.minSupportedVersion) < 0
      : false);
  const storedNotes = normalizeReleaseNotes(latest.releaseNotes);
  const releaseNotes = (
    storedNotes.length
      ? storedNotes
      : normalizeReleaseNotes(latest.changelog || latest.notesMarkdown)
  ).join('\n');

  return {
    hasUpdate: updateAvailable,
    updateAvailable,
    currentVersion,
    latestVersion,
    releaseId: latest._id ? String(latest._id) : null,
    releaseNotes,
    title: latest.title || '',
    installerType: latest.installerType,
    isMandatory: mandatory,
    minSupportedVersion: latest.minSupportedVersion || null,
    downloadUrl: updateAvailable
      ? `/api/v1/releases/latest/download?platform=${encodeURIComponent(platform)}`
      : null,
    downloadFileName: latest.downloadFileName || latest.fileName || '',
    fileSize: latest.fileSize || 0,
    sha256: latest.sha256 || '',
    changelog: latest.changelog || '',
    publishedAt: latest.publishedAt || latest.releasedAt || null,
  };
}

export async function getLatestReleaseGroups() {
  const releases = await Release.find({
    platform: { $in: RELEASE_PLATFORMS },
    status: 'published',
    isLatest: true,
    isActive: { $ne: false },
  }).lean();
  const byPlatform = new Map(releases.map((release) => [release.platform, release]));
  return Object.fromEntries(
    RELEASE_PLATFORMS.map((platform) => [platform, toPublicRelease(byPlatform.get(platform))])
  );
}
