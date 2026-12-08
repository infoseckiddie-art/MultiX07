import { Release } from '../models/Release.js';
import {
  RELEASE_PLATFORMS,
  formatFileSize,
  normalizeReleaseNotes,
  normalizeReleaseOs,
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

export async function findLatestRelease(platform = 'windows') {
  const normalized = String(platform || 'windows').trim().toLowerCase();
  let release = await Release.findOne(LATEST_RELEASE_FILTER(normalized)).sort({ createdAt: -1 }).lean();
  if (!release) {
    release = await Release.findOne({
      platform: normalized,
      status: 'published',
      isActive: { $ne: false },
    })
      .sort({ releasedAt: -1, createdAt: -1 })
      .lean();
  }
  if (!release) {
    release = await Release.findOne({ platform: normalized, status: 'published' })
      .sort({ releasedAt: -1, createdAt: -1 })
      .lean();
  }
  return release;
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
