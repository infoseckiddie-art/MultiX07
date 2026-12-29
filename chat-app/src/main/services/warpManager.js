/* =============================================================
   main/services/warpManager.js
   "MultiX VPN" engine manager (userspace local SOCKS5 proxy).

   - Standalone userspace binary installed per-user into
     app.getPath('userData')/bin/ (no admin/root, no OS installer).
   - Silent OS/arch detection + streaming download + extraction.
   - Runtime X25519 device registration + generated config in
     app.getPath('userData')/multix-vpn/.
   - Serialized lifecycle: install / connect / disconnect / shutdown.
   - All raw errors, URLs, archive names and CLI output are mapped
     to sanitized "MultiX VPN" messages before reaching the renderer.
   - On app quit, disconnects only if chat-app started the engine.
============================================================= */

const { execFile, spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const {
  SerialLock,
  isPortOpen,
  sleep,
  terminateChild,
  killChildSync,
  waitForPortFree,
} = require('./processUtils');
const { probeSocks5Https } = require('./socksProbe');
const processRegistry = require('./processRegistry');
const config = require('../config');

const PROXY_HOST = config.WARP_PROXY_HOST || '127.0.0.1';
const PROXY_PORT = config.WARP_PROXY_PORT || 40000;
const PORT_OPEN_TIMEOUT_MS = 5000;
const ENDPOINT_PROBE_WINDOW_MS = 4500;
// Hard ceiling for the whole connect attempt (registration + endpoint rotation)
// so a restrictive ISP can never hang the UI for two minutes.
const CONNECT_TOTAL_TIMEOUT_MS = 18000;
const STATUS_POLL_MS = 250;
const DOWNLOAD_TIMEOUT_MS = 5 * 60 * 1000;
const INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const REGISTER_TIMEOUT_MS = 8000;
const REGISTER_RETRIES = 2;
const MAX_REDIRECTS = 5;

// Cloudflare WARP edge endpoints/ports. Restrictive ISPs frequently block UDP
// 2408, so on a failed handshake we rotate through these before giving up.
const ENDPOINT_FALLBACKS = [
  'engage.cloudflareclient.com:2408',
  '162.159.192.1:2408',
  '162.159.193.1:2408',
  '162.159.195.1:500',
  '188.114.96.1:2408',
  '188.114.97.1:1701',
  '162.159.192.1:4500',
];

const DEFAULT_ENGINE_BASE_URL = 'https://github.com/windtf/wireproxy/releases/latest/download';
const REGISTER_URL = process.env.MULTIX_VPN_REGISTER_URL || 'https://api.cloudflareclient.com/v0a2158/reg';
const ENGINE_BINARY_BASENAME = 'multix-vpn-engine';

const PLATFORM_ARCHIVES = {
  linux: {
    x64: 'wireproxy_linux_amd64.tar.gz',
    arm64: 'wireproxy_linux_arm64.tar.gz',
  },
  win32: {
    x64: 'wireproxy_windows_amd64.tar.gz',
    arm64: 'wireproxy_windows_arm64.tar.gz',
  },
  darwin: {
    x64: 'wireproxy_darwin_amd64.tar.gz',
    arm64: 'wireproxy_darwin_arm64.tar.gz',
  },
};

const FRIENDLY = {
  setup_failed: 'Unable to prepare MultiX VPN. The bundled engine could not be installed on this system and the fallback download failed. Reinstall the app or check your connection and retry.',
  not_installed: 'MultiX VPN engine binary is missing. Reinstall the app, or connect to the internet once so it can be restored automatically.',
  connect_failed: 'MultiX VPN could not connect. Please try again.',
  binary_missing: 'MultiX VPN engine binary is missing. Reinstall the app, or connect to the internet once so it can be restored automatically.',
  download_failed: 'MultiX VPN engine could not be downloaded. Check your internet connection and retry.',
  registration_blocked: 'MultiX VPN device registration could not be completed. The activation service is blocked or reset on this network. Try another network, or use an Access Key.',
  handshake_failed: 'MultiX VPN handshake timed out. WireGuard UDP (port 2408) appears blocked by your ISP or network. Try another network, or use an Access Key.',
  port_conflict: 'MultiX VPN could not start because its local port is already in use. Close other VPN instances and retry.',
  cancelled: 'MultiX VPN connection was cancelled.',
  register_failed: 'MultiX VPN device registration failed. The activation service was unreachable. Try another network, or use an Access Key.',
  unreachable: 'MultiX VPN did not become ready in time. Please retry.',
  disconnected: 'MultiX VPN is disconnected.',
};

function userDataPath() {
  try {
    return app.getPath('userData');
  } catch {
    return path.join(os.homedir(), '.config', 'MultiX');
  }
}

function engineBinDir() {
  return path.join(userDataPath(), 'bin');
}

function engineBinaryName() {
  return process.platform === 'win32'
    ? `${ENGINE_BINARY_BASENAME}.exe`
    : ENGINE_BINARY_BASENAME;
}

function engineBinaryPath() {
  return path.join(engineBinDir(), engineBinaryName());
}

function runtimeConfigDir() {
  return path.join(userDataPath(), 'multix-vpn');
}

function credentialsPath() {
  return path.join(runtimeConfigDir(), 'credentials.json');
}

function configPath() {
  return path.join(runtimeConfigDir(), 'multix-vpn.conf');
}

function logDiag(message) {
  const line = `[warpManager] ${new Date().toISOString()} ${String(message || '').trim()}`;
  try { console.warn(line); } catch { /* ignore */ }
  try {
    fs.mkdirSync(runtimeConfigDir(), { recursive: true });
    fs.appendFileSync(path.join(runtimeConfigDir(), 'engine.log'), `${line}\n`, { mode: 0o600 });
  } catch { /* diagnostics are best-effort */ }
}

function isExecutableFile(candidate, platform = process.platform) {
  try {
    if (!candidate || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return false;
    if (platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function engineBinaryNameFor(platform = process.platform) {
  return platform === 'win32' ? `${ENGINE_BINARY_BASENAME}.exe` : ENGINE_BINARY_BASENAME;
}

const HASH_CACHE = new Map();
function fileSignature(filePath) {
  try {
    const stat = fs.statSync(filePath);
    const cached = HASH_CACHE.get(filePath);
    if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.hash;
    const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    HASH_CACHE.set(filePath, { size: stat.size, mtimeMs: stat.mtimeMs, hash });
    return hash;
  } catch {
    return null;
  }
}

function uniquePaths(list) {
  const seen = new Set();
  const out = [];
  for (const item of list) {
    if (!item) continue;
    const key = path.resolve(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * Bundled binary candidates, in priority order:
 *   packaged -> <resourcesPath>/multix-vpn/<platform>-<arch>/
 *   dev      -> <appPath>/resources/multix-vpn/<platform>-<arch>/
 * Both `multix-vpn-engine[.exe]` and the upstream `wireproxy[.exe]` name are
 * accepted so a CI-dropped release works without renaming.
 */
function bundledBinaryCandidates(options = {}) {
  const platform = options.platform || process.platform;
  const arch = normalizeArch(options.arch || process.arch);
  if (!platform || !arch || !PLATFORM_ARCHIVES[platform]) return [];
  const roots = [];
  if (options.resourcesPath) roots.push(options.resourcesPath);
  else {
    try {
      if (app.isPackaged && process.resourcesPath) roots.push(process.resourcesPath);
    } catch { /* ignore */ }
  }
  if (options.appPath) {
    roots.push(path.join(options.appPath, 'resources'));
  } else if (!options.resourcesRoot) {
    // Explicit resourcesRoot is authoritative (used by tests and custom
    // layouts); only fall back to the app path when no root was supplied.
    try { roots.push(path.join(app.getAppPath(), 'resources')); } catch { /* ignore */ }
  }
  if (options.resourcesRoot) roots.push(options.resourcesRoot);

  const names = platform === 'win32'
    ? [`${ENGINE_BINARY_BASENAME}.exe`, 'wireproxy.exe']
    : [ENGINE_BINARY_BASENAME, 'wireproxy'];
  const candidates = [];
  for (const root of roots) {
    for (const name of names) {
      candidates.push(path.join(root, 'multix-vpn', `${platform}-${arch}`, name));
    }
  }
  return uniquePaths(candidates);
}

/**
 * Copy a bundled binary into writable userData/bin (atomic + chmod 0o755 on
 * POSIX). Refreshes the copy when the bundled file's size/hash changes.
 * Returns the writable path, or null when the bundled file cannot be copied
 * (in which case the caller may still use the read-only bundled path).
 */
function copyBundledToUserData(bundled, options = {}) {
  const platform = options.platform || process.platform;
  const userData = options.userData || userDataPath();
  const dest = path.join(userData, 'bin', engineBinaryNameFor(platform));
  const marker = `${dest}.source-hash`;
  try {
    if (path.resolve(bundled) === path.resolve(dest)) return dest;
  } catch { /* ignore */ }

  const sourceHash = fileSignature(bundled);
  let upToDate = false;
  if (isExecutableFile(dest, platform) && sourceHash) {
    try {
      upToDate = fs.readFileSync(marker, 'utf8').trim() === sourceHash;
    } catch {
      upToDate = false;
    }
  }
  if (!upToDate) {
    try {
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o755 });
      const tmp = `${dest}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
      fs.copyFileSync(bundled, tmp);
      if (platform !== 'win32') {
        try { fs.chmodSync(tmp, 0o755); } catch { /* ignore */ }
      }
      try { fs.rmSync(dest, { force: true }); } catch { /* ignore */ }
      fs.renameSync(tmp, dest);
      if (platform !== 'win32') {
        try { fs.chmodSync(dest, 0o755); } catch { /* ignore */ }
      }
      if (sourceHash) {
        try { fs.writeFileSync(marker, `${sourceHash}\n`, 'utf8'); } catch { /* best-effort */ }
      }
    } catch (err) {
      logDiag(`could not copy bundled engine to userData: ${err && err.message ? err.message : String(err)}`);
      return null;
    }
  }
  return isExecutableFile(dest, platform) ? dest : null;
}

/**
 * Cross-platform engine resolution order:
 *   1. process.env.MULTIX_VPN_BINARY (and legacy aliases)
 *   2. bundled resources/multix-vpn/<platform>-<arch>/ (copied to writable
 *      userData/bin when the install path is read-only, e.g. /opt, AppImage,
 *      macOS .app)
 *   3. writable userData/bin/multix-vpn-engine[.exe]
 *   4. null -> caller performs the on-demand download fallback
 */
function resolveEngineBinary(options = {}) {
  const env = options.env || process.env;
  const platform = options.platform || process.platform;

  const override = env.MULTIX_VPN_BINARY
    || env.MULTIX_VPN_ENGINE_BINARY
    || env.MULTIX_WARP_BINARY;
  if (override && isExecutableFile(override, platform)) return override;

  for (const bundled of bundledBinaryCandidates(options)) {
    if (!isExecutableFile(bundled, platform)) continue;
    if (platform !== 'win32') {
      try { fs.accessSync(bundled, fs.constants.X_OK); } catch {
        try { fs.chmodSync(bundled, 0o755); } catch { /* read-only install */ }
      }
    }
    if (!isExecutableFile(bundled, platform)) continue;
    const copied = copyBundledToUserData(bundled, { ...options, platform });
    return copied || bundled;
  }

  const userData = options.userData || userDataPath();
  const installed = path.join(userData, 'bin', engineBinaryNameFor(platform));
  if (platform !== 'win32') {
    try {
      if (fs.existsSync(installed) && fs.statSync(installed).isFile()) {
        try { fs.accessSync(installed, fs.constants.X_OK); } catch { fs.chmodSync(installed, 0o755); }
      }
    } catch { /* ignore */ }
  }
  if (isExecutableFile(installed, platform)) return installed;
  return null;
}

function sanitizeMessage(value) {
  const text = String(value || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/[A-Za-z0-9_-]+_(?:linux|windows|darwin)_(?:amd64|arm64|386|arm)\.(?:tar\.gz|zip)/gi, '')
    .replace(/cloudflare/gi, 'MultiX VPN')
    .replace(/pufferffish/gi, 'MultiX VPN')
    .replace(/wireproxy/gi, 'MultiX VPN engine')
    .replace(/warp-cli/gi, 'MultiX VPN engine')
    .replace(/\bwarp\b/gi, 'MultiX VPN')
    .replace(/1\.1\.1\.1/g, 'MultiX VPN')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text || 'MultiX VPN encountered a problem.';
}

function normalizeArch(value) {
  const token = String(value || '').toLowerCase();
  if (token === 'x64' || token === 'x86_64' || token === 'amd64') return 'x64';
  if (token === 'arm64' || token === 'aarch64') return 'arm64';
  return null;
}

function platformTarget() {
  const osName = process.platform;
  const arch = normalizeArch(process.arch);
  if (!arch) return null;
  const table = PLATFORM_ARCHIVES[osName];
  if (!table) return null;
  const archive = table[arch];
  if (!archive) return null;
  return { os: osName, arch, archive };
}

function getEngineBaseUrl() {
  const raw = String(
    process.env.MULTIX_VPN_ENGINE_BASE_URL
    || config.MULTIX_VPN_ENGINE_BASE_URL
    || config.WARP_ENGINE_BASE_URL
    || DEFAULT_ENGINE_BASE_URL
  ).trim();
  return (raw || DEFAULT_ENGINE_BASE_URL).replace(/\/+$/, '');
}

function getEngineAssetCandidates() {
  const target = platformTarget();
  if (!target) return [];
  const base = getEngineBaseUrl();
  const names = [target.archive];

  // Legacy archive naming kept as a fallback for older mirrors. Official
  // releases use wireproxy_<os>_<arch>.tar.gz on every platform (including
  // Windows, which is tar.gz rather than zip).
  const legacyOs = target.os === 'win32' ? 'windows' : target.os;
  const legacyName = `${legacyOs}_${target.arch === 'x64' ? 'amd64' : target.arch}.tar.gz`;
  if (!names.includes(legacyName)) names.push(legacyName);
  if (target.os === 'win32') {
    const legacyZip = `windows_${target.arch === 'x64' ? 'amd64' : target.arch}.zip`;
    if (!names.includes(legacyZip)) names.push(legacyZip);
  }

  return names.map((name) => ({
    name,
    archive: name,
    url: `${base}/${name}`,
  }));
}

function generateWireGuardKeyPair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('x25519');
  const publicJwk = publicKey.export({ format: 'jwk' });
  const privateJwk = privateKey.export({ format: 'jwk' });
  const toWireGuardBase64 = (value) => Buffer.from(String(value || ''), 'base64url').toString('base64');
  return {
    publicKey: toWireGuardBase64(publicJwk && publicJwk.x),
    privateKey: toWireGuardBase64(privateJwk && privateJwk.d),
  };
}

function isLoopbackHost(hostname) {
  return hostname === 'localhost'
    || hostname === '127.0.0.1'
    || hostname === '::1'
    || hostname === '[::1]';
}

function postJson(url, payload, redirects = 0, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new Error('registration cancelled'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('invalid registration url'));
      return;
    }
    const useHttps = parsed.protocol === 'https:';
    const allowHttp = parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname);
    if (!useHttps && !allowHttp) {
      reject(new Error('unsupported registration protocol'));
      return;
    }
    if (redirects > MAX_REDIRECTS) {
      reject(new Error('too many registration redirects'));
      return;
    }

    const body = JSON.stringify(payload || {});
    const client = useHttps ? https : http;
    let settled = false;
    let request = null;
    const done = (error, value) => {
      if (settled) return;
      settled = true;
      if (signal) signal.removeEventListener('abort', onAbort);
      if (error) reject(error);
      else resolve(value);
    };
    const onAbort = () => {
      try { request?.destroy(); } catch { /* ignore */ }
      done(new Error('registration cancelled'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    try {
      request = client.request(
        parsed,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(body),
            'User-Agent': 'okhttp/3.12.1',
            'CF-Client-Version': 'a-6.11-2223',
          },
          timeout: REGISTER_TIMEOUT_MS,
        },
        (response) => {
          const statusCode = response.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(statusCode) && response.headers.location) {
            response.resume();
            let next;
            try {
              next = new URL(response.headers.location, parsed).toString();
            } catch {
              done(new Error('invalid registration redirect'));
              return;
            }
            settled = true;
            if (signal) signal.removeEventListener('abort', onAbort);
            postJson(next, payload, redirects + 1, signal).then(resolve, reject);
            return;
          }
          let raw = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => {
            if (settled) return;
            raw += chunk;
            if (raw.length > 1024 * 1024) {
              try { response.destroy(); } catch { /* ignore */ }
              done(new Error('registration response too large'));
            }
          });
          response.on('error', () => done(new Error('registration failed')));
          response.on('end', () => {
            if (statusCode < 200 || statusCode >= 300) {
              done(new Error('registration failed'));
              return;
            }
            try {
              done(null, JSON.parse(raw));
            } catch {
              done(new Error('registration response invalid'));
            }
          });
        }
      );
    } catch (error) {
      done(error || new Error('registration failed'));
      return;
    }
    request.on('timeout', () => request.destroy(new Error('registration timed out')));
    request.on('error', (error) => {
      const message = error && /timed out/i.test(String(error.message || ''))
        ? new Error('registration timed out')
        : new Error('registration failed');
      done(message);
    });
    request.end(body);
  });
}

function cleanValue(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}

/**
 * Normalize a WireGuard endpoint into `host:port`. Cloudflare registration
 * responses may omit the port or return `:0`; WARP handshakes require a real
 * port (usually UDP 2408).
 */
function normalizeEndpoint(value) {
  let endpoint = cleanValue(value);
  if (!endpoint) return 'engage.cloudflareclient.com:2408';

  let host = '';
  let port = 0;
  if (endpoint.startsWith('[')) {
    const close = endpoint.indexOf(']');
    if (close !== -1) {
      host = endpoint.slice(0, close + 1);
      const rest = endpoint.slice(close + 1);
      if (/^:\d+$/.test(rest)) port = Number(rest.slice(1));
      else if (rest && rest !== ':') return `${host}:2408`;
    }
  } else {
    const colons = (endpoint.match(/:/g) || []).length;
    if (colons === 0) {
      host = endpoint;
    } else if (colons === 1) {
      const [h, p] = endpoint.split(':');
      host = h;
      port = Number(p);
    } else {
      // Bare IPv6 without brackets.
      host = `[${endpoint}]`;
    }
  }

  if (!host) return 'engage.cloudflareclient.com:2408';
  if (!Number.isInteger(port) || port < 1 || port > 65535) port = 2408;
  return `${host}:${port}`;
}

function lastEndpointPath() {
  return path.join(runtimeConfigDir(), 'last-endpoint.json');
}

function loadLastEndpoint() {
  try {
    const parsed = JSON.parse(fs.readFileSync(lastEndpointPath(), 'utf8'));
    return cleanValue(parsed && parsed.endpoint) || null;
  } catch {
    return null;
  }
}

function cacheWorkingEndpoint(endpoint) {
  const normalized = normalizeEndpoint(endpoint);
  if (!normalized) return;
  try {
    fs.mkdirSync(runtimeConfigDir(), { recursive: true });
    const target = lastEndpointPath();
    const tmp = `${target}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify({ endpoint: normalized, updatedAt: Date.now() })}\n`, { mode: 0o600 });
    try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
    fs.renameSync(tmp, target);
  } catch { /* cache is best-effort */ }
}

function buildEndpointCandidates(registeredEndpoint, options = {}) {
  const candidates = [];
  const push = (value) => {
    const normalized = normalizeEndpoint(value);
    if (normalized && !candidates.includes(normalized)) candidates.push(normalized);
  };
  // Try the previously working endpoint first so a reopen reconnects fast.
  const cached = options.lastEndpoint !== undefined ? options.lastEndpoint : loadLastEndpoint();
  push(cached);
  push(registeredEndpoint);
  for (const fallback of ENDPOINT_FALLBACKS) push(fallback);
  return candidates;
}

function normalizeCredentials(raw) {
  if (!raw || typeof raw !== 'object') return null;

  const privateKey = cleanValue(
    raw.privateKey
    || raw.private_key
    || raw.PrivateKey
    || (raw.interface && raw.interface.privateKey)
    || (raw.config && raw.config.interface && raw.config.interface.private_key)
  );
  const peerPublicKey = cleanValue(
    raw.peerPublicKey
    || raw.peer_public_key
    || raw.PeerPublicKey
    || (raw.peer && raw.peer.publicKey)
    || (raw.Peer && raw.Peer.PublicKey)
    || (raw.config && raw.config.peers && raw.config.peers[0] && raw.config.peers[0].public_key)
  );
  const endpoint = cleanValue(
    raw.endpoint
    || raw.Endpoint
    || (raw.peer && raw.peer.endpoint)
    || (raw.config && raw.config.peers && raw.config.peers[0] && raw.config.peers[0].endpoint && raw.config.peers[0].endpoint.host)
    || (raw.config && raw.config.peers && raw.config.peers[0] && raw.config.peers[0].endpoint && raw.config.peers[0].endpoint.v4)
  );

  let addressV4 = cleanValue(
    raw.addressV4
    || raw.address_v4
    || (raw.interface && raw.interface.addressV4)
    || (raw.interface && raw.interface.addresses && raw.interface.addresses.v4)
    || (raw.config && raw.config.interface && raw.config.interface.addresses && raw.config.interface.addresses.v4)
  );
  let addressV6 = cleanValue(
    raw.addressV6
    || raw.address_v6
    || (raw.interface && raw.interface.addressV6)
    || (raw.interface && raw.interface.addresses && raw.interface.addresses.v6)
    || (raw.config && raw.config.interface && raw.config.interface.addresses && raw.config.interface.addresses.v6)
  );

  const combined = cleanValue(raw.address || raw.Address);
  if ((!addressV4 || !addressV6) && combined) {
    for (const part of combined.split(',')) {
      const item = cleanValue(part);
      if (!item) continue;
      if (item.includes(':') && !addressV6) addressV6 = item;
      else if (item.includes('.') && !addressV4) addressV4 = item;
    }
  }

  if (!privateKey || !peerPublicKey || !endpoint || !addressV4) return null;

  const withCidr = (value, suffix) => {
    const token = cleanValue(value);
    if (!token) return '';
    if (token.includes('/')) return token;
    if (token.includes(':')) return `${token}/128`;
    return `${token}/${suffix}`;
  };

  return {
    ...raw,
    version: raw.version || 1,
    privateKey,
    publicKey: cleanValue(raw.publicKey || raw.public_key || raw.PublicKey),
    peerPublicKey,
    endpoint: normalizeEndpoint(endpoint),
    addressV4: withCidr(addressV4, 32),
    addressV6: addressV6 ? withCidr(addressV6, 128) : '',
  };
}

function loadCredentials() {
  try {
    if (!fs.existsSync(credentialsPath())) return null;
    const raw = fs.readFileSync(credentialsPath(), 'utf8');
    return normalizeCredentials(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function registerDevice(signal = null) {
  const keys = generateWireGuardKeyPair();
  const payload = {
    install_id: '',
    fcm_token: '',
    tos: new Date().toISOString(),
    model: 'PC',
    serial_number: '',
    locale: 'en_US',
    key: keys.publicKey,
    type: 'Android',
    manufacturer: '',
    device_model: '',
  };

  let data = null;
  let lastError = null;
  for (let attempt = 0; attempt <= REGISTER_RETRIES; attempt += 1) {
    if (signal && signal.aborted) throw new Error('registration cancelled');
    try {
      data = await postJson(REGISTER_URL, payload, 0, signal);
      lastError = null;
      break;
    } catch (err) {
      lastError = err;
      if (signal && signal.aborted) throw err;
      if (attempt < REGISTER_RETRIES) await sleep(400 * (attempt + 1));
    }
  }
  if (!data) {
    const message = lastError && lastError.message ? lastError.message : 'registration failed';
    if (/cancel/i.test(message)) throw new Error('registration cancelled');
    if (/timed? ?out|timeout/i.test(message)) throw new Error('registration timed out');
    throw lastError || new Error('registration failed');
  }

  const peer = data && data.config && Array.isArray(data.config.peers)
    ? data.config.peers[0]
    : null;
  const peerPublicKey = cleanValue(peer && (peer.public_key || peer.publicKey));
  const endpoint = cleanValue(
    peer
    && peer.endpoint
    && (peer.endpoint.host || peer.endpoint.v4)
  );
  const addresses = data
    && data.config
    && data.config.interface
    && data.config.interface.addresses
    ? data.config.interface.addresses
    : {};

  if (!peerPublicKey) throw new Error('device registration incomplete');

  const credentials = normalizeCredentials({
    version: 1,
    privateKey: keys.privateKey,
    publicKey: keys.publicKey,
    peerPublicKey,
    endpoint: endpoint || 'engage.cloudflareclient.com:2408',
    addressV4: cleanValue(addresses.v4) || '172.16.0.2',
    addressV6: cleanValue(addresses.v6),
    deviceId: data && data.id ? cleanValue(data.id) : null,
    accountId: data && data.account && data.account.id ? cleanValue(data.account.id) : null,
    registeredAt: new Date().toISOString(),
  });
  if (!credentials) throw new Error('device registration invalid');
  return credentials;
}

function atomicWriteFile(target, data, mode = 0o600) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  fs.writeFileSync(tmp, data, { mode });
  if (process.platform !== 'win32') {
    try { fs.chmodSync(tmp, mode); } catch { /* ignore */ }
  }
  try { fs.rmSync(target, { force: true }); } catch { /* ignore */ }
  fs.renameSync(tmp, target);
  if (process.platform !== 'win32') {
    try { fs.chmodSync(target, mode); } catch { /* ignore */ }
  }
}

async function ensureCredentials(signal = null) {
  const existing = loadCredentials();
  if (existing) return existing;

  fs.mkdirSync(runtimeConfigDir(), { recursive: true });
  const credentials = await registerDevice(signal);
  atomicWriteFile(credentialsPath(), `${JSON.stringify(credentials, null, 2)}\n`, 0o600);
  return credentials;
}

function generateRuntimeConfig(credentials, endpointOverride = null) {
  fs.mkdirSync(runtimeConfigDir(), { recursive: true });
  const addressLine = [credentials.addressV4, credentials.addressV6].filter(Boolean).join(', ');
  const endpoint = normalizeEndpoint(endpointOverride || credentials.endpoint);
  const content = [
    '# MultiX VPN runtime configuration.',
    '[Interface]',
    `Address = ${addressLine}`,
    `PrivateKey = ${credentials.privateKey}`,
    'DNS = 1.1.1.1',
    'MTU = 1280',
    '',
    '[Peer]',
    `PublicKey = ${credentials.peerPublicKey}`,
    `Endpoint = ${endpoint}`,
    'AllowedIPs = 0.0.0.0/0, ::/0',
    'PersistentKeepalive = 25',
    '',
    '[Socks5]',
    `BindAddress = ${PROXY_HOST}:${PROXY_PORT}`,
    '',
  ].join('\n');
  atomicWriteFile(configPath(), content, 0o600);
  return configPath();
}

async function ensureRuntimeConfig(endpointOverride = null, signal = null) {
  const credentials = await ensureCredentials(signal);
  return generateRuntimeConfig(credentials, endpointOverride);
}

function downloadFile(url, destPath, onProgress, redirects = 0, signal = null) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new Error('download cancelled'));
      return;
    }
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      reject(new Error('invalid engine url'));
      return;
    }
    const useHttps = parsed.protocol === 'https:';
    const allowHttp = parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname);
    if (!useHttps && !allowHttp) {
      reject(new Error('unsupported engine protocol'));
      return;
    }

    let settled = false;
    let output = null;
    let request = null;
    const cleanupAbort = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const fail = (error) => {
      if (settled) return;
      settled = true;
      cleanupAbort();
      try { output?.destroy(); } catch { /* ignore */ }
      try { if (fs.existsSync(destPath)) fs.unlinkSync(destPath); } catch { /* ignore */ }
      reject(error);
    };
    const onAbort = () => {
      try { request?.destroy(); } catch { /* ignore */ }
      fail(new Error('download cancelled'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });

    const client = useHttps ? https : http;
    try {
      request = client.get(
        parsed,
        { headers: { 'User-Agent': 'MultiX' }, timeout: DOWNLOAD_TIMEOUT_MS },
        (response) => {
          const statusCode = response.statusCode || 0;
          if ([301, 302, 303, 307, 308].includes(statusCode) && response.headers.location) {
            response.resume();
            if (redirects >= MAX_REDIRECTS) {
              fail(new Error('too many redirects'));
              return;
            }
            let next;
            try {
              next = new URL(response.headers.location, parsed).toString();
            } catch {
              fail(new Error('invalid redirect'));
              return;
            }
            settled = true;
            cleanupAbort();
            downloadFile(next, destPath, onProgress, redirects + 1, signal).then(resolve, reject);
            return;
          }
          if (statusCode !== 200) {
            response.resume();
            fail(new Error('download failed'));
            return;
          }

          const total = Number(response.headers['content-length']) || 0;
          let received = 0;
          output = fs.createWriteStream(destPath, { mode: 0o600 });
          output.on('error', fail);
          response.on('error', fail);
          response.on('aborted', () => fail(new Error('download aborted')));
          response.on('data', (chunk) => {
            if (settled) return;
            received += chunk.length;
            let percent;
            if (total > 0) {
              percent = Math.max(0, Math.min(99, Math.floor((received / total) * 100)));
            } else {
              const megabytes = received / (1024 * 1024);
              percent = Math.min(95, Math.floor(95 * (1 - Math.exp(-megabytes / 4))));
            }
            try { onProgress(percent); } catch { /* ignore */ }
          });
          output.on('finish', () => {
            if (settled) return;
            settled = true;
            cleanupAbort();
            try { onProgress(100); } catch { /* ignore */ }
            resolve(destPath);
          });
          response.pipe(output);
        }
      );
    } catch (error) {
      fail(error);
      return;
    }

    request.on('timeout', () => request.destroy(new Error('download timed out')));
    request.on('error', fail);
  });
}

function runCommand(command, args, { timeoutMs = INSTALL_TIMEOUT_MS, windowsHide = true } = {}) {
  return new Promise((resolve) => {
    try {
      execFile(
        command,
        args,
        { timeout: timeoutMs, windowsHide, maxBuffer: 4 * 1024 * 1024 },
        (error, stdout, stderr) => {
          resolve({
            ok: !error,
            code: error && error.code !== undefined ? error.code : 0,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
          });
        }
      );
    } catch (error) {
      resolve({
        ok: false,
        code: error && error.code ? error.code : 'EXEC_FAILED',
        stdout: '',
        stderr: '',
      });
    }
  });
}

function escapePowerShellLiteral(value) {
  return String(value || '').replace(/'/g, "''");
}

async function extractArchive(archivePath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  const isZip = archivePath.toLowerCase().endsWith('.zip');

  if (process.platform === 'win32') {
    if (isZip) {
      const tarResult = await runCommand('tar.exe', ['-xf', archivePath, '-C', destDir], { windowsHide: true });
      if (tarResult.ok) return;
      const script = `Expand-Archive -LiteralPath '${escapePowerShellLiteral(archivePath)}' -DestinationPath '${escapePowerShellLiteral(destDir)}' -Force`;
      const psResult = await runCommand(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true }
      );
      if (!psResult.ok) throw new Error('extraction failed');
      return;
    }
    const result = await runCommand('tar.exe', ['-xzf', archivePath, '-C', destDir], { windowsHide: true });
    if (!result.ok) throw new Error('extraction failed');
    return;
  }

  const result = await runCommand('tar', ['-xzf', archivePath, '-C', destDir], { windowsHide: true });
  if (!result.ok) throw new Error('extraction failed');
}

function findExtractedBinary(root) {
  const preferred = new Set([
    'wireproxy.exe',
    'multix-vpn-engine.exe',
    'wireproxy',
    'multix-vpn-engine',
  ]);
  let fallback = null;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (preferred.has(lower)) return fullPath;
      if (process.platform === 'win32' && lower.endsWith('.exe')) return fullPath;
      if (isExecutableFile(fullPath)) {
        if (!fallback) fallback = fullPath;
        continue;
      }
      if (!fallback) {
        try {
          if (fs.statSync(fullPath).size > 1024 * 1024) fallback = fullPath;
        } catch { /* ignore */ }
      }
    }
  }
  if (process.platform === 'win32' && fallback && !fallback.toLowerCase().endsWith('.exe')) {
    return fallback;
  }
  return fallback;
}

function moveIntoPlace(sourcePath, targetPath) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  try {
    if (fs.existsSync(targetPath)) fs.unlinkSync(targetPath);
  } catch { /* best-effort */ }
  try {
    fs.renameSync(sourcePath, targetPath);
  } catch {
    fs.copyFileSync(sourcePath, targetPath);
    try { fs.unlinkSync(sourcePath); } catch { /* ignore */ }
  }
  if (process.platform !== 'win32') fs.chmodSync(targetPath, 0o755);
}

async function downloadEngineArchive(candidates, binDir, onProgress, signal = null) {
  let lastError = null;
  for (const asset of candidates) {
    if (signal && signal.aborted) throw new Error('download cancelled');
    const isZip = asset.archive.toLowerCase().endsWith('.zip');
    const suffix = `${isZip ? '.zip' : '.tar.gz'}`;
    const tempPath = path.join(
      binDir,
      `.multix-download-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}${suffix}`
    );
    try {
      await downloadFile(asset.url, tempPath, (percent) => {
        try { onProgress(Math.max(0, Math.min(85, Math.round((Number(percent) || 0) * 0.85)))); } catch { /* ignore */ }
      }, 0, signal);
      return { archivePath: tempPath, asset };
    } catch (error) {
      lastError = error;
      try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch { /* ignore */ }
      if (signal && signal.aborted) throw error;
    }
  }
  throw lastError || new Error('download failed');
}

class WarpManager {
  constructor() {
    this.binary = resolveEngineBinary();
    this.host = PROXY_HOST;
    this.port = PROXY_PORT;
    this.status = this.binary ? 'disconnected' : 'not_installed';
    this.progress = 0;
    this.error = null;
    this.initiatedByApp = false;
    this.child = null;
    this._stopping = false;
    this._rotating = false;
    this._lastProcessLog = '';
    this._lastExit = null;
    this.lock = new SerialLock();
    this.emitter = null;
    this.lastReason = null;
    this._generation = 0;
    this._abortController = null;
  }

  setEmitter(fn) {
    this.emitter = typeof fn === 'function' ? fn : null;
  }

  _emit(payload = {}) {
    try {
      const snapshot = this.getStatus();
      this.emitter?.('network:status-changed', {
        kind: 'warp',
        state: snapshot.status,
        ...snapshot,
        ...payload,
      });
    } catch { /* emitter must never break engine state */ }
  }

  _refreshBinary() {
    const resolved = resolveEngineBinary();
    if (resolved) {
      this.binary = resolved;
      if (this.status === 'not_installed') {
        this.status = 'disconnected';
        this.error = null;
      }
      return resolved;
    }
    this.binary = null;
    const busy = this.status === 'connected'
      || this.status === 'connecting'
      || this.status === 'installing'
      || this.status === 'error';
    if (!busy && this.status !== 'not_installed') {
      this.status = 'not_installed';
      this.progress = 0;
      this.error = null;
    }
    return null;
  }

  _setStatus(status, progress = this.progress) {
    const nextProgress = Math.max(0, Math.min(100, Number(progress) || 0));
    const changed = status !== this.status || nextProgress !== this.progress;
    this.status = status;
    this.progress = nextProgress;
    if (status === 'connected') this.progress = 100;
    if (status === 'disconnected' || status === 'not_installed' || status === 'error') this.progress = 0;
    if (changed) this._emit();
  }

  refreshInstallation() {
    this._refreshBinary();
    this._emit();
    return this.getStatus();
  }

  recheck() {
    this._refreshBinary();
    this._emit();
    return this.getStatus();
  }

  getStatus() {
    if (this.binary && !isExecutableFile(this.binary)) {
      this._refreshBinary();
    } else if (!this.binary) {
      this._refreshBinary();
    }
    return {
      status: this.status,
      state: this.status,
      installed: Boolean(this.binary),
      available: Boolean(this.binary),
      host: this.host,
      port: this.port,
      proxyUrl: `socks5://${this.host}:${this.port}`,
      initiatedByApp: this.initiatedByApp,
      progress: this.progress,
      reason: this.lastReason || null,
      error: (this.status === 'error' || this.status === 'not_installed')
        ? sanitizeMessage(this.error || FRIENDLY[this.lastReason] || FRIENDLY.connect_failed)
        : null,
    };
  }

  _fail(reason, message, { code = null } = {}) {
    if (reason === 'cancelled') {
      this.status = 'disconnected';
      this.progress = 0;
      this.lastReason = null;
      this.error = null;
      this.initiatedByApp = false;
      this._emit();
      return {
        success: false,
        ok: false,
        reason: 'cancelled',
        code: 'CANCELLED',
        status: 'disconnected',
        error: null,
        message: null,
        cancelled: true,
      };
    }
    const fallback = FRIENDLY[reason] || FRIENDLY.connect_failed;
    const friendly = sanitizeMessage(message || fallback);
    const missing = reason === 'not_installed' || reason === 'binary_missing';
    this.status = missing ? 'not_installed' : 'error';
    this.progress = 0;
    this.lastReason = reason;
    // Keep the actionable cause even for missing binaries so the UI can show
    // a real root cause instead of a generic retry message.
    this.error = friendly;
    this._emit();
    return {
      success: false,
      ok: false,
      reason,
      code: code || (missing ? 'NOT_INSTALLED' : 'ENGINE_UNAVAILABLE'),
      status: this.status,
      error: friendly,
      message: friendly,
    };
  }

  connect() {
    return this.lock.run(() => {
      // If connect() itself was queued behind an older attempt that has since
      // been cancelled, the generation guard in _connect makes it bail fast.
      return this._connect({ allowInstall: true });
    });
  }

  installAndConnect() {
    return this.lock.run(() => this._installAndConnect());
  }

  installEngine() {
    return this.lock.run(() => this._installAndConnect());
  }

  async _installBinary(signal = null) {
    this._setStatus('installing', 0);
    let binary = resolveEngineBinary();

    if (!binary) {
      const candidates = getEngineAssetCandidates();
      if (!candidates.length) throw new Error('unsupported platform');

      const binDir = engineBinDir();
      fs.mkdirSync(binDir, { recursive: true });

      const { archivePath } = await downloadEngineArchive(candidates, binDir, (percent) => {
        this._setStatus('installing', percent);
      }, signal);
      if (signal && signal.aborted) throw new Error('download cancelled');

      const tempExtractDir = path.join(
        binDir,
        `.multix-extract-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      );
      try {
        this._setStatus('installing', 88);
        await extractArchive(archivePath, tempExtractDir);
        if (signal && signal.aborted) throw new Error('download cancelled');
        this._setStatus('installing', 92);
        const extracted = findExtractedBinary(tempExtractDir);
        if (!extracted) throw new Error('engine binary missing');
        moveIntoPlace(extracted, engineBinaryPath());
      } finally {
        try { if (fs.existsSync(archivePath)) fs.unlinkSync(archivePath); } catch { /* ignore */ }
        try { fs.rmSync(tempExtractDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }

      binary = resolveEngineBinary();
      if (!binary) throw new Error('engine binary not found');
    }

    this.binary = binary;
    this._setStatus('installing', 94);
    if (signal && signal.aborted) throw new Error('download cancelled');
    await ensureRuntimeConfig(null, signal);
    this._setStatus('installing', 100);
    return binary;
  }

  async _installAndConnect() {
    const generation = this._generation;
    const controller = new AbortController();
    this._abortController = controller;
    this.error = null;
    this.lastReason = null;
    this.initiatedByApp = false;

    try {
      await this._installBinary(controller.signal);
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      logDiag(`install/connect failed: ${message}`);
      this.binary = resolveEngineBinary();
      if (/cancel/i.test(message) || this._isCancelled(generation, controller.signal)) {
        return this._fail('cancelled', FRIENDLY.cancelled);
      }
      return this._fail('download_failed', FRIENDLY.setup_failed);
    } finally {
      if (this._abortController === controller) this._abortController = null;
    }

    if (this._isCancelled(generation, null) || controller.signal.aborted) {
      return this._fail('cancelled', FRIENDLY.cancelled);
    }
    return this._connect({ allowInstall: false });
  }

  /**
   * Cancel any in-flight connect/install/probe immediately. Runs outside the
   * serialized lock so UI Disconnect / Switch to Direct is always responsive.
   */
  async cancel() {
    this._generation += 1;
    try { this._abortController?.abort(); } catch { /* ignore */ }
    this._abortController = null;
    this._rotating = false;
    try { await this._stopEngine(); } catch { /* ignore */ }
    this.status = this._refreshBinary() ? 'disconnected' : 'not_installed';
    this.progress = 0;
    this.error = null;
    this.lastReason = null;
    this.initiatedByApp = false;
    this._emit();
    return { success: true, status: this.status, cancelled: true };
  }

  async _spawnEngine(binary) {
    return new Promise((resolve, reject) => {
      let settled = false;
      let spawnError = null;
      let child;
      this._stopping = false;
      this._lastProcessLog = '';
      this._lastExit = null;

      try {
        child = spawn(binary, ['-c', configPath(), '-s'], {
          cwd: path.dirname(binary),
          shell: false,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env },
        });
      } catch (error) {
        logDiag(`spawn threw: ${error && error.message ? error.message : String(error)}`);
        reject(error);
        return;
      }

      const fail = (error) => {
        if (settled) return;
        settled = true;
        reject(error);
      };

      const capture = (stream) => {
        if (!stream) return;
        stream.on('data', (chunk) => {
          const text = String(chunk || '');
          if (!text) return;
          this._lastProcessLog = `${this._lastProcessLog}${text}`.slice(-8192);
          const trimmed = text.trim();
          if (trimmed) logDiag(`engine output: ${trimmed.slice(0, 2000)}`);
        });
        stream.on('error', () => { /* diagnostics stream closed */ });
      };
      capture(child.stdout);
      capture(child.stderr);

      child.once('error', (error) => {
        spawnError = error;
        logDiag(`spawn error: ${error && error.message ? error.message : String(error)}`);
        if (this.child === child) this.child = null;
        fail(error);
      });

      child.once('spawn', () => {
        if (settled) return;
        settled = true;
        this.child = child;
        try { processRegistry.registerChild('multix-vpn-engine', child); } catch { /* best-effort */ }
        resolve(child);
      });

      child.once('exit', (code, signal) => {
        this._lastExit = { code, signal };
        try { processRegistry.unregisterChild(child.pid); } catch { /* best-effort */ }
        if (this.child === child) {
          this.child = null;
          if (!this._stopping && !this._rotating && !spawnError && (this.status === 'connected' || this.status === 'connecting')) {
            logDiag(`engine exited unexpectedly code=${code} signal=${signal || 'none'} output=${this._lastProcessLog.slice(-2000)}`);
            this.status = 'error';
            this.progress = 0;
            this.error = FRIENDLY.handshake_failed;
            this.lastReason = 'handshake_failed';
            this.initiatedByApp = false;
            this._emit();
          }
        }
        if (!settled) fail(spawnError || new Error('engine exited'));
      });
    });
  }

  async _stopEngine() {
    const child = this.child;
    this.child = null;
    this._stopping = true;
    if (child) {
      try { await terminateChild(child); } catch { /* ignore */ }
      // wireproxy releases its local bind address asynchronously on exit;
      // wait so an immediate endpoint retry can bind the same port.
      try {
        await waitForPortFree(this.port, this.host, { retries: 15, delayMs: 100 });
      } catch { /* ignore */ }
    }
    this._stopping = false;
  }

  _isCancelled(generation, signal) {
    return generation !== this._generation || Boolean(signal && signal.aborted);
  }

  async _waitForPortOpen(timeoutMs, signal = null) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (signal && signal.aborted) return false;
      if (!this.child) return false;
      if (await isPortOpen(this.port, this.host, 400)) return true;
      await sleep(Math.min(STATUS_POLL_MS, 150));
    }
    return false;
  }

  /**
   * Verify the local SOCKS5 engine actually egresses through WARP. A listening
   * port is NOT proof: wireproxy binds 127.0.0.1:40000 before the WireGuard
   * handshake completes. We require a real HTTPS request through the SOCKS5
   * proxy to Cloudflare's trace endpoint reporting `warp=on`.
   */
  async _probeEgress(timeoutMs = ENDPOINT_PROBE_WINDOW_MS, signal = null) {
    const startedAt = Date.now();
    let lastError = null;
    while (Date.now() - startedAt < timeoutMs) {
      if (signal && signal.aborted) {
        return { success: false, error: 'cancelled', cancelled: true };
      }
      const remaining = timeoutMs - (Date.now() - startedAt);
      try {
        const result = await probeSocks5Https({
          proxyHost: this.host,
          proxyPort: this.port,
          targetHost: 'cloudflare.com',
          targetPort: 443,
          path: '/cdn-cgi/trace',
          timeoutMs: Math.min(ENDPOINT_PROBE_WINDOW_MS, Math.max(1200, remaining)),
          signal,
        });
        if (result.status !== 200) {
          lastError = `egress probe returned HTTP ${result.status}`;
        } else if (/(^|\n)warp=on(\r?\n|$)/.test(result.body)) {
          return { success: true };
        } else {
          lastError = 'WARP handshake did not complete';
        }
      } catch (err) {
        const message = err && err.message ? err.message : 'egress probe failed';
        if (/cancel/i.test(message) || (signal && signal.aborted)) {
          return { success: false, error: 'cancelled', cancelled: true };
        }
        lastError = message;
      }
      await sleep(250);
    }
    return { success: false, error: lastError || 'egress probe timed out' };
  }

  _markConnected(endpoint = null) {
    if (endpoint) cacheWorkingEndpoint(endpoint);
    this.status = 'connected';
    this.progress = 100;
    this.error = null;
    this.lastReason = null;
    this._emit();
    return {
      success: true,
      status: 'connected',
      proxyUrl: `socks5://${this.host}:${this.port}`,
    };
  }

  async _connect({ allowInstall = true } = {}) {
    const generation = this._generation;
    const controller = new AbortController();
    this._abortController = controller;
    const { signal } = controller;
    this.lastReason = null;

    const binary = this._refreshBinary();
    if (!binary) {
      if (allowInstall) return this._installAndConnect();
      return this._fail('binary_missing', FRIENDLY.binary_missing);
    }

    if (this.status === 'connected' && this.child) {
      const open = await isPortOpen(this.port, this.host, 600);
      if (open) {
        const probe = await this._probeEgress(Math.min(ENDPOINT_PROBE_WINDOW_MS, 4000), signal);
        if (probe.success) {
          return { success: true, status: 'connected', proxyUrl: `socks5://${this.host}:${this.port}` };
        }
        logDiag(`cached engine failed egress probe: ${probe.error || 'unknown'}`);
      }
    }

    this.status = 'connecting';
    this.progress = 0;
    this.error = null;
    this._emit();

    const overallDeadline = Date.now() + CONNECT_TOTAL_TIMEOUT_MS;
    let lastError = null;
    let lastReason = 'handshake_failed';
    try {
      await this._stopEngine();
      if (this._isCancelled(generation, signal)) return this._fail('cancelled', FRIENDLY.cancelled);

      let credentials;
      try {
        credentials = await ensureCredentials(signal);
      } catch (err) {
        const message = err && err.message ? err.message : 'registration failed';
        if (/cancel/i.test(message) || this._isCancelled(generation, signal)) {
          return this._fail('cancelled', FRIENDLY.cancelled);
        }
        logDiag(`registration failed: ${sanitizeMessage(message)}`);
        return this._fail('registration_blocked', FRIENDLY.registration_blocked);
      }
      if (this._isCancelled(generation, signal)) return this._fail('cancelled', FRIENDLY.cancelled);

      const endpoints = buildEndpointCandidates(credentials.endpoint);

      this._rotating = true;
      try {
        for (const endpoint of endpoints) {
          if (this._isCancelled(generation, signal)) {
            await this._stopEngine();
            this.initiatedByApp = false;
            return this._fail('cancelled', FRIENDLY.cancelled);
          }
          if (Date.now() >= overallDeadline) {
            lastReason = 'handshake_failed';
            lastError = 'connect deadline reached';
            break;
          }

          await this._stopEngine();
          const portFree = await waitForPortFree(this.port, this.host, { retries: 8, delayMs: 100 });
          if (!portFree) {
            // Something is already listening (perhaps a healthy engine left by
            // a previous session). Verify it before treating this as a conflict.
            const existing = await this._probeEgress(Math.min(ENDPOINT_PROBE_WINDOW_MS, 3500), signal);
            if (existing.success) {
              this.initiatedByApp = false;
              return this._markConnected(endpoint);
            }
            lastError = `local SOCKS port ${this.port} is already in use`;
            lastReason = 'port_conflict';
            break;
          }

          generateRuntimeConfig(credentials, endpoint);
          try {
            await this._spawnEngine(binary);
          } catch (err) {
            logDiag(`spawn failed for ${endpoint}: ${err && err.message ? err.message : String(err)}`);
            lastError = 'engine failed to start';
            continue;
          }
          this.initiatedByApp = true;

          const portOpen = await this._waitForPortOpen(
            Math.min(PORT_OPEN_TIMEOUT_MS, Math.max(500, overallDeadline - Date.now())),
            signal
          );
          if (this._isCancelled(generation, signal)) {
            await this._stopEngine();
            this.initiatedByApp = false;
            return this._fail('cancelled', FRIENDLY.cancelled);
          }
          if (!portOpen) {
            logDiag(`local SOCKS port did not open for ${endpoint}; exit=${JSON.stringify(this._lastExit)} output=${this._lastProcessLog.slice(-2000)}`);
            await this._stopEngine();
            this.initiatedByApp = false;
            lastError = 'local SOCKS port did not open';
            if (Date.now() >= overallDeadline) break;
            continue;
          }

          const probeWindow = Math.min(
            ENDPOINT_PROBE_WINDOW_MS,
            Math.max(800, overallDeadline - Date.now())
          );
          const probe = await this._probeEgress(probeWindow, signal);
          if (this._isCancelled(generation, signal)) {
            await this._stopEngine();
            this.initiatedByApp = false;
            return this._fail('cancelled', FRIENDLY.cancelled);
          }
          if (probe.success) {
            return this._markConnected(endpoint);
          }

          lastError = probe.error || 'WARP handshake did not complete';
          logDiag(`egress probe failed for ${endpoint}: ${lastError}`);
          await this._stopEngine();
          this.initiatedByApp = false;
          if (Date.now() >= overallDeadline) break;
        }
      } finally {
        this._rotating = false;
      }

      await this._stopEngine();
      this.initiatedByApp = false;

      if (this._isCancelled(generation, signal)) {
        return this._fail('cancelled', FRIENDLY.cancelled);
      }

      if (lastError) {
        try { console.warn('[warpManager] connect failed:', sanitizeMessage(lastError)); } catch { /* ignore */ }
      }
      if (lastReason === 'port_conflict' || /port .* in use/i.test(String(lastError || ''))) {
        return this._fail('port_conflict', FRIENDLY.port_conflict);
      }
      return this._fail(
        'handshake_failed',
        FRIENDLY.handshake_failed
      );
    } catch (err) {
      logDiag(`connect failed: ${err && err.message ? err.message : String(err)}`);
      this._rotating = false;
      await this._stopEngine();
      this.initiatedByApp = false;
      if (this._isCancelled(generation, signal)) {
        return this._fail('cancelled', FRIENDLY.cancelled);
      }
      return this._fail('handshake_failed', FRIENDLY.handshake_failed);
    } finally {
      if (this._abortController === controller) this._abortController = null;
    }
  }

  async _disconnectRaw() {
    await this._stopEngine();
    const binary = resolveEngineBinary();
    this.binary = binary;
    this.status = binary ? 'disconnected' : 'not_installed';
    this.progress = 0;
    this.error = null;
    this.initiatedByApp = false;
    this._emit();
    return { success: true, status: this.status };
  }

  async disconnect() {
    // Cancel any in-flight connect/probe/download immediately (outside the
    // lock) so Disconnect stays instant even mid-handshake.
    const resetError =
      this.status === 'error' || this.status === 'connecting' || this.status === 'installing';
    this._generation += 1;
    try { this._abortController?.abort(); } catch { /* ignore */ }
    if (!this.initiatedByApp && !this.child && !resetError) {
      return { success: true, skipped: true, status: this.status };
    }
    return this.lock.run(async () => {
      if (!this.initiatedByApp && !this.child && this.status === 'disconnected') {
        return { success: true, skipped: true, status: this.status };
      }
      return this._disconnectRaw();
    });
  }

  /** Called during app quit; aborts in-flight work and stops any spawned engine. */
  async shutdown() {
    this._generation += 1;
    try { this._abortController?.abort(); } catch { /* ignore */ }
    this._abortController = null;
    this._rotating = false;
    return this.lock.run(async () => {
      const busy = this.status === 'connecting' || this.status === 'installing' || this.status === 'error';
      if (!this.initiatedByApp && !this.child && !busy) {
        this.status = this._refreshBinary() ? 'disconnected' : 'not_installed';
        this.progress = 0;
        this.error = null;
        this.lastReason = null;
        this.initiatedByApp = false;
        this._emit();
        return { success: true, status: this.status };
      }
      return this._disconnectRaw();
    });
  }

  /** Synchronous last-resort kill used on will-quit / SIGINT / SIGTERM. */
  killSync() {
    this._generation += 1;
    try { this._abortController?.abort(); } catch { /* ignore */ }
    this._abortController = null;
    this._rotating = false;
    const child = this.child;
    this.child = null;
    this._stopping = true;
    if (child) {
      try { killChildSync(child); } catch { /* ignore */ }
      try { if (child.pid) processRegistry.unregisterChild(child.pid); } catch { /* ignore */ }
    }
    this.status = this._refreshBinary() ? 'disconnected' : 'not_installed';
    this.progress = 0;
    this.error = null;
    this.lastReason = null;
    this.initiatedByApp = false;
    this._stopping = false;
  }
}

const warpManager = new WarpManager();

module.exports = {
  warpManager,
  WarpManager,
  PROXY_HOST,
  PROXY_PORT,
  resolveEngineBinary,
  resolveWarpBinary: resolveEngineBinary,
  getEngineBaseUrl,
  getEngineAssetCandidates,
  platformTarget,
  generateWireGuardKeyPair,
  ensureRuntimeConfig,
  sanitizeMessage,
  FRIENDLY,
};
