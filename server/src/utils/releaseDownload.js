import fs from 'node:fs';
import path from 'node:path';
import { Release } from '../models/Release.js';
import * as releaseStorage from './releaseStorage.js';

export async function streamReleaseDownload(res, release, allowDraft = false) {
  if (!allowDraft && release.status !== 'published') {
    const error = new Error('Release not found');
    error.status = 404;
    throw error;
  }
  if (release.storageType === 'external') {
    return { redirect: release.externalUrl };
  }
  const filePath = releaseStorage.resolveSafeReleasePath(release.storageKey);
  if (!fs.existsSync(filePath)) {
    const error = new Error('Installer file missing');
    error.status = 404;
    throw error;
  }
  const stat = fs.statSync(filePath);
  const downloadName =
    path.basename(String(release.downloadFileName || path.basename(filePath))).replace(/[^a-zA-Z0-9._-]/g, '_') ||
    'installer';
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', `attachment; filename="${downloadName}"`);
  res.setHeader('Content-Length', stat.size);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  const stream = fs.createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.destroy();
  });
  stream.pipe(res);
  return { streamed: true };
}

export { Release };