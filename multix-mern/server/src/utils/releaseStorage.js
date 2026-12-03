import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import env from '../config/env.js';

export function getReleaseStorageDir() {
  const configured = process.env.RELEASE_STORAGE_DIR || env.RELEASE_STORAGE_DIR;
  const dir = path.resolve(process.cwd(), configured);
  return dir;
}

export function ensureReleaseStorageDir() {
  const dir = getReleaseStorageDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const RELEASE_PLATFORMS = ['windows', 'linux', 'macos'];

export const PLATFORM_INSTALLERS = {
  windows: ['msi', 'exe'],
  linux: ['deb', 'appimage'],
  macos: ['dmg', 'zip'],
};

export const INSTALLER_EXTENSIONS = {
  msi: 'msi',
  exe: 'exe',
  deb: 'deb',
  appimage: 'AppImage',
  dmg: 'dmg',
  zip: 'zip',
};

const ALLOWED_EXTENSIONS = new Set(
  Object.values(INSTALLER_EXTENSIONS).map((extension) => `.${extension}`.toLowerCase())
);

export function normalizePlatform(value) {
  const platform = String(value || '').trim().toLowerCase();
  return RELEASE_PLATFORMS.includes(platform) ? platform : 'windows';
}

export function normalizeInstallerType(value) {
  const installerType = String(value || '').trim().toLowerCase();
  return installerType === 'app-image' ? 'appimage' : installerType;
}

export function installerTypeFromFileName(fileName) {
  return normalizeInstallerType(path.extname(String(fileName || '')).slice(1));
}

export function isInstallerAllowed(platform, installerType) {
  const allowed = PLATFORM_INSTALLERS[normalizePlatform(platform)] || [];
  return allowed.includes(normalizeInstallerType(installerType));
}

export function installerFileExtension(installerType) {
  return `.${INSTALLER_EXTENSIONS[normalizeInstallerType(installerType)] || installerType}`;
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      cb(null, ensureReleaseStorageDir());
    } catch (error) {
      cb(error);
    }
  },
  filename(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
    const name = `multix-release-pending-${crypto.randomUUID()}${safeExt}`;
    cb(null, name);
  },
});

export const releaseUpload = multer({
  storage,
  limits: { fileSize: env.RELEASE_MAX_FILE_MB * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(
        new Error(
          'Unsupported installer file type. Allowed: .msi, .exe, .deb, .AppImage, .dmg, .zip'
        )
      );
    }
    cb(null, true);
  },
});

export function resolveSafeReleasePath(storageKey) {
  const root = path.resolve(getReleaseStorageDir());
  const resolved = path.resolve(root, path.basename(String(storageKey || '')));
  if (resolved !== root && !resolved.startsWith(root + path.sep)) {
    throw new Error('Unsafe storage path');
  }
  return resolved;
}

export async function verifyInstallerMagicBytes(filePath, installerType) {
  const type = normalizeInstallerType(installerType);
  const fd = await fsp.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(512);
    const { bytesRead } = await fd.read(buffer, 0, buffer.length, 0);
    const head = buffer.subarray(0, bytesRead);

    if (type === 'msi') {
      return head.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]));
    }
    if (type === 'exe') {
      return head.subarray(0, 2).equals(Buffer.from([0x4d, 0x5a]));
    }
    if (type === 'deb') {
      return head.subarray(0, 8).equals(Buffer.from('!<arch>\n'));
    }
    if (type === 'appimage') {
      return head.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]));
    }
    if (type === 'zip') {
      return (
        head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x03, 0x04])) ||
        head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x05, 0x06])) ||
        head.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 0x07, 0x08]))
      );
    }
    if (type === 'dmg') {
      if (head.subarray(0, 4).equals(Buffer.from('koly'))) return true;
      const stat = await fd.stat();
      if (stat.size < 512) return false;
      const tail = Buffer.alloc(512);
      await fd.read(tail, 0, tail.length, stat.size - tail.length);
      return tail.subarray(0, 4).equals(Buffer.from('koly'));
    }
    return false;
  } finally {
    await fd.close();
  }
}

export function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

export async function deleteLocalReleaseFile(storageKey) {
  if (!storageKey) return;
  try {
    const filePath = resolveSafeReleasePath(storageKey);
    await fsp.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw error;
    }
  }
}

export function compareSemver(a, b) {
  const parse = (value) => {
    const [core, pre] = String(value || '').split(/[-+]/, 2);
    const parts = core.split('.').map((part) => Number(part) || 0);
    while (parts.length < 3) parts.push(0);
    return { parts, pre: pre || '' };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    if (left.parts[i] !== right.parts[i]) return left.parts[i] < right.parts[i] ? -1 : 1;
  }
  if (left.pre === right.pre) return 0;
  if (left.pre === '') return 1;
  if (right.pre === '') return -1;
  return left.pre < right.pre ? -1 : 1;
}

export function isSemver(value) {
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(String(value || '').trim());
}

export function generateSafeStorageKey(version, ext, platform = 'windows') {
  const sanitized = String(version).replace(/[^0-9A-Za-z.-]/g, '');
  return `multix-${normalizePlatform(platform)}-${sanitized}-${crypto.randomUUID()}${ext}`;
}

export function fileExists(storageKey) {
  try {
    const filePath = resolveSafeReleasePath(storageKey);
    fs.accessSync(filePath, fs.constants.F_OK);
    return true;
  } catch {
    return false;
  }
}