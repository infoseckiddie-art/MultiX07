import { Release } from '../models/Release.js';
import { RELEASE_PLATFORMS } from './releaseStorage.js';

export function toPublicRelease(release) {
  if (!release) return null;
  const { storageKey, ...rest } = release;
  const downloadAvailable = Boolean(
    (rest.storageType === 'local' && storageKey) ||
      (rest.storageType === 'external' && rest.externalUrl)
  );
  return {
    _id: rest._id,
    version: rest.version,
    platform: rest.platform,
    installerType: rest.installerType,
    fileName: rest.downloadFileName || '',
    fileSize: rest.fileSize || 0,
    sha256: rest.sha256 || '',
    downloadAvailable,
    downloadUrl: downloadAvailable ? `/api/v1/releases/${rest._id}/download` : '',
    title: rest.title || '',
    summary: rest.summary || '',
    releasedAt: rest.releasedAt,
    publishedAt: rest.publishedAt || null,
  };
}

export async function getLatestReleaseGroups() {
  const releases = await Release.find({
    platform: { $in: RELEASE_PLATFORMS },
    status: 'published',
    isLatest: true,
  }).lean();
  const byPlatform = new Map(releases.map((release) => [release.platform, release]));
  return Object.fromEntries(
    RELEASE_PLATFORMS.map((platform) => [platform, toPublicRelease(byPlatform.get(platform))])
  );
}
