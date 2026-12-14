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

export const RELEASE_PLATFORMS = ['windows', 'macos', 'linux'];

// Desktop clients report Node-style platform names (win32/darwin/linux).
const PLATFORM_ALIASES = {
  win32: 'windows',
  windows: 'windows',
  darwin: 'macos',
  mac: 'macos',
  macos: 'macos',
  osx: 'macos',
  linux: 'linux',
};

export const PLATFORM_DEFAULT_OS = {
  windows: 'Windows 10 / 11',
  macos: 'macOS 12+',
  linux: 'Ubuntu / Debian / Linux',
};

const LEGACY_WINDOWS_OS = PLATFORM_DEFAULT_OS.windows;

export function defaultOsForPlatform(value) {
  const platform = String(value || '').trim().toLowerCase();
  return PLATFORM_DEFAULT_OS[platform] || PLATFORM_DEFAULT_OS.windows;
}

export function normalizeReleaseOs(platformValue, os) {
  const platform = normalizePlatform(platformValue);
  const trimmed = String(os || '').trim();
  if (!trimmed) return defaultOsForPlatform(platform);
  if (platform !== 'windows' && trimmed === LEGACY_WINDOWS_OS) {
    return defaultOsForPlatform(platform);
  }
  return trimmed;
}

export const PLATFORM_INSTALLERS = {
  windows: ['msi', 'exe'],
  macos: ['dmg', 'pkg', 'zip'],
  linux: ['appimage', 'deb', 'rpm', 'targz'],
};

export const INSTALLER_EXTENSIONS = {
  msi: 'msi',
  exe: 'exe',
  deb: 'deb',
  appimage: 'AppImage',
  dmg: 'dmg',
  zip: 'zip',
  pkg: 'pkg',
  rpm: 'rpm',
  targz: 'tar.gz',
};

const INSTALLER_TYPES = new Set(Object.keys(INSTALLER_EXTENSIONS));

export function normalizePlatform(value) {
  const platform = String(value || '').trim().toLowerCase();
  if (PLATFORM_ALIASES[platform]) return PLATFORM_ALIASES[platform];
  return RELEASE_PLATFORMS.includes(platform) ? platform : 'windows';
}

export function normalizeInstallerType(value) {
  const installerType = String(value || '').trim().toLowerCase();
  if (installerType === 'app-image' || installerType === 'app_image') return 'appimage';
  if (installerType === 'tar.gz' || installerType === 'tar-gz' || installerType === 'tgz') {
    return 'targz';
  }
  return installerType;
}

export function installerTypeFromFileName(fileName) {
  const lower = String(fileName || '').trim().toLowerCase();
  if (lower.endsWith('.tar.gz')) return 'targz';
  return normalizeInstallerType(path.extname(lower).slice(1));
}

export function installerTypeForFileName(fileName) {
  const type = normalizeInstallerType(installerTypeFromFileName(fileName));
  return INSTALLER_TYPES.has(type) ? type : '';
}

export function installerFileExtensionForName(fileName) {
  const type = installerTypeForFileName(fileName);
  return type ? installerFileExtension(type) : '';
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
    const safeExt = installerFileExtensionForName(file.originalname);
    const name = `multix-release-pending-${crypto.randomUUID()}${safeExt}`;
    cb(null, name);
  },
});

export const releaseUpload = multer({
  storage,
  limits: { fileSize: env.RELEASE_MAX_FILE_MB * 1024 * 1024 },
  fileFilter(_req, file, cb) {
    if (!installerTypeForFileName(file.originalname)) {
      return cb(
        new Error(
          'Unsupported installer file type. Allowed: .msi, .exe, .dmg, .pkg, .zip, .AppImage, .deb, .rpm, .tar.gz'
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
    if (type === 'pkg') {
      return head.subarray(0, 4).equals(Buffer.from('xar!'));
    }
    if (type === 'rpm') {
      return head.subarray(0, 4).equals(Buffer.from([0xed, 0xab, 0xee, 0xdb]));
    }
    if (type === 'targz') {
      return head.subarray(0, 2).equals(Buffer.from([0x1f, 0x8b]));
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

// Accepts optional leading "v"/"V" (e.g. "v1.0.1") so desktop clients and
// admin input that include a prefix still compare correctly against "1.0.1".
export function normalizeSemver(value) {
  return String(value ?? '').trim().replace(/^[vV]/, '');
}

export function compareSemver(a, b) {
  const parse = (value) => {
    const [core, pre] = normalizeSemver(value).split(/[-+]/, 2);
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
  return /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(normalizeSemver(value));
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

export function normalizeReleaseNotes(value) {
  const clean = (entry) => String(entry ?? '').trim();
  if (Array.isArray(value)) {
    return value.map(clean).filter(Boolean);
  }
  const text = String(value ?? '').trim();
  if (!text) return [];
  if (text.startsWith('[')) {
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) return parsed.map(clean).filter(Boolean);
    } catch {
      // Not JSON, treat as newline separated text.
    }
  }
  return text
    .split(/\r?\n/)
    .map(clean)
    .filter(Boolean);
}

export function formatFileSize(bytes) {
  const size = Number(bytes) || 0;
  if (size <= 0) return '0 MB';
  const mb = size / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  if (mb >= 10) return `${mb.toFixed(1)} MB`;
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  return `${(size / 1024).toFixed(1)} KB`;
}
