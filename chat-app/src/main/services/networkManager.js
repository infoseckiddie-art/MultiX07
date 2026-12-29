/* =============================================================
   main/services/networkManager.js
   Unified 5-mode per-account network routing.

   Modes:
     - direct      : no proxy; WebRTC default
     - multix_vpn  : Pro-only, local SOCKS5 proxy (MultiX VPN engine)
     - access_key  : sing-box local SOCKS5 proxy (ss/vless/vmess/trojan)
     - tor         : local Tor SOCKS5 proxy
     - custom      : HTTP / HTTPS / SOCKS5 proxy with optional auth

   - global default mode + per-account overrides ("inherit" or explicit)
   - routing applied per Electron session partition
   - fail-closed: proxied modes never silently fall back to direct
   - strict Pro-only guard for multix_vpn in both IPC and engine layer
   - Pro -> Basic downgrade resets multix_vpn settings to direct
   - centralized proxy-auth resolution per partition
 ============================================================= */

const { app, session, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { SerialLock, getAvailablePort, isPortOpen, terminateChild, killChildSync, redact } = require('./processUtils');
const { torManager } = require('./torManager');
const { warpManager } = require('./warpManager');
const { parseAccessKey, buildSingBoxConfig, redactKeyProfile } = require('./accessKey');
const processRegistry = require('./processRegistry');
const sessionStore = require('./sessionStore');
const config = require('../config');

const MODES = ['direct', 'multix_vpn', 'access_key', 'tor', 'custom'];
const ACCOUNT_MODES = ['inherit', ...MODES];
const ROUTING_SCOPES = ['proxy-platforms', 'all'];
const CUSTOM_PROTOCOLS = ['http', 'https', 'socks5'];
const PRO_REQUIRED_MESSAGE = 'MultiX VPN is available exclusively on the Pro plan.';
const SETUP_FAILED_MESSAGE = 'Unable to set up MultiX VPN right now. Please check your connection and try again.';
// Chromium only understands the `socks5` scheme (not `socks5h`). Pointing at a
// closed loopback port makes the session fail closed instead of falling back
// to a direct connection.
const FAIL_CLOSED_PROXY_RULES = 'socks5://127.0.0.1:1';
const HEX_LOCK_TIMEOUT = 5000;

const KEYS_PREF = 'network.keys';
const ACTIVE_KEY_PREF = 'network.activeKeyId';
const SCOPE_PREF = 'network.routingScope';
const SINGBOX_DIR = 'sing-box';
const SINGBOX_NAME = process.platform === 'win32' ? 'sing-box.exe' : 'sing-box';
const SINGBOX_RELEASE_API = 'https://api.github.com/repos/SagerNet/sing-box/releases/latest';
const KNOWN_PLATFORMS = ['telegram', 'whatsapp', 'gmail', 'facebook', 'messenger', 'instagram', 'tiktok', 'discord'];
const PROXY_PLATFORMS = (config.PROXY_PLATFORMS || ['whatsapp', 'facebook', 'messenger', 'instagram']).slice();

function singBoxPlatformDir() {
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64';
  switch (process.platform) {
    case 'win32': return `win32-${arch}`;
    case 'darwin': return `darwin-${arch}`;
    case 'linux': return `linux-${arch}`;
    default: return `linux-${arch}`;
  }
}

function singBoxBundledPath() {
  const root = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources');
  return path.join(root, SINGBOX_DIR, singBoxPlatformDir(), SINGBOX_NAME);
}

function singBoxUserDataPath() {
  return path.join(app.getPath('userData'), 'bin', SINGBOX_NAME);
}

function isExecutableFile(candidate) {
  try {
    if (!candidate || !fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findSingBoxBinary(dir, depth = 0) {
  if (!dir || depth > 4) return null;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isFile() && (entry.name === SINGBOX_NAME || entry.name === 'sing-box' || entry.name === 'sing-box.exe')) {
      return fullPath;
    }
    if (entry.isDirectory()) {
      const found = findSingBoxBinary(fullPath, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function singBoxReleaseTarget() {
  const osName = process.platform === 'win32' ? 'windows' : (process.platform === 'darwin' ? 'darwin' : 'linux');
  const arch = process.arch === 'arm64' ? 'arm64' : 'amd64';
  const ext = process.platform === 'win32' ? '.zip' : '.tar.gz';
  return { osName, arch, ext };
}

async function fetchBuffer(url, timeoutMs = 180000, externalSignal = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onExternalAbort = () => {
    try { controller.abort(); } catch { /* ignore */ }
  };
  if (externalSignal) {
    if (externalSignal.aborted) onExternalAbort();
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  try {
    const response = await fetch(url, {
      headers: { 'User-Agent': 'MultiX' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return Buffer.from(await response.arrayBuffer());
  } finally {
    clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  }
}

async function resolveSingBoxAsset(signal = null) {
  const override = String(process.env.MULTIX_SINGBOX_URL || '').trim();
  if (override) {
    const name = path.basename(new URL(override).pathname) || `${SINGBOX_NAME}.archive`;
    return { url: override, name };
  }
  const payload = JSON.parse((await fetchBuffer(SINGBOX_RELEASE_API, 30000, signal)).toString('utf8'));
  const assets = Array.isArray(payload && payload.assets) ? payload.assets : [];
  const target = singBoxReleaseTarget();
  const match = assets.find((asset) => {
    const name = String(asset && asset.name || '').toLowerCase();
    const url = String(asset && asset.browser_download_url || '');
    if (!url) return false;
    const matchesPlatform = name.includes(`-${target.osName}-${target.arch}`)
      || name.includes(`_${target.osName}_${target.arch}`);
    return matchesPlatform && (name.endsWith(target.ext) || name.endsWith('.tar.gz') || name.endsWith('.zip'));
  });
  if (!match) throw new Error('No compatible sing-box release asset found');
  return { url: match.browser_download_url, name: match.name };
}

async function downloadSingBoxBinary(signal = null) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'multix-singbox-'));
  try {
    if (signal && signal.aborted) throw new Error('download cancelled');
    const asset = await resolveSingBoxAsset(signal);
    if (signal && signal.aborted) throw new Error('download cancelled');
    const archivePath = path.join(tempDir, asset.name || `${SINGBOX_NAME}.archive`);
    const data = await fetchBuffer(asset.url, 180000, signal);
    if (signal && signal.aborted) throw new Error('download cancelled');
    fs.writeFileSync(archivePath, data);

    let sourcePath = archivePath;
    const isArchive = /\.(tar\.gz|tgz|zip)$/i.test(asset.name || asset.url);
    if (isArchive) {
      const extractDir = path.join(tempDir, 'extracted');
      fs.mkdirSync(extractDir, { recursive: true });
      const { spawnSync } = require('node:child_process');
      const extracted = spawnSync('tar', ['-xf', archivePath, '-C', extractDir], {
        windowsHide: true,
        stdio: 'ignore',
        timeout: 60000,
      });
      if (signal && signal.aborted) throw new Error('download cancelled');
      if (extracted.error || extracted.status !== 0) throw new Error('Failed to extract sing-box archive');
      sourcePath = findSingBoxBinary(extractDir);
      if (!sourcePath) throw new Error('sing-box binary not found in archive');
    }

    const destPath = singBoxUserDataPath();
    fs.mkdirSync(path.dirname(destPath), { recursive: true, mode: 0o755 });
    const tmpDest = `${destPath}.tmp`;
    fs.copyFileSync(sourcePath, tmpDest);
    if (process.platform !== 'win32') {
      try { fs.chmodSync(tmpDest, 0o755); } catch { /* ignore */ }
    }
    try { fs.rmSync(destPath, { force: true }); } catch { /* ignore */ }
    fs.renameSync(tmpDest, destPath);
    return destPath;
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

async function resolveSingBoxBinary(signal = null) {
  const override = process.env.MULTIX_SINGBOX_BINARY;
  if (override && isExecutableFile(override)) return { path: override, source: 'override' };

  const bundled = singBoxBundledPath();
  if (isExecutableFile(bundled)) return { path: bundled, source: 'bundled' };

  const userDataBinary = singBoxUserDataPath();
  if (isExecutableFile(userDataBinary)) return { path: userDataBinary, source: 'userData' };

  const candidate = process.platform === 'win32' ? 'sing-box.exe' : 'sing-box';
  try {
    const { spawnSync } = require('node:child_process');
    const probe = spawnSync(candidate, ['version'], { windowsHide: true, stdio: 'ignore', timeout: 4000 });
    if (!probe.error && (probe.status === 0 || probe.status === null)) {
      return { path: candidate, source: 'system' };
    }
  } catch { /* ignore */ }

  try {
    const downloaded = await downloadSingBoxBinary(signal);
    if (downloaded && isExecutableFile(downloaded)) return { path: downloaded, source: 'downloaded' };
  } catch (err) {
    if (signal && signal.aborted) return { path: null, source: 'cancelled' };
    console.warn('[networkManager] sing-box auto-download failed:', err && err.message ? err.message : 'unknown error');
  }
  return { path: null, source: 'missing' };
}

function normalizePlanToken(value) {
  return String(value || '').trim().toLowerCase();
}

function isProPlanUser(user) {
  if (!user || typeof user !== 'object') return false;
  if (user.subscriptionExpiresAt) {
    const expiresAt = Date.parse(user.subscriptionExpiresAt);
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) return false;
  }
  return [user.plan, user.planSlug, user.subscriptionPlan]
    .map(normalizePlanToken)
    .some((value) => value === 'pro' || value === 'pro plan' || value.startsWith('pro ') || value.endsWith(' pro') || value.includes('pro plan'));
}

function proRequiredResult() {
  return {
    ok: false,
    success: false,
    code: 'PRO_REQUIRED',
    message: PRO_REQUIRED_MESSAGE,
    error: PRO_REQUIRED_MESSAGE,
  };
}

function inferPlatformFromPartition(partitionName, registered) {
  if (registered && registered.size) {
    const known = registered.get(partitionName);
    if (known) return known;
  }
  const source = String(partitionName || '').toLowerCase();
  for (const platform of KNOWN_PLATFORMS) {
    if (source.includes(platform)) return platform;
  }
  return null;
}

class NetworkManager {
  constructor() {
    this.globalMode = 'direct';
    this.mode = 'direct';
    this.routingScope = 'proxy-platforms';
    this.lock = new SerialLock();

    this.torManager = torManager;
    this.warpManager = warpManager;

    this.registeredPartitions = new Map(); // partitionName -> platform|null
    this.partitionAccounts = new Map();    // partitionName -> accountId
    this.accountPartitions = new Map();    // accountId -> partitionName
    this.appliedProxy = new Map();         // partitionName -> last proxy signature
    this._failClosedPartitions = new Set();

    this.singBoxChild = null;
    this.singBoxPort = null;
    this.singBoxConfigPath = null;
    this.singBoxStatus = 'stopped';
    this.singBoxError = null;
    this.singBoxKeyId = null;
    this.activeKeyId = null;

    this.globalCustomProxy = null;
    this.accountOverrides = {}; // accountId -> { mode, partitionName, customProxy }

    this.exitIp = null;
    this.country = null;
    this.latencyMs = null;
    this.checking = false;
    this.error = null;

    this._probeSession = null;
    this._probeAuth = null;
    this._emitter = null;

    // Background engine bootstrap state (window must never wait on engines).
    this.enginesStarting = true;
    this.enginesReady = false;
    this._initPromise = null;
    this._backgroundPromise = null;
    this._testAbort = null;
    this._singBoxCancelToken = 0;
    this._singBoxAbort = null;

    // Keep engine events flowing to the renderer.
    this.torManager.setEmitter(() => this._broadcast());
    this.warpManager.setEmitter(() => this._broadcast());
  }

  /* ---------------- events ---------------- */
  setEmitter(fn) { this._emitter = typeof fn === 'function' ? fn : null; }

  _broadcast(patch = {}) {
    const snapshot = { ...this.getState(), ...patch };
    try { this._emitter?.('network:status-changed', snapshot); } catch { /* ignore */ }
    this._sendToWindows('network:status-changed', snapshot);
  }

  _sendToWindows(channel, payload) {
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
      }
    } catch { /* ignore */ }
  }

  /* ---------------- plan ---------------- */
  isPro() {
    try {
      return isProPlanUser(sessionStore.getUser());
    } catch {
      return false;
    }
  }

  _enforcePlanDowngrade() {
    const isPro = this.isPro();
    const globalIsWarp = this.globalMode === 'multix_vpn';
    const overrideIds = Object.entries(this.accountOverrides)
      .filter(([, overrideValue]) => overrideValue && overrideValue.mode === 'multix_vpn')
      .map(([accountId]) => accountId);

    if (isPro || (!globalIsWarp && overrideIds.length === 0)) {
      return { changed: false, notice: null };
    }

    if (globalIsWarp) {
      this.globalMode = 'direct';
      this.mode = 'direct';
    }
    for (const accountId of overrideIds) {
      if (this.accountOverrides[accountId]) {
        this.accountOverrides[accountId].mode = 'direct';
      }
    }
    this._persistSettings();

    const notice = {
      type: 'pro_downgraded',
      message: 'MultiX VPN was switched to Direct because your Pro plan ended.',
    };
    return { changed: true, notice };
  }

  syncPlanGuard() {
    return this.lock.run(async () => {
      const result = this._enforcePlanDowngrade();
      if (!result.changed) return { success: true, changed: false };

      if (this.warpManager.getStatus().initiatedByApp) {
        try { await this.warpManager.disconnect(); } catch { /* ignore */ }
      }
      await this._syncEngines();
      await this.applyToAllPartitions();
      this._broadcast({ notice: result.notice });
      this._sendToWindows('network:pro-downgrade', result.notice);
      return { success: true, changed: true, notice: result.notice };
    });
  }

  /* ---------------- state ---------------- */
  getState() {
    const active = this.globalMode !== 'direct';
    return {
      mode: this.globalMode,
      globalMode: this.globalMode,
      routingScope: this.routingScope,
      routeAllPlatforms: this.routingScope === 'all',
      tor: this.torManager.getStatus(),
      warp: this.warpManager.getStatus(),
      key: {
        activeKeyId: this.activeKeyId,
        singBoxStatus: this.singBoxStatus,
        singBoxError: this.singBoxError,
        singBoxPort: this.singBoxPort,
        proxyRules: this.singBoxPort ? `socks5://127.0.0.1:${this.singBoxPort}` : null,
      },
      custom: this.globalCustomProxy ? this._sanitizeCustom(this.globalCustomProxy) : null,
      accountOverrides: this._sanitizeAccountOverrides(),
      exitIp: active ? this.exitIp : null,
      country: active ? this.country : null,
      latencyMs: active ? this.latencyMs : null,
      checking: this.checking,
      error: this.error,
      failClosed: this._failClosedPartitions.size > 0,
      failClosedPartitions: Array.from(this._failClosedPartitions),
      isPro: this.isPro(),
      partitions: Array.from(this.registeredPartitions.keys()),
      enginesStarting: this.enginesStarting,
      enginesReady: this.enginesReady,
      status: 'ready',
    };
  }

  getStatus() { return this.getState(); }

  _sanitizeCustom(proxyConfig) {
    if (!proxyConfig) return null;
    return {
      protocol: proxyConfig.protocol,
      host: proxyConfig.host,
      port: proxyConfig.port,
      username: proxyConfig.username || '',
      hasPassword: Boolean(proxyConfig.password),
    };
  }

  _sanitizeAccountOverrides() {
    const out = {};
    for (const [accountId, overrideValue] of Object.entries(this.accountOverrides)) {
      if (!overrideValue) continue;
      out[accountId] = {
        mode: overrideValue.mode || 'inherit',
        partitionName: overrideValue.partitionName || null,
        custom: overrideValue.customProxy ? this._sanitizeCustom(overrideValue.customProxy) : null,
      };
    }
    return out;
  }

  _resetStats() {
    this.exitIp = null;
    this.country = null;
    this.latencyMs = null;
    this.checking = false;
    this.error = null;
  }

  /* ---------------- settings persistence ---------------- */
  _loadSettings() {
    const settings = sessionStore.getNetworkSettings();
    this.globalMode = MODES.includes(settings.globalMode) ? settings.globalMode : 'direct';
    this.mode = this.globalMode;
    this.routingScope = ROUTING_SCOPES.includes(settings.routingScope) ? settings.routingScope : 'proxy-platforms';
    try { this.activeKeyId = sessionStore.getPref(ACTIVE_KEY_PREF, null); } catch { this.activeKeyId = null; }
    this.globalCustomProxy = settings.globalCustomProxy
      ? this._normalizeStoredCustom(settings.globalCustomProxy)
      : null;
    this.accountOverrides = {};
    this.accountPartitions.clear();
    this.partitionAccounts.clear();
    for (const [accountId, raw] of Object.entries(settings.accountOverrides || {})) {
      if (!raw) continue;
      const mode = ACCOUNT_MODES.includes(raw.mode) ? raw.mode : 'inherit';
      const customProxy = raw.customProxy ? this._normalizeStoredCustom(raw.customProxy) : null;
      const partitionName = raw.partitionName || null;
      this.accountOverrides[accountId] = { mode, partitionName, customProxy };
      if (partitionName) {
        this.accountPartitions.set(accountId, partitionName);
        this.partitionAccounts.set(partitionName, accountId);
      }
    }
  }

  _persistSettings() {
    sessionStore.setNetworkSettings({
      globalMode: this.globalMode,
      routingScope: this.routingScope,
      globalCustomProxy: this.globalCustomProxy,
      accountOverrides: this.accountOverrides,
    });
  }

  /**
   * Force persisted routing back to Direct on quit/startup. Credentials
   * (globalCustomProxy, per-account customProxy, Access Key profiles) are
   * kept intact; only active proxy modes are deactivated so no VPN/Tor
   * engine is auto-started or reconnected on the next launch.
   */
  _resetPersistedNetworkModesToDirect() {
    let changed = false;
    if (this.globalMode !== 'direct') changed = true;
    this.globalMode = 'direct';
    this.mode = 'direct';
    for (const overrideValue of Object.values(this.accountOverrides || {})) {
      if (!overrideValue) continue;
      if (overrideValue.mode !== 'inherit' && overrideValue.mode !== 'direct') {
        overrideValue.mode = 'direct';
        changed = true;
      }
    }
    if (changed) {
      try { this._persistSettings(); } catch { /* ignore */ }
    }
    return changed;
  }

  /* ---------------- partitions ---------------- */
  registerPartition(partitionName, platform = null, accountId = null) {
    if (!partitionName || typeof partitionName !== 'string') return;
    if (partitionName.startsWith('temp:')) return;
    const inferred = platform
      || this.registeredPartitions.get(partitionName)
      || inferPlatformFromPartition(partitionName, this.registeredPartitions);
    this.registeredPartitions.set(partitionName, inferred);

    if (accountId) {
      this.accountPartitions.set(accountId, partitionName);
      this.partitionAccounts.set(partitionName, accountId);
      const overrideValue = this.accountOverrides[accountId];
      if (overrideValue && !overrideValue.partitionName) {
        overrideValue.partitionName = partitionName;
        this._persistSettings();
      }
    }
  }

  unregisterPartition(partitionName) {
    this.registeredPartitions.delete(partitionName);
    this.appliedProxy.delete(partitionName);
    this._failClosedPartitions.delete(partitionName);
    const accountId = this.partitionAccounts.get(partitionName);
    if (accountId) {
      this.partitionAccounts.delete(partitionName);
      if (this.accountPartitions.get(accountId) === partitionName) {
        this.accountPartitions.delete(accountId);
      }
    }
  }

  _allSessions() {
    const names = new Set(['__default__']);
    for (const name of this.registeredPartitions.keys()) names.add(name);
    return Array.from(names);
  }

  _sessionFor(name) {
    return name === '__default__' ? session.defaultSession : session.fromPartition(name);
  }

  _storageBaseForSession(sess) {
    let storagePath = null;
    try {
      storagePath = sess.storagePath
        || (typeof sess.getStoragePath === 'function' ? sess.getStoragePath() : null);
    } catch { /* ignore */ }
    if (!storagePath) return null;
    return path.basename(String(storagePath)) || null;
  }

  _partitionNameForSession(sess) {
    if (!sess) return null;
    if (sess === session.defaultSession) return '__default__';
    for (const name of this.registeredPartitions.keys()) {
      try {
        if (session.fromPartition(name) === sess) return name;
      } catch { /* ignore */ }
    }
    const base = this._storageBaseForSession(sess);
    if (!base) return null;
    for (const name of this.registeredPartitions.keys()) {
      if (name === base || name.replace(/^persist:/, '') === base) return name;
    }
    return null;
  }

  _findOverrideByPartition(partitionName) {
    for (const [accountId, overrideValue] of Object.entries(this.accountOverrides)) {
      if (overrideValue && overrideValue.partitionName === partitionName) {
        return { accountId, override: overrideValue };
      }
    }
    return null;
  }

  _accountOverrideForPartition(partitionName) {
    const accountId = this.partitionAccounts.get(partitionName);
    if (accountId && this.accountOverrides[accountId]) return this.accountOverrides[accountId];
    return this._findOverrideByPartition(partitionName)?.override || null;
  }

  _platformForPartition(partitionName) {
    return this.registeredPartitions.get(partitionName)
      || inferPlatformFromPartition(partitionName, this.registeredPartitions);
  }

  _isRouted(partitionName) {
    if (partitionName === '__default__' || partitionName.startsWith('temp:')) return false;
    const overrideValue = this._accountOverrideForPartition(partitionName);
    if (overrideValue && overrideValue.mode && overrideValue.mode !== 'inherit') return true;
    if (this.routingScope === 'all') return true;
    const platform = this._platformForPartition(partitionName);
    if (!platform) return false;
    return PROXY_PLATFORMS.includes(platform);
  }

  _effectiveMode(partitionName) {
    if (partitionName === '__default__' || partitionName.startsWith('temp:')) return 'direct';
    const overrideValue = this._accountOverrideForPartition(partitionName);
    if (overrideValue && overrideValue.mode && overrideValue.mode !== 'inherit') {
      return overrideValue.mode;
    }
    if (!this._isRouted(partitionName)) return 'direct';
    return this.globalMode;
  }

  _customProxyForPartition(partitionName) {
    const overrideValue = this._accountOverrideForPartition(partitionName);
    if (overrideValue && overrideValue.mode === 'custom' && overrideValue.customProxy) {
      return overrideValue.customProxy;
    }
    return this.globalCustomProxy;
  }

  /* ---------------- custom proxy validation ---------------- */
  _normalizeStoredCustom(input) {
    if (!input || typeof input !== 'object') return null;
    const protocol = CUSTOM_PROTOCOLS.includes(input.protocol) ? input.protocol : 'socks5';
    const host = String(input.host || '').trim();
    const port = Number(input.port);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) return null;
    return {
      protocol,
      host,
      port,
      username: String(input.username || ''),
      password: String(input.password || ''),
    };
  }

  _mergeCustomProxy(prev, input) {
    const source = input && typeof input === 'object' ? input : {};
    const base = prev && typeof prev === 'object' ? prev : {};
    const protocol = source.protocol !== undefined ? source.protocol : (base.protocol || 'socks5');
    const host = source.host !== undefined ? String(source.host || '').trim() : String(base.host || '').trim();
    const port = source.port !== undefined ? Number(source.port) : Number(base.port);
    const username = source.username !== undefined ? String(source.username || '') : String(base.username || '');
    const password = source.password !== undefined ? String(source.password || '') : String(base.password || '');
    return { protocol, host, port, username, password };
  }

  _validateCustomProxy(input) {
    if (!input || typeof input !== 'object') return null;
    const protocol = CUSTOM_PROTOCOLS.includes(input.protocol) ? input.protocol : 'socks5';
    const host = String(input.host || '').trim();
    const port = Number(input.port);
    if (!host || /[\s/]/.test(host)) return null;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return {
      protocol,
      host,
      port,
      username: String(input.username || ''),
      password: String(input.password || ''),
    };
  }

  _proxyRulesForCustom(customProxy) {
    if (customProxy.protocol === 'socks5') return `socks5://${customProxy.host}:${customProxy.port}`;
    if (customProxy.protocol === 'https') return `https://${customProxy.host}:${customProxy.port}`;
    return `http://${customProxy.host}:${customProxy.port}`;
  }

  /* ---------------- proxy resolution ---------------- */
  _directResolution() {
    return {
      mode: 'direct',
      config: { mode: 'direct' },
      webrtcPolicy: 'default',
      failClosed: false,
    };
  }

  _failClosedResolution() {
    return {
      mode: 'fail_closed',
      config: { mode: 'fixed_servers', proxyRules: FAIL_CLOSED_PROXY_RULES },
      webrtcPolicy: 'disable_non_proxied_udp',
      failClosed: true,
    };
  }

  _resolveModeConfig(mode, customProxy) {
    if (mode === 'direct') return this._directResolution();

    if (mode === 'multix_vpn') {
      if (!this.isPro()) return this._failClosedResolution();
      const warp = this.warpManager.getStatus();
      if (warp.status !== 'connected' || !warp.installed) return this._failClosedResolution();
      const proxyRules = `socks5://${warp.host}:${warp.port}`;
      return {
        mode,
        config: { mode: 'fixed_servers', proxyRules },
        webrtcPolicy: 'disable_non_proxied_udp',
        failClosed: false,
      };
    }

    if (mode === 'access_key') {
      if (this.singBoxStatus !== 'running' || !this.singBoxPort) return this._failClosedResolution();
      const proxyRules = `socks5://127.0.0.1:${this.singBoxPort}`;
      return {
        mode,
        config: { mode: 'fixed_servers', proxyRules },
        webrtcPolicy: 'disable_non_proxied_udp',
        failClosed: false,
      };
    }

    if (mode === 'tor') {
      const tor = this.torManager.getStatus();
      if (tor.status !== 'running' || !tor.torPort) return this._failClosedResolution();
      const proxyRules = `socks5://127.0.0.1:${tor.torPort}`;
      return {
        mode,
        config: { mode: 'fixed_servers', proxyRules },
        webrtcPolicy: 'disable_non_proxied_udp',
        failClosed: false,
      };
    }

    if (mode === 'custom') {
      const valid = this._validateCustomProxy(customProxy);
      if (!valid) return this._failClosedResolution();
      return {
        mode,
        config: { mode: 'fixed_servers', proxyRules: this._proxyRulesForCustom(valid) },
        webrtcPolicy: 'disable_non_proxied_udp',
        failClosed: false,
      };
    }

    return this._directResolution();
  }

  _proxyResolutionFor(partitionName) {
    if (partitionName === '__default__' || partitionName.startsWith('temp:')) {
      return this._directResolution();
    }
    const mode = this._effectiveMode(partitionName);
    const customProxy = mode === 'custom' ? this._customProxyForPartition(partitionName) : null;
    return this._resolveModeConfig(mode, customProxy);
  }

  _proxySignature(resolution) {
    return JSON.stringify({
      mode: resolution.config.mode || 'direct',
      proxyRules: resolution.config.proxyRules || '',
      webrtcPolicy: resolution.webrtcPolicy || '',
    });
  }

  /**
   * Apply proxy + WebRTC policy only when the effective configuration changed.
   */
  async applyToSession(sess, partitionName = '__default__') {
    if (!sess) return false;
    const resolution = this._proxyResolutionFor(partitionName);
    if (resolution.failClosed) this._failClosedPartitions.add(partitionName);
    else this._failClosedPartitions.delete(partitionName);

    const signature = this._proxySignature(resolution);
    if (this.appliedProxy.get(partitionName) === signature) return false;

    try {
      await sess.setProxy(resolution.config);
      // Drop any sockets opened under the previous route (Direct/HTTP2/QUIC)
      // immediately so they cannot keep bypassing the newly applied proxy.
      try { await sess.closeAllConnections?.(); } catch { /* best-effort */ }
      try {
        if (typeof sess.setWebRTCIPHandlingPolicy === 'function') {
          sess.setWebRTCIPHandlingPolicy(resolution.webrtcPolicy);
        }
      } catch { /* policy best-effort on unsupported builds */ }
      this.appliedProxy.set(partitionName, signature);
      if (resolution.failClosed) {
        // Notify the renderer so the user can reconnect or pick another mode.
        queueMicrotask(() => {
          try { this._broadcast(); } catch { /* ignore */ }
        });
      }
      return true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[networkManager] setProxy failed:', err && err.message);
      return false;
    }
  }

  async applyToPartition(partitionName) {
    if (!partitionName) return;
    if (!this.registeredPartitions.has(partitionName)) this.registerPartition(partitionName);
    const sess = this._sessionFor(partitionName);
    await this.applyToSession(sess, partitionName);
  }

  async applyToAllPartitions() {
    const names = this._allSessions();
    await Promise.all(names.map(async (name) => {
      const sess = this._sessionFor(name);
      await this.applyToSession(sess, name);
    }));
  }

  handleSessionCreated(sess) {
    if (!sess || sess === session.defaultSession) return;
    const partitionName = this._partitionNameForSession(sess);
    if (partitionName) {
      if (!this.registeredPartitions.has(partitionName)) this.registerPartition(partitionName);
      void this.applyToSession(sess, partitionName);
      return;
    }

    // Unknown persistent utility partitions stay direct (avoid WPAD/PAC).
    const base = this._storageBaseForSession(sess);
    if (!base) return;
    const key = `persist:${base}`;
    const resolution = this._directResolution();
    const signature = this._proxySignature(resolution);
    if (this.appliedProxy.get(key) === signature) return;
    void sess.setProxy(resolution.config).then(async () => {
      try { await sess.closeAllConnections?.(); } catch { /* best-effort */ }
      try { sess.setWebRTCIPHandlingPolicy?.(resolution.webrtcPolicy); } catch { /* ignore */ }
      this.appliedProxy.set(key, signature);
    }).catch(() => {
      this.appliedProxy.delete(key);
    });
  }

  /* ---------------- engine lifecycle ---------------- */
  _isCancelledResult(result) {
    return Boolean(
      result
      && (result.cancelled || result.reason === 'cancelled' || result.code === 'CANCELLED')
    );
  }

  _cancelledResult() {
    return {
      success: false,
      ok: false,
      cancelled: true,
      code: 'CANCELLED',
      reason: 'cancelled',
      error: null,
      message: null,
    };
  }

  async _ensureEngine(mode, payload = {}) {
    if (mode === 'multix_vpn') {
      if (!this.isPro()) return proRequiredResult();
      const result = await this.warpManager.connect();
      if (!result.success) {
        if (this._isCancelledResult(result)) return this._cancelledResult();
        const message = result.error || SETUP_FAILED_MESSAGE;
        const missing = result.reason === 'not_installed' || result.reason === 'binary_missing';
        return {
          success: false,
          ok: false,
          code: result.code || (missing ? 'NOT_INSTALLED' : 'ENGINE_UNAVAILABLE'),
          reason: result.reason,
          error: message,
          message,
        };
      }
      return { success: true };
    }
    if (mode === 'access_key') {
      const result = await this._startSingBoxForActiveKey(payload || {});
      if (!result.success) {
        if (this._isCancelledResult(result)) return this._cancelledResult();
        const message = result.error || 'Failed to start Access Key VPN.';
        return {
          success: false,
          ok: false,
          code: 'ENGINE_UNAVAILABLE',
          reason: result.reason || 'key_failed',
          error: message,
          message,
        };
      }
      return { success: true };
    }
    if (mode === 'tor') {
      const result = await this.torManager.start();
      if (!result.success) {
        if (this._isCancelledResult(result)) return this._cancelledResult();
        const message = result.error
          || (result.reason === 'binary_missing'
            ? 'Tor binary is not available. Add it under resources/tor/<platform>-<arch>/ or install Tor.'
            : 'Tor failed to start.');
        return {
          success: false,
          ok: false,
          code: 'ENGINE_UNAVAILABLE',
          reason: result.reason || 'tor_failed',
          error: message,
          message,
        };
      }
      return { success: true };
    }
    return { success: true };
  }

  async _ensureNeededEngines(primaryMode = null, payload = {}) {
    const needed = this._collectNeededModes();
    let primaryResult = { success: true };
    for (const neededMode of needed) {
      if (neededMode !== 'multix_vpn' && neededMode !== 'access_key' && neededMode !== 'tor') continue;
      const isPrimary = neededMode === primaryMode;
      try {
        const result = await this._ensureEngine(neededMode, isPrimary ? (payload || {}) : {});
        if (isPrimary) primaryResult = result;
        if (!result.success) {
          console.error(`[networkManager] engine ${neededMode} unavailable: ${result.error || result.reason || 'unknown error'}`);
        }
      } catch (err) {
        const result = {
          success: false,
          ok: false,
          code: 'ENGINE_UNAVAILABLE',
          reason: 'engine_failed',
          error: err && err.message ? String(err.message) : 'Engine failed to start.',
        };
        if (isPrimary) primaryResult = result;
        console.error(`[networkManager] engine ${neededMode} start threw:`, err);
      }
    }
    return primaryResult;
  }

  _collectNeededModes() {
    const needed = new Set([this.globalMode]);
    for (const overrideValue of Object.values(this.accountOverrides)) {
      if (overrideValue && overrideValue.mode && overrideValue.mode !== 'inherit') {
        needed.add(overrideValue.mode);
      }
    }
    return needed;
  }

  async _syncEngines() {
    const needed = this._collectNeededModes();
    if (!needed.has('access_key')) {
      this._cancelSingBoxStart();
      try {
        if (this.singBoxChild || this.singBoxStatus !== 'stopped') {
          await this._stopSingBox();
        }
      } catch { /* ignore */ }
    }
    if (!needed.has('tor')) {
      try {
        const torStatus = this.torManager.getStatus().status;
        if (torStatus !== 'stopped') await this.torManager.stop();
      } catch { /* ignore */ }
    }
    if (!needed.has('multix_vpn')) {
      try {
        const warp = this.warpManager.getStatus();
        if (warp.status !== 'disconnected' && warp.status !== 'not_installed') {
          await this.warpManager.disconnect();
        }
      } catch { /* ignore */ }
    }
  }

  /* ---------------- global mode ---------------- */
  setGlobalMode(mode, payload = {}) {
    const normalizedMode = mode === 'system' ? 'direct' : mode === 'key' ? 'access_key' : mode;
    if (normalizedMode !== this.globalMode) {
      // Preempt whatever is still connecting so the switch isn't stuck behind
      // an in-flight handshake/download holding the serialized lock.
      void this.cancelActiveOperations({ inFlightOnly: true });
    }
    return this.lock.run(async () => {
      if (!MODES.includes(normalizedMode)) {
        const message = 'Unknown network mode.';
        return { ok: false, success: false, code: 'INVALID_MODE', error: message, message };
      }
      mode = normalizedMode;
      if (mode === 'multix_vpn' && !this.isPro()) return proRequiredResult();

      const customInput = payload && payload.customProxy ? payload.customProxy : null;
      let nextGlobalCustom = this.globalCustomProxy;
      if (customInput) {
        const merged = this._mergeCustomProxy(this.globalCustomProxy, customInput);
        const valid = this._validateCustomProxy(merged);
        if (!valid) {
          const message = 'Custom proxy requires a valid host and port (1-65535).';
          return { ok: false, success: false, code: 'INVALID_CUSTOM_PROXY', error: message, message };
        }
        nextGlobalCustom = valid;
      }
      if (mode === 'custom' && !nextGlobalCustom) {
        const message = 'Configure a custom proxy before selecting Custom Proxy.';
        return { ok: false, success: false, code: 'INVALID_CUSTOM_PROXY', error: message, message };
      }

      this.globalMode = mode;
      this.mode = mode;
      this.globalCustomProxy = nextGlobalCustom;
      this.error = null;
      if (mode !== 'direct') this._resetStats();
      this._persistSettings();

      const engineResult = await this._ensureNeededEngines(mode, payload);
      const wasCancelled = this._isCancelledResult(engineResult);
      this.error = engineResult.success || wasCancelled ? null : (engineResult.error || 'Engine unavailable.');

      await this._syncEngines();
      await this.applyToAllPartitions();
      this._broadcast({ mode: this.globalMode, error: this.error });

      if (!engineResult.success) {
        if (wasCancelled) {
          return { ...this._cancelledResult(), mode: this.globalMode };
        }
        return {
          ok: false,
          success: false,
          code: engineResult.code || 'ENGINE_UNAVAILABLE',
          reason: engineResult.reason,
          error: this.error,
          message: this.error,
          mode: this.globalMode,
        };
      }
      return { success: true, ok: true, mode: this.globalMode };
    });
  }

  // Backward-compatible alias.
  setMode(mode, payload = {}) {
    return this.setGlobalMode(mode, payload);
  }

  setRoutingScope(scope) {
    return this.lock.run(async () => {
      const next = scope === 'all' || scope === true ? 'all' : 'proxy-platforms';
      this.routingScope = next;
      try { sessionStore.setPref(SCOPE_PREF, next); } catch { /* ignore */ }
      this._persistSettings();
      await this.applyToAllPartitions();
      this._broadcast({ routingScope: next });
      return { success: true, routingScope: next };
    });
  }

  getGlobalMode() {
    return {
      globalMode: this.globalMode,
      mode: this.globalMode,
      custom: this.globalCustomProxy ? this._sanitizeCustom(this.globalCustomProxy) : null,
    };
  }

  /* ---------------- custom proxy ---------------- */
  setCustomProxy(input) {
    return this.lock.run(async () => {
      const merged = this._mergeCustomProxy(this.globalCustomProxy, input);
      const valid = this._validateCustomProxy(merged);
      if (!valid) {
        const message = 'Custom proxy requires a valid host and port (1-65535).';
        return { ok: false, success: false, code: 'INVALID_CUSTOM_PROXY', error: message, message };
      }
      this.globalCustomProxy = valid;
      this._persistSettings();
      if (this.globalMode === 'custom') await this.applyToAllPartitions();
      this._broadcast({ custom: this._sanitizeCustom(valid) });
      return { success: true, custom: this._sanitizeCustom(valid) };
    });
  }

  /* ---------------- per-account network ---------------- */
  getAccountNetwork(accountId, partitionName = null) {
    const overrideValue = this.accountOverrides[accountId] || null;
    const resolvedPartition = (overrideValue && overrideValue.partitionName)
      || partitionName
      || this.accountPartitions.get(accountId)
      || null;
    const mode = overrideValue && overrideValue.mode ? overrideValue.mode : 'inherit';
    const effectiveMode = mode !== 'inherit' ? mode : this.globalMode;
    return {
      accountId,
      partitionName: resolvedPartition,
      mode,
      custom: overrideValue && overrideValue.customProxy
        ? this._sanitizeCustom(overrideValue.customProxy)
        : null,
      effectiveMode,
    };
  }

  setAccountNetwork(input = {}) {
    // Changing an account's route may need a different engine; abort any
    // in-flight connect so this update is not blocked behind it.
    void this.cancelActiveOperations({ inFlightOnly: true });
    return this.lock.run(async () => {
      const accountId = String(input.accountId || '').trim();
      const mode = input.mode === 'system' ? 'direct' : input.mode === 'key' ? 'access_key' : input.mode;
      if (!accountId) {
        return { ok: false, success: false, code: 'BAD_REQUEST', error: 'accountId required', message: 'accountId required' };
      }
      if (!ACCOUNT_MODES.includes(mode)) {
        const message = 'Unknown account network mode.';
        return { ok: false, success: false, code: 'INVALID_MODE', error: message, message };
      }
      if (mode === 'multix_vpn' && !this.isPro()) return proRequiredResult();

      const prev = this.accountOverrides[accountId] || {};
      let nextCustom = prev.customProxy || null;
      if (input.customProxy) {
        const merged = this._mergeCustomProxy(prev.customProxy, input.customProxy);
        const valid = this._validateCustomProxy(merged);
        if (!valid) {
          const message = 'Custom proxy requires a valid host and port (1-65535).';
          return { ok: false, success: false, code: 'INVALID_CUSTOM_PROXY', error: message, message };
        }
        nextCustom = valid;
      }
      if (mode === 'custom' && !nextCustom && !this.globalCustomProxy) {
        const message = 'Configure a custom proxy before selecting Custom Proxy.';
        return { ok: false, success: false, code: 'INVALID_CUSTOM_PROXY', error: message, message };
      }

      const partitionName = input.partitionName
        || prev.partitionName
        || this.accountPartitions.get(accountId)
        || null;
      this.accountOverrides[accountId] = { mode, partitionName, customProxy: nextCustom };
      if (partitionName) {
        this.accountPartitions.set(accountId, partitionName);
        this.partitionAccounts.set(partitionName, accountId);
        if (!this.registeredPartitions.has(partitionName)) {
          this.registerPartition(partitionName, null, accountId);
        }
      }
      this._persistSettings();

      const engineResult = await this._ensureNeededEngines(mode);
      const wasCancelled = this._isCancelledResult(engineResult);
      this.error = engineResult.success || wasCancelled ? null : (engineResult.error || 'Engine unavailable.');
      await this._syncEngines();
      if (partitionName) await this.applyToPartition(partitionName);
      else await this.applyToAllPartitions();
      this._broadcast({ mode: this.globalMode, error: this.error });

      if (!engineResult.success) {
        if (wasCancelled) return { ...this._cancelledResult(), data: this.getAccountNetwork(accountId, partitionName) };
        return {
          ok: false,
          success: false,
          code: engineResult.code || 'ENGINE_UNAVAILABLE',
          reason: engineResult.reason,
          error: this.error,
          message: this.error,
          data: this.getAccountNetwork(accountId, partitionName),
        };
      }
      return { success: true, ok: true, data: this.getAccountNetwork(accountId, partitionName) };
    });
  }

  clearAccountNetwork(accountId, partitionName = null) {
    return this.lock.run(async () => {
      let removed = false;
      if (accountId && this.accountOverrides[accountId]) {
        delete this.accountOverrides[accountId];
        removed = true;
      }
      if (!removed && partitionName) {
        for (const [id, overrideValue] of Object.entries(this.accountOverrides)) {
          if (overrideValue && overrideValue.partitionName === partitionName) {
            delete this.accountOverrides[id];
            removed = true;
          }
        }
      }
      if (accountId) this.accountPartitions.delete(accountId);
      if (partitionName) this.partitionAccounts.delete(partitionName);
      if (removed) {
        this._persistSettings();
        await this._syncEngines();
        if (partitionName && this.registeredPartitions.has(partitionName)) {
          await this.applyToPartition(partitionName);
        } else {
          await this.applyToAllPartitions();
        }
        this._broadcast({ mode: this.globalMode });
      }
      return { success: true, removed };
    });
  }

  /* ---------------- access key profiles ---------------- */
  _getKeyProfiles() {
    try {
      const profiles = sessionStore.getSecurePref(KEYS_PREF, []);
      return Array.isArray(profiles) ? profiles : [];
    } catch {
      return [];
    }
  }

  listKeyProfiles() {
    return this._getKeyProfiles().map((profile) => ({
      id: profile.id,
      name: profile.name,
      protocol: profile.protocol,
      tag: profile.tag || '',
      server: profile.server,
      serverPort: profile.server_port,
      createdAt: profile.createdAt,
      active: profile.id === this.activeKeyId,
    }));
  }

  parseKey(uri) { return parseAccessKey(uri); }

  saveKeyProfile(name, uri) {
    const parsed = parseAccessKey(uri);
    if (!parsed.ok) return { success: false, error: parsed.error };
    const profiles = this._getKeyProfiles();
    const id = `key_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const profile = {
      id,
      name: String(name || parsed.value.tag || parsed.value.server || 'Access key').slice(0, 120),
      ...parsed.value,
      rawUri: String(uri),
      createdAt: Date.now(),
    };
    profiles.push(profile);
    sessionStore.setSecurePref(KEYS_PREF, profiles);
    if (!this.activeKeyId) {
      this.activeKeyId = id;
      sessionStore.setPref(ACTIVE_KEY_PREF, id);
    }
    this._broadcast({ key: { ...this.getState().key, activeKeyId: this.activeKeyId } });
    return {
      success: true,
      profile: {
        id,
        name: profile.name,
        protocol: profile.protocol,
        server: profile.server,
        serverPort: profile.server_port,
      },
    };
  }

  deleteKeyProfile(id) {
    const profiles = this._getKeyProfiles().filter((profile) => profile.id !== id);
    sessionStore.setSecurePref(KEYS_PREF, profiles);
    let activeChanged = false;
    if (this.activeKeyId === id) {
      activeChanged = true;
      this.activeKeyId = profiles.length ? profiles[0].id : null;
      sessionStore.setPref(ACTIVE_KEY_PREF, this.activeKeyId);
    }
    this._broadcast({ key: { ...this.getState().key, activeKeyId: this.activeKeyId } });
    if (activeChanged && this._collectNeededModes().has('access_key')) {
      void this.lock.run(async () => {
        await this._stopSingBox();
        if (this.activeKeyId) await this._ensureEngine('access_key');
        await this.applyToAllPartitions();
        this._broadcast();
      });
    }
    return { success: true, activeKeyId: this.activeKeyId };
  }

  setActiveKey(id) {
    return this.lock.run(async () => {
      const profiles = this._getKeyProfiles();
      if (!profiles.some((profile) => profile.id === id)) {
        return { success: false, error: 'Key profile not found' };
      }
      const changed = this.activeKeyId !== id;
      this.activeKeyId = id;
      sessionStore.setPref(ACTIVE_KEY_PREF, id);
      const needed = this._collectNeededModes().has('access_key');
      if (needed && (changed || this.singBoxStatus !== 'running')) {
        await this._stopSingBox();
        const started = await this._startSingBoxForActiveKey({});
        await this.applyToAllPartitions();
        this._broadcast({ key: { ...this.getState().key, activeKeyId: id } });
        if (!started.success) return { success: false, error: started.error };
        return { success: true, activeKeyId: id };
      }
      this._broadcast({ key: { ...this.getState().key, activeKeyId: id } });
      return { success: true, activeKeyId: id };
    });
  }

  _activeKeyProfile() {
    const profiles = this._getKeyProfiles();
    return profiles.find((profile) => profile.id === this.activeKeyId)
      || profiles[0]
      || null;
  }

  _singBoxConfigDir() {
    return path.join(app.getPath('userData'), 'proxy');
  }

  _singBoxConfigPath() {
    return path.join(this._singBoxConfigDir(), 'sing-box-config.json');
  }

  _writeSingBoxConfig(configPath, singBoxConfig) {
    const data = JSON.stringify(singBoxConfig, null, 2);
    const tmpPath = `${configPath}.tmp`;
    if (process.platform === 'win32') {
      fs.writeFileSync(tmpPath, data);
    } else {
      fs.writeFileSync(tmpPath, data, { mode: 0o600 });
      try { fs.chmodSync(tmpPath, 0o600); } catch { /* ignore */ }
    }
    fs.renameSync(tmpPath, configPath);
    if (process.platform !== 'win32') {
      try { fs.chmodSync(configPath, 0o600); } catch { /* ignore */ }
    }
  }

  _removeSingBoxConfigSync() {
    const configPath = this.singBoxConfigPath || this._singBoxConfigPath();
    this.singBoxConfigPath = null;
    try { fs.rmSync(configPath, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(`${configPath}.tmp`, { force: true }); } catch { /* ignore */ }
  }

  async _startSingBoxForActiveKey(payload = {}) {
    let profile = null;
    let keyId = null;
    const rawUri = payload && (payload.key || payload.uri);
    if (rawUri) {
      const parsed = parseAccessKey(rawUri);
      if (!parsed.ok) return { success: false, reason: 'invalid_key', error: parsed.error };
      profile = parsed.value;
    } else {
      const saved = this._activeKeyProfile();
      if (saved) {
        if (this.singBoxStatus === 'running' && this.singBoxChild && this.singBoxKeyId === saved.id) {
          return { success: true, port: this.singBoxPort };
        }
        const parsed = parseAccessKey(saved.rawUri);
        if (!parsed.ok) return { success: false, reason: 'invalid_key', error: parsed.error };
        profile = parsed.value;
        keyId = saved.id;
      }
    }
    if (!profile) {
      return { success: false, reason: 'no_key', error: 'No access key selected. Paste or select a key profile.' };
    }
    return this._startSingBox(profile, keyId);
  }

  async _startSingBox(profile, keyId = null) {
    const cancelToken = this._singBoxCancelToken;
    await this._stopSingBox();
    if (cancelToken !== this._singBoxCancelToken) {
      return { success: false, reason: 'cancelled' };
    }

    this.singBoxStatus = 'starting';
    this.singBoxError = null;
    this.singBoxKeyId = keyId;
    this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'starting', singBoxError: null } });

    const downloadController = new AbortController();
    this._singBoxAbort = downloadController;
    let binary;
    try {
      binary = await resolveSingBoxBinary(downloadController.signal);
    } finally {
      if (this._singBoxAbort === downloadController) this._singBoxAbort = null;
    }
    if (cancelToken !== this._singBoxCancelToken || downloadController.signal.aborted) {
      this.singBoxStatus = 'stopped';
      return { success: false, reason: 'cancelled' };
    }
    if (!binary.path) {
      this.singBoxStatus = 'binary_missing';
      this.singBoxError = 'sing-box binary is not available. Connect to the internet and retry, or place the binary under resources/sing-box/<platform>-<arch>/ or in userData/bin/.';
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'binary_missing', singBoxError: this.singBoxError } });
      return { success: false, reason: 'binary_missing', error: this.singBoxError };
    }

    const port = await getAvailablePort(0, '127.0.0.1');
    if (cancelToken !== this._singBoxCancelToken) {
      this.singBoxStatus = 'stopped';
      return { success: false, reason: 'cancelled' };
    }

    const configDir = this._singBoxConfigDir();
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') {
      try { fs.chmodSync(configDir, 0o700); } catch { /* ignore */ }
    }
    const configPath = this._singBoxConfigPath();
    this.singBoxConfigPath = configPath;
    const singBoxConfig = buildSingBoxConfig(profile, port, '127.0.0.1');
    try {
      this._writeSingBoxConfig(configPath, singBoxConfig);
    } catch (err) {
      this._removeSingBoxConfigSync();
      this.singBoxStatus = 'failed';
      this.singBoxError = err && err.message;
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed', singBoxError: this.singBoxError } });
      return { success: false, reason: 'config_write_failed', error: this.singBoxError };
    }

    let child;
    try {
      const { spawn } = require('node:child_process');
      child = spawn(binary.path, ['run', '-c', configPath], {
        detached: false,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      this._removeSingBoxConfigSync();
      this.singBoxStatus = 'failed';
      this.singBoxError = err && err.message;
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed', singBoxError: this.singBoxError } });
      return { success: false, reason: 'spawn_failed', error: this.singBoxError };
    }

    this.singBoxChild = child;
    this.singBoxPort = port;
    this.singBoxKeyId = keyId;
    this.singBoxConfigPath = configPath;
    try { processRegistry.registerChild('sing-box', child); } catch { /* best-effort */ }

    const handleExit = (error = null) => {
      try { processRegistry.unregisterChild(child.pid); } catch { /* ignore */ }
      if (this.singBoxChild !== child) return;
      const wasActive = this.singBoxStatus === 'running' || this.singBoxStatus === 'starting';
      this.singBoxChild = null;
      this.singBoxPort = null;
      this.singBoxKeyId = null;
      this._removeSingBoxConfigSync();
      this.singBoxStatus = wasActive ? 'failed' : 'stopped';
      this.singBoxError = wasActive
        ? (error && error.message ? `Access Key VPN disconnected: ${error.message}` : 'Access Key VPN disconnected unexpectedly.')
        : null;
      this._broadcast();
      if (wasActive) {
        void this.applyToAllPartitions().catch(() => {});
      }
    };

    child.on('error', (err) => handleExit(err));
    child.on('close', () => handleExit(null));
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});

    if (cancelToken !== this._singBoxCancelToken) {
      await this._stopSingBox();
      return { success: false, reason: 'cancelled' };
    }

    const ready = await this._waitForSocks(port, 8000, cancelToken);
    if (cancelToken !== this._singBoxCancelToken) {
      await this._stopSingBox();
      return { success: false, reason: 'cancelled' };
    }
    if (!ready) {
      await this._stopSingBox();
      this.singBoxStatus = 'failed';
      this.singBoxError = 'sing-box started but local SOCKS port did not open.';
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed', singBoxError: this.singBoxError } });
      return { success: false, reason: 'not_ready', error: this.singBoxError };
    }

    this.singBoxStatus = 'running';
    this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'running', singBoxPort: port } });
    return { success: true, port };
  }

  async _waitForSocks(port, timeoutMs, cancelToken = null) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (cancelToken !== null && cancelToken !== this._singBoxCancelToken) return false;
      if (await isPortOpen(port, '127.0.0.1', 300)) return true;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    return false;
  }

  _cancelSingBoxStart() {
    this._singBoxCancelToken += 1;
    try { this._singBoxAbort?.abort(); } catch { /* ignore */ }
    this._singBoxAbort = null;
  }

  async _stopSingBox() {
    const child = this.singBoxChild;
    this.singBoxChild = null;
    this.singBoxPort = null;
    this.singBoxKeyId = null;
    if (child) await terminateChild(child, { graceMs: 2500 });
    this._removeSingBoxConfigSync();
    this.singBoxStatus = 'stopped';
    this.singBoxError = null;
  }

  /**
   * Abort every in-flight connect/probe/download immediately, bypassing the
   * serialized lock. With `inFlightOnly` the current connected engines (if any)
   * are left for the caller's in-lock reconciliation to stop gracefully.
   */
  async cancelActiveOperations({ inFlightOnly = false } = {}) {
    // Trigger every synchronous abort/cancel BEFORE awaiting anything so a
    // user clicking Cancel/Disconnect/another mode gets instant preemption.
    const warpStatus = this.warpManager.getStatus().status;
    const warpBusy = warpStatus === 'connecting' || warpStatus === 'installing';
    const torStatus = this.torManager.getStatus().status;
    const torBusy = torStatus === 'starting' || torStatus === 'installing' || torStatus === 'verifying';
    const singBoxBusy = this.singBoxStatus === 'starting';

    const pending = [];
    if (!inFlightOnly || warpBusy) {
      try { pending.push(this.warpManager.cancel().catch(() => {})); } catch { /* ignore */ }
    }
    if (!inFlightOnly || torBusy) {
      try { pending.push(this.torManager.cancel().catch(() => {})); } catch { /* ignore */ }
    }
    if (!inFlightOnly || singBoxBusy) {
      this._cancelSingBoxStart();
      try { pending.push(this._stopSingBox().catch(() => {})); } catch { /* ignore */ }
    }
    try { this._testAbort?.abort(); } catch { /* ignore */ }
    this._testAbort = null;
    if (this.checking) {
      this.checking = false;
      this.exitIp = null;
      this.latencyMs = null;
    }

    await Promise.all(pending);

    if (!inFlightOnly) {
      this.error = null;
      await this.applyToAllPartitions().catch(() => {});
      this._broadcast({ checking: false, error: null });
    }
    return { success: true, ok: true, cancelled: true };
  }

  /* ---------------- engine controls ---------------- */
  _connectWarpLocked() {
    return this.lock.run(async () => {
      if (!this.isPro()) return proRequiredResult();
      const result = await this.warpManager.connect();
      if (!result.success) {
        if (this._isCancelledResult(result)) {
          this.error = null;
          this._broadcast({ error: null });
          return this._cancelledResult();
        }
        this.error = result.error || SETUP_FAILED_MESSAGE;
        await this.applyToAllPartitions();
        this._broadcast({ error: this.error });
        return {
          ok: false,
          success: false,
          code: result.code || (result.reason === 'not_installed' ? 'NOT_INSTALLED' : 'ENGINE_UNAVAILABLE'),
          reason: result.reason,
          error: this.error,
          message: this.error,
        };
      }
      this.error = null;
      await this.applyToAllPartitions();
      this._broadcast();
      return { success: true, ok: true, status: 'connected' };
    });
  }

  installEngine(mode = 'multix_vpn') {
    if (mode !== 'multix_vpn') return this.connectEngine(mode);
    void this.cancelActiveOperations({ inFlightOnly: true });
    return this.lock.run(async () => {
      if (!this.isPro()) return proRequiredResult();
      const result = await this.warpManager.installAndConnect();
      if (!result.success) {
        if (this._isCancelledResult(result)) {
          this.error = null;
          await this._syncEngines().catch(() => {});
          await this.applyToAllPartitions();
          this._broadcast({ error: null });
          return this._cancelledResult();
        }
        this.error = result.error || SETUP_FAILED_MESSAGE;
        await this._syncEngines().catch(() => {});
        await this.applyToAllPartitions();
        this._broadcast({ error: this.error });
        return {
          ok: false,
          success: false,
          code: result.code || (result.reason === 'not_installed' ? 'NOT_INSTALLED' : 'ENGINE_UNAVAILABLE'),
          reason: result.reason,
          error: this.error,
          message: this.error,
        };
      }
      this.globalMode = 'multix_vpn';
      this.mode = 'multix_vpn';
      this.error = null;
      this._persistSettings();
      await this._syncEngines();
      await this.applyToAllPartitions();
      this._broadcast({ mode: this.globalMode });
      return {
        success: true,
        ok: true,
        status: 'connected',
        proxyUrl: result.proxyUrl,
      };
    });
  }

  installAndConnectEngine(mode = 'multix_vpn') {
    return this.installEngine(mode);
  }

  connectEngine(mode) {
    void this.cancelActiveOperations({ inFlightOnly: true });
    if (mode === 'multix_vpn') return this._connectWarpLocked();
    if (mode === 'access_key' || mode === 'tor') {
      return this.lock.run(async () => {
        const result = await this._ensureEngine(mode);
        if (!this._isCancelledResult(result)) this.error = result.success ? null : (result.error || 'Engine unavailable.');
        else this.error = null;
        await this.applyToAllPartitions();
        this._broadcast();
        return result;
      });
    }
    return this.lock.run(async () => {
      await this.applyToAllPartitions();
      this._broadcast();
      return { success: true };
    });
  }

  disconnectEngine(mode) {
    // Preempt any in-flight start outside the lock so Disconnect is instant.
    if (mode === 'multix_vpn') {
      void this.warpManager.cancel();
      return this.lock.run(async () => {
        await this.warpManager.disconnect();
        await this.applyToAllPartitions();
        this._broadcast();
        return { success: true, status: 'disconnected' };
      });
    }
    if (mode === 'access_key') {
      this._cancelSingBoxStart();
      void this._stopSingBox().catch(() => {});
      return this.lock.run(async () => {
        await this._stopSingBox();
        await this.applyToAllPartitions();
        this._broadcast();
        return { success: true, status: 'stopped' };
      });
    }
    if (mode === 'tor') {
      void this.torManager.cancel();
      return this.lock.run(async () => {
        await this.torManager.stop();
        await this.applyToAllPartitions();
        this._broadcast();
        return { success: true, status: 'stopped' };
      });
    }
    void this.cancelActiveOperations();
    return this.lock.run(async () => {
      await this._stopSingBox().catch(() => {});
      await this.torManager.stop().catch(() => {});
      if (this.warpManager.getStatus().initiatedByApp) {
        await this.warpManager.disconnect().catch(() => {});
      }
      await this.applyToAllPartitions();
      this._broadcast();
      return { success: true };
    });
  }

  reconnect(mode) {
    const target = mode || this.globalMode;
    void this.cancelActiveOperations({ inFlightOnly: true });
    if (target === 'tor') return this.connectEngine('tor');
    if (target === 'access_key') {
      return this.lock.run(async () => {
        await this._stopSingBox();
        const result = await this._ensureEngine('access_key');
        await this.applyToAllPartitions();
        this._broadcast();
        return result;
      });
    }
    if (target === 'multix_vpn') return this.connectEngine('multix_vpn');
    return this.lock.run(async () => {
      await this.applyToAllPartitions();
      this._broadcast();
      return { success: true };
    });
  }

  disconnectAll() {
    return this.disconnectEngine('all');
  }

  /* ---------------- Tor legacy helpers ---------------- */
  toggleTor(enabled) {
    return this.setGlobalMode(enabled ? 'tor' : 'direct');
  }

  async cancelTor() {
    const result = await this.torManager.cancel();
    await this.applyToAllPartitions();
    this._broadcast();
    return result;
  }

  restartTor() {
    return this.lock.run(async () => {
      const result = await this.torManager.restart();
      if (!result.success) {
        this.error = result.reason === 'binary_missing'
          ? 'Tor binary is not available.'
          : (result.error || 'Tor restart failed.');
        await this.applyToAllPartitions();
        this._broadcast();
        return { success: false, reason: result.reason, status: result.status, error: this.error };
      }
      this.error = null;
      await this.applyToAllPartitions();
      this._broadcast();
      return { success: true, status: result.status, mode: this.globalMode };
    });
  }

  /* ---------------- centralized proxy auth ---------------- */
  handleProxyLogin(event, webContents, details, authInfo, callback) {
    try {
      // Tolerate legacy 3-argument calls: (event, authInfo, callback).
      if (typeof authInfo === 'function' && typeof callback !== 'function') {
        callback = authInfo;
        authInfo = details;
        webContents = null;
      }
      if (!authInfo || !authInfo.isProxy) return false;
      const sess = webContents && webContents.session ? webContents.session : null;
      if (!sess) return false;

      let credentials = null;
      if (this._probeSession && sess === this._probeSession && this._probeAuth) {
        credentials = this._probeAuth;
      } else {
        const partitionName = this._partitionNameForSession(sess);
        if (!partitionName || partitionName === '__default__' || partitionName.startsWith('temp:')) {
          return false;
        }
        const mode = this._effectiveMode(partitionName);
        if (mode !== 'custom') return false;
        const customProxy = this._customProxyForPartition(partitionName);
        if (!customProxy) return false;
        credentials = {
          username: customProxy.username || '',
          password: customProxy.password || '',
          host: customProxy.host,
          port: Number(customProxy.port),
        };
      }

      if (!credentials) return false;
      const username = String(credentials.username || '');
      const password = String(credentials.password || '');
      if (!username && !password) return false;

      const host = String(authInfo.host || '');
      const port = Number(authInfo.port || 0);
      if (credentials.host && host && String(credentials.host).toLowerCase() !== host.toLowerCase()) return false;
      if (credentials.port && port && Number(credentials.port) !== port) return false;

      event.preventDefault();
      callback(username, password);
      return true;
    } catch {
      return false;
    }
  }

  /* ---------------- egress IP checks ---------------- */
  async _fetchEgressIp(targetSession, timeoutMs = 12000, externalSignal = null) {
    const startedAt = Date.now();
    let ip = null;
    let country = null;
    let city = null;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (externalSignal) {
      if (externalSignal.aborted) controller.abort();
      else externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    const isCancelled = () => Boolean(externalSignal && externalSignal.aborted);
    try {
      const response = await fetchIpInfo(targetSession, controller.signal);
      if (response) {
        ip = response.ip || null;
        country = response.country || null;
        city = response.city || null;
      }
      if (!ip && !controller.signal.aborted && !isCancelled()) {
        const controller2 = new AbortController();
        const timeout2 = setTimeout(() => controller2.abort(), 10000);
        const onAbort2 = () => controller2.abort();
        controller.signal.addEventListener('abort', onAbort2, { once: true });
        try {
          ip = await fetchIpify(targetSession, controller2.signal);
        } finally {
          clearTimeout(timeout2);
          controller.signal.removeEventListener('abort', onAbort2);
        }
      }
      if (isCancelled()) {
        return {
          success: false,
          cancelled: true,
          ip: null,
          exitIp: null,
          country: null,
          city: null,
          latencyMs: Date.now() - startedAt,
          error: 'Test connection cancelled',
        };
      }
      return {
        success: Boolean(ip),
        ip,
        exitIp: ip,
        country,
        city,
        latencyMs: Date.now() - startedAt,
        error: ip ? null : (controller.signal.aborted
          ? 'Test connection timed out.'
          : 'Could not reach the exit-IP service through the active route.'),
      };
    } catch (err) {
      return {
        success: false,
        cancelled: isCancelled(),
        ip: null,
        exitIp: null,
        country: null,
        city: null,
        latencyMs: Date.now() - startedAt,
        error: isCancelled()
          ? 'Test connection cancelled'
          : (err && err.message ? String(err.message) : 'Test connection failed'),
      };
    } finally {
      clearTimeout(timeout);
      if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  async testConnection() {
    const controller = new AbortController();
    this._testAbort = controller;
    this.checking = true;
    this._broadcast({ checking: true });
    const tempName = 'temp:net-check';
    let temp;
    try {
      temp = session.fromPartition(tempName, { cache: false });
      this._probeSession = temp;

      const resolution = this._resolveModeConfig(this.globalMode, this.globalCustomProxy);
      if (this.globalMode === 'custom' && this.globalCustomProxy) {
        this._probeAuth = {
          username: this.globalCustomProxy.username || '',
          password: this.globalCustomProxy.password || '',
          host: this.globalCustomProxy.host,
          port: Number(this.globalCustomProxy.port),
        };
      } else {
        this._probeAuth = null;
      }

      try { await temp.setProxy(resolution.config); } catch { /* ignore */ }
      try { await temp.closeAllConnections?.(); } catch { /* ignore */ }
      try {
        if (typeof temp.setWebRTCIPHandlingPolicy === 'function') {
          temp.setWebRTCIPHandlingPolicy(resolution.webrtcPolicy);
        }
      } catch { /* ignore */ }

      const result = await this._fetchEgressIp(temp, 12000, controller.signal);
      if (result.cancelled) {
        this.exitIp = null;
        this.country = null;
        this.latencyMs = null;
      } else {
        this.exitIp = result.success ? result.ip : null;
        this.country = result.country;
        this.latencyMs = result.latencyMs;
      }
      this.checking = false;
      this._broadcast({
        checking: false,
        exitIp: this.exitIp,
        country: this.country,
        latencyMs: this.latencyMs,
        ...(result.cancelled ? { error: null } : {}),
      });
      return result;
    } catch (err) {
      this.checking = false;
      const result = {
        success: false,
        ip: null,
        exitIp: null,
        country: null,
        latencyMs: 0,
        error: err && err.message ? String(err.message) : 'Test connection failed',
      };
      this._broadcast({ checking: false, ...result });
      return result;
    } finally {
      if (this._testAbort === controller) this._testAbort = null;
      this._probeAuth = null;
      this._probeSession = null;
      if (temp) {
        try { await temp.setProxy({ mode: 'direct' }); } catch { /* ignore */ }
        try { await temp.closeAllConnections?.(); } catch { /* ignore */ }
        try { temp.setWebRTCIPHandlingPolicy?.('default'); } catch { /* ignore */ }
        try { await temp.clearStorageData(); } catch { /* ignore */ }
      }
    }
  }

  async checkPartitionIp(partitionName) {
    if (!partitionName || typeof partitionName !== 'string') {
      return { success: false, ip: null, exitIp: null, error: 'partitionName required' };
    }
    if (partitionName !== '__default__' && !this.registeredPartitions.has(partitionName)) {
      return { success: false, ip: null, exitIp: null, error: 'Unknown partition' };
    }
    if (partitionName !== '__default__') await this.applyToPartition(partitionName);
    const target = this._sessionFor(partitionName);
    return this._fetchEgressIp(target, 12000);
  }

  /* ---------------- init / shutdown ---------------- */
  /**
   * Fast, synchronous-ish initialization: settings, plan guard and current
   * routing are applied immediately; engines are started in the background by
   * startBackgroundEngines() so a cold start never blocks the window.
   */
  init() {
    if (this._initPromise) return this._initPromise;
    this._initPromise = (async () => {
      this._loadSettings();

      // Startup policy: default to Direct and never auto-resume a persisted
      // VPN/Tor/Access Key route. This also covers a crash where the previous
      // session exited without running the quit handlers.
      this._resetPersistedNetworkModesToDirect();
      this._resetStats();

      // Kill any engine processes left behind by a previous crash before
      // anything else can bind their loopback SOCKS ports. This runs in the
      // background init promise, so the window still opens immediately.
      try { await processRegistry.cleanupOrphans(); } catch { /* best-effort */ }

      let notice = null;
      if (!this.isPro()) {
        const downgrade = this._enforcePlanDowngrade();
        if (downgrade.changed) notice = downgrade.notice;
      }

      this.mode = this.globalMode;

      // Apply Direct routing right away.
      await this.applyToAllPartitions();
      this._broadcast(notice ? { status: 'ready', notice } : { status: 'ready' });
      if (notice) this._sendToWindows('network:pro-downgrade', notice);
      return { success: true, notice };
    })();
    return this._initPromise;
  }

  /**
   * Background engine reconciliation after the window is visible. Cleans up
   * orphan engine processes from a previous crash, starts whichever engines
   * the persisted modes need, then reports enginesReady.
   */
  startBackgroundEngines() {
    if (this._backgroundPromise) return this._backgroundPromise;
    this._backgroundPromise = (async () => {
      try { await this._initPromise; } catch { /* init failure must not block */ }
      try { await processRegistry.cleanupOrphans(); } catch { /* best-effort */ }

      const outcome = await this.lock.run(async () => {
        this.enginesStarting = true;
        this.enginesReady = false;
        this._broadcast({ enginesStarting: true, enginesReady: false });

        let engineResult = { success: true };
        try {
          engineResult = await this._ensureNeededEngines(this.globalMode);
        } catch (err) {
          engineResult = {
            success: false,
            reason: 'engine_failed',
            error: err && err.message ? String(err.message) : 'Engine failed to start.',
          };
        }

        if (!this._isCancelledResult(engineResult)) {
          this.error = engineResult.success ? null : (engineResult.error || 'Engine unavailable.');
        }

        try { await this._syncEngines(); } catch { /* ignore */ }
        await this.applyToAllPartitions().catch(() => {});

        this.enginesStarting = false;
        this.enginesReady = true;
        this._broadcast();
        return { success: Boolean(engineResult.success), error: this.error || null };
      });
      return outcome;
    })();
    return this._backgroundPromise;
  }

  async shutdown() {
    // Persist Direct and trigger every synchronous abort before awaiting, so
    // even a hard kill mid-shutdown cannot leave a proxy mode saved.
    this._resetPersistedNetworkModesToDirect();
    this._cancelSingBoxStart();
    try { this._testAbort?.abort(); } catch { /* ignore */ }
    this._testAbort = null;
    const pending = [];
    try { pending.push(this.torManager.cancel().catch(() => {})); } catch { /* ignore */ }
    try { pending.push(this.warpManager.cancel().catch(() => {})); } catch { /* ignore */ }
    try { pending.push(this._stopSingBox().catch(() => {})); } catch { /* ignore */ }
    await Promise.all(pending);
    const result = await this.lock.run(async () => {
      try { await this._stopSingBox(); } catch { /* ignore */ }
      try { await this.torManager.stop(); } catch { /* ignore */ }
      try { await this.warpManager.shutdown(); } catch { /* ignore */ }
      return { success: true };
    });
    return result;
  }

  killSync() {
    this._resetPersistedNetworkModesToDirect();
    this._cancelSingBoxStart();
    try { this._testAbort?.abort(); } catch { /* ignore */ }
    this._testAbort = null;
    try { killChildSync(this.singBoxChild); } catch { /* ignore */ }
    try { if (this.singBoxChild?.pid) processRegistry.unregisterChild(this.singBoxChild.pid); } catch { /* ignore */ }
    this.singBoxChild = null;
    this.singBoxPort = null;
    this.singBoxKeyId = null;
    this.singBoxStatus = 'stopped';
    try { this._removeSingBoxConfigSync(); } catch { /* ignore */ }
    try { this.warpManager.killSync(); } catch { /* ignore */ }
    try { this.torManager.killSync(); } catch { /* ignore */ }
    try { processRegistry.killAllSync(); } catch { /* ignore */ }
  }
}

async function fetchIpInfo(targetSession, signal) {
  try {
    const { net } = require('electron');
    const response = await net.fetch('https://ipinfo.io/json', { session: targetSession, signal });
    if (!response.ok) return null;
    const data = await response.json();
    return {
      ip: data && data.ip ? String(data.ip) : null,
      country: data && (data.country || data.country_code) ? String(data.country || data.country_code) : null,
      city: data && data.city ? String(data.city) : null,
    };
  } catch {
    return null;
  }
}

async function fetchIpify(targetSession, signal) {
  try {
    const { net } = require('electron');
    const response = await net.fetch('https://api.ipify.org/?format=json', { session: targetSession, signal });
    if (!response.ok) return null;
    const data = await response.json();
    return data && data.ip ? String(data.ip) : null;
  } catch {
    return null;
  }
}

const networkManager = new NetworkManager();

module.exports = {
  networkManager,
  NetworkManager,
  MODES,
  ACCOUNT_MODES,
  ROUTING_SCOPES,
  isProPlanUser,
  resolveSingBoxBinary,
  singBoxUserDataPath,
  redact,
  redactKeyProfile,
  PRO_REQUIRED_MESSAGE,
};

// Reference unused constant to keep intent documented for linters.
void HEX_LOCK_TIMEOUT;
