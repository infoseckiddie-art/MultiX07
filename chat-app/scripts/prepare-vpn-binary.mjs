#!/usr/bin/env node
/* =============================================================
   scripts/prepare-vpn-binary.mjs

   Downloads the official wireproxy release binaries and places them
   in resources/multix-vpn/<platform>-<arch>/multix-vpn-engine(.exe)
   so electron-builder can ship a zero-install, offline MultiX VPN
   engine for every supported OS/arch.

   Usage:
     node scripts/prepare-vpn-binary.mjs                    # all platforms/arches
     node scripts/prepare-vpn-binary.mjs --platform linux --arch x64
     node scripts/prepare-vpn-binary.mjs --platform all --arch all --force
     node scripts/prepare-vpn-binary.mjs --out /tmp/vpn-out
   ============================================================= */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

const RELEASE_TAG = process.env.MULTIX_WIREPROXY_TAG || 'v1.1.3';
const RELEASE_BASE = `https://github.com/windtf/wireproxy/releases/download/${RELEASE_TAG}`;
const DOWNLOAD_TIMEOUT_MS = 2 * 60 * 1000;
const DEFAULT_OUT = path.join(PROJECT_ROOT, 'resources', 'multix-vpn');

const TARGETS = [
  { platform: 'linux', arch: 'x64', asset: 'wireproxy_linux_amd64.tar.gz' },
  { platform: 'linux', arch: 'arm64', asset: 'wireproxy_linux_arm64.tar.gz' },
  { platform: 'darwin', arch: 'x64', asset: 'wireproxy_darwin_amd64.tar.gz' },
  { platform: 'darwin', arch: 'arm64', asset: 'wireproxy_darwin_arm64.tar.gz' },
  { platform: 'win32', arch: 'x64', asset: 'wireproxy_windows_amd64.tar.gz' },
  // Upstream ships no windows-arm64 asset; Windows 11 ARM runs the amd64
  // build transparently via built-in x64 emulation.
  { platform: 'win32', arch: 'arm64', asset: 'wireproxy_windows_amd64.tar.gz', note: 'no upstream windows-arm64 asset; using amd64 (runs via Windows x64 emulation)' },
];

function parseArgs(argv) {
  const args = { platform: 'all', arch: 'all', force: false, out: DEFAULT_OUT };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--platform' && next) { args.platform = next; i += 1; }
    else if (arg.startsWith('--platform=')) args.platform = arg.slice('--platform='.length);
    else if (arg === '--arch' && next) { args.arch = next; i += 1; }
    else if (arg.startsWith('--arch=')) args.arch = arg.slice('--arch='.length);
    else if (arg === '--out' && next) { args.out = path.resolve(next); i += 1; }
    else if (arg.startsWith('--out=')) args.out = path.resolve(arg.slice('--out='.length));
    else if (arg === '--force') args.force = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
  }
  return args;
}

function printHelp() {
  console.log(`Usage: node scripts/prepare-vpn-binary.mjs [options]

Options:
  --platform <all|win32|darwin|linux>   Target platform (default: all)
  --arch <all|x64|arm64>                Target arch (default: all)
  --out <dir>                           Output root (default: resources/multix-vpn)
  --force                               Re-download even if the binary exists
  --help                                Show this help`);
}

function normalizePlatform(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'all') return 'all';
  if (v === 'windows' || v === 'win') return 'win32';
  if (v === 'mac' || v === 'macos' || v === 'darwin') return 'darwin';
  if (v === 'linux') return 'linux';
  return null;
}

function normalizeArch(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'all') return 'all';
  if (v === 'amd64' || v === 'x64' || v === 'x86_64') return 'x64';
  if (v === 'arm64' || v === 'aarch64') return 'arm64';
  return null;
}

async function downloadToBuffer(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'MultiX-build-script' },
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText || ''}`.trim());
    }
    const arrayBuffer = await response.arrayBuffer();
    return Buffer.from(arrayBuffer);
  } finally {
    clearTimeout(timer);
  }
}

function extractWireproxyFromTarGz(archiveBuffer) {
  const tar = zlib.gunzipSync(archiveBuffer);
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    let allZero = true;
    for (let i = 0; i < 512; i += 1) {
      if (header[i] !== 0) { allZero = false; break; }
    }
    if (allZero) break;

    let name = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    if (prefix) name = `${prefix}/${name}`;
    const sizeText = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeText || '0', 8) || 0;
    const typeFlag = String.fromCharCode(header[156] || 48);
    const dataStart = offset + 512;

    if ((typeFlag === '0' || typeFlag === '' || header[156] === 0)
      && /(^|\/)wireproxy(\.exe)?$/i.test(name)) {
      return tar.subarray(dataStart, dataStart + size);
    }

    if (typeFlag === 'L') {
      // GNU long name: the next header uses this name.
      const longName = tar.subarray(dataStart, dataStart + size).toString('utf8').replace(/\0.*$/, '');
      const nextOffset = dataStart + Math.ceil(size / 512) * 512;
      if (/(^|\/)wireproxy(\.exe)?$/i.test(longName)) {
        const nextHeader = tar.subarray(nextOffset, nextOffset + 512);
        const nextSize = parseInt(nextHeader.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim() || '0', 8) || 0;
        const nextData = nextOffset + 512;
        return tar.subarray(nextData, nextData + nextSize);
      }
      offset = nextOffset;
      continue;
    }

    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return null;
}

async function installTarget(target, outRoot, force) {
  const platformDir = `${target.platform}-${target.arch}`;
  const destDir = path.join(outRoot, platformDir);
  const fileName = target.platform === 'win32' ? 'multix-vpn-engine.exe' : 'multix-vpn-engine';
  const destPath = path.join(destDir, fileName);
  const url = `${RELEASE_BASE}/${target.asset}`;

  if (!force) {
    try {
      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) {
        return { ...target, destPath, skipped: true, bytes: fs.statSync(destPath).size };
      }
    } catch { /* fall through to download */ }
  }

  console.log(`[prepare-vpn] ${platformDir}: downloading ${target.asset} (${RELEASE_TAG})${target.note ? ` — ${target.note}` : ''}`);
  const archive = await downloadToBuffer(url);
  let binary = extractWireproxyFromTarGz(archive);
  if (!binary || binary.length === 0) {
    throw new Error(`wireproxy binary not found in ${target.asset}`);
  }
  if (target.platform === 'win32' && binary.subarray(0, 2).toString('latin1') !== 'MZ') {
    throw new Error(`unexpected archive layout for ${target.asset}: extracted data is not a PE executable`);
  }

  fs.mkdirSync(destDir, { recursive: true });
  const tmpPath = `${destPath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, binary);
  try { fs.chmodSync(tmpPath, 0o755); } catch { /* non-POSIX */ }
  fs.renameSync(tmpPath, destPath);
  try { fs.chmodSync(destPath, 0o755); } catch { /* non-POSIX */ }
  binary = null;

  return { ...target, destPath, skipped: false, bytes: fs.statSync(destPath).size };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }
  const platform = normalizePlatform(args.platform);
  const arch = normalizeArch(args.arch);
  if (!platform || !arch) {
    console.error(`[prepare-vpn] invalid --platform/--arch.`);
    printHelp();
    process.exitCode = 1;
    return;
  }

  const selected = TARGETS.filter((t) => (platform === 'all' || t.platform === platform)
    && (arch === 'all' || t.arch === arch));
  if (!selected.length) {
    console.error(`[prepare-vpn] no targets matched platform=${args.platform} arch=${args.arch}`);
    process.exitCode = 1;
    return;
  }

  console.log(`[prepare-vpn] output: ${args.out}`);
  const results = [];
  const failed = [];
  for (const target of selected) {
    try {
      const result = await installTarget(target, args.out, args.force);
      results.push(result);
      const mb = (result.bytes / (1024 * 1024)).toFixed(2);
      console.log(`[prepare-vpn] ${result.platform}-${result.arch} -> ${result.destPath} (${mb} MB)${result.skipped ? ' [existing]' : ''}`);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      failed.push({ target, message });
      console.error(`[prepare-vpn] ${target.platform}-${target.arch} FAILED: ${message}`);
    }
  }

  console.log(`[prepare-vpn] done: ${results.length} installed, ${failed.length} failed`);
  if (failed.length) {
    console.error('[prepare-vpn] Could not download official wireproxy release. Check network access to github.com and re-run.');
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[prepare-vpn] fatal:', err && err.message ? err.message : err);
  process.exitCode = 1;
});
