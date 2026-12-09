import fs from 'node:fs';
import path from 'node:path';
import { Release } from '../models/Release.js';
import * as releaseStorage from './releaseStorage.js';
import { badRequest } from './AppError.js';

function isBlockedExternalHost(hostname) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host === '::1' || host === '::' || host === '0.0.0.0') return true;
  if (host.endsWith('.local')) return true;
  if (host.startsWith('127.') || host.startsWith('169.254.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true;
  if (host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
  return false;
}

function safeExternalUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (isBlockedExternalHost(url.hostname)) return null;
  return url.toString();
}

export async function streamReleaseDownload(res, release, allowDraft = false) {
  if (!allowDraft && release.status !== 'published') {
    const error = new Error('Release not found');
    error.status = 404;
    throw error;
  }
  if (release.storageType === 'external') {
    const redirect = safeExternalUrl(release.externalUrl);
    if (!redirect) throw badRequest('External release URL is not allowed');
    return { redirect };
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