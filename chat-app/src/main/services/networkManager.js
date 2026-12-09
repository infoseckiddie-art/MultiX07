/* =============================================================
   main/services/networkManager.js
   Unified Multi-Protocol Network & VPN Engine (single source).

   Modes (ONLY ONE active at a time):
     - system  (proxy OFF; session.setProxy({mode:'direct'}) everywhere.
                Linux `mode:'system'` performs slow WPAD/PAC lookups, while
                direct is instant and still routes through TUN-based OS VPNs
                such as ExpressVPN, NordVPN, ProtonVPN, Mullvad, Outline)
     - tor     (local SOCKS5 127.0.0.1:<torPort>; manual ON/OFF)
     - key     (Access-Key VPN: Outline ss:// + Simplify/V2Ray/Xray
                vless/vmess/trojan; local sing-box SOCKS5)
     - custom  (manual SOCKS5/HTTP + optional auth; Electron `login`)

   - serialized start/stop via shared SerialLock (same as Tor)
   - applies proxy to ALL currently active account partitions + new
     ones; routing scope: proxy-platforms-only vs all-platforms
   - broadcasts `network:status-changed`
   - key profiles persisted encrypted via safeStorage in sessionStore
   - NEVER logs raw keys/passwords
   - NEVER auto-starts on launch; always starts in `system`
============================================================= */

const { app, session, BrowserWindow, net } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const { SerialLock, getAvailablePort, terminateChild, killChildSync, redact } = require('./processUtils');
const { torManager } = require('./torManager');
const { parseAccessKey, buildSingBoxConfig, redactKeyProfile } = require('./accessKey');
const sessionStore = require('./sessionStore');
const config = require('../config');

const MODES = ['system', 'tor', 'key', 'custom'];
const ROUTING_SCOPES = ['proxy-platforms', 'all'];
const KEYS_PREF = 'network.keys';
const ACTIVE_KEY_PREF = 'network.activeKeyId';
const SCOPE_PREF = 'network.routingScope';
const CUSTOM_PREF = 'network.customProxy';

const SINGBOX_DIR = 'sing-box';
const SINGBOX_NAME = process.platform === 'win32' ? 'sing-box.exe' : 'sing-box';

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
  const root = app.isPackaged ? process.resourcesPath : app.getAppPath();
  return path.join(root, SINGBOX_DIR, singBoxPlatformDir(), SINGBOX_NAME);
}

function isExecutableFile(p) {
  try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; }
}

/** Resolve sing-box: bundled first, then system PATH (Linux/macOS dev). */
async function resolveSingBoxBinary() {
  const bundled = singBoxBundledPath();
  if (isExecutableFile(bundled)) return { path: bundled, source: 'bundled' };

  // Fallback: `sing-box` in PATH. Probe by spawning `version`.
  const candidate = SINGBOX_NAME === 'sing-box.exe' ? 'sing-box.exe' : 'sing-box';
  try {
    const { spawnSync } = require('node:child_process');
    const probe = spawnSync(candidate, ['version'], { windowsHide: true, stdio: 'ignore', timeout: 4000 });
    if (!probe.error && (probe.status === 0 || probe.status === null)) {
      return { path: candidate, source: 'system' };
    }
  } catch { /* not in PATH */ }
  return { path: null, source: 'missing' };
}

function inferPlatformFromPartition(partitionName, registered) {
  if (registered && registered.size) {
    const known = registered.get(partitionName);
    if (known) return known;
  }
  const s = String(partitionName || '').toLowerCase();
  for (const platform of KNOWN_PLATFORMS) {
    if (s.includes(platform)) return platform;
  }
  return null;
}

class NetworkManager {
  constructor() {
    this.mode = 'system';
    this.routingScope = 'proxy-platforms';
    this.lock = new SerialLock();

    this.torManager = torManager;

    this.registeredPartitions = new Map(); // name -> platform|null
    this.appliedProxy = new Map();         // partition name -> last proxy signature

    // key mode
    this.singBoxChild = null;
    this.singBoxPort = null;
    this.singBoxConfigPath = null;
    this.singBoxStatus = 'stopped';       // stopped|starting|running|failed|binary_missing
    this.singBoxError = null;
    this.activeKeyId = null; // loaded in init() after app ready

    // custom mode
    this.customProxy = null; // {protocol,host,port,username,password}; loaded in init() after app ready

    // shared status
    this.exitIp = null;
    this.country = null;
    this.latencyMs = null;
    this.checking = false;
    this.error = null;
    this._torCancelRequested = false;
    this._proxyAuth = { username: '', password: '', host: null, port: null };
    this._emitter = null;

    this.routingScope = 'proxy-platforms'; // loaded in init() after app ready

    // Tor streams progress through us.
    this.torManager.setEmitter((event, payload) => this._broadcast(payload));
  }

  /* ---------------- events ---------------- */
  setEmitter(fn) { this._emitter = typeof fn === 'function' ? fn : null; }

  _broadcast(patch = {}) {
    const snapshot = { ...this.getState(), ...patch };
    try { this._emitter?.('network:status-changed', snapshot); } catch { /* ignore */ }
    try {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win && !win.isDestroyed()) win.webContents.send('network:status-changed', snapshot);
      }
    } catch { /* ignore */ }
  }

  /* ---------------- state ---------------- */
  getState() {
    // When disconnected, exit-IP/country/latency must read as empty even if a
    // previous manual check left them in memory.
    const active = this.mode !== 'system';
    const exitIp = active ? (this.torManager.exitIp || this.exitIp || null) : null;
    return {
      mode: this.mode,
      routingScope: this.routingScope,
      routeAllPlatforms: this.routingScope === 'all',
      tor: this.torManager.getStatus(),
      key: {
        activeKeyId: this.activeKeyId,
        singBoxStatus: this.singBoxStatus,
        singBoxError: this.singBoxError,
        singBoxPort: this.singBoxPort,
        proxyRules: this.singBoxPort ? `socks5://127.0.0.1:${this.singBoxPort}` : null,
      },
      custom: this.customProxy ? this._sanitizeCustom(this.customProxy) : null,
      exitIp,
      country: active ? this.country : null,
      latencyMs: active ? this.latencyMs : null,
      checking: this.checking,
      error: this.error,
      partitions: Array.from(this.registeredPartitions.keys()),
    };
  }

  getStatus() { return this.getState(); }

  _sanitizeCustom(c) {
    return { protocol: c.protocol, host: c.host, port: c.port, username: c.username || '', hasPassword: Boolean(c.password) };
  }

  _resetStats() {
    this.exitIp = null;
    this.country = null;
    this.latencyMs = null;
    this.checking = false;
    this.error = null;
  }

  /* ---------------- partitions ---------------- */
  registerPartition(partitionName, platform = null) {
    if (!partitionName || typeof partitionName !== 'string') return;
    if (partitionName.startsWith('temp:')) return;
    const inferred = platform || inferPlatformFromPartition(partitionName, this.registeredPartitions);
    this.registeredPartitions.set(partitionName, inferred);
  }

  unregisterPartition(partitionName) {
    this.registeredPartitions.delete(partitionName);
    this.appliedProxy.delete(partitionName);
  }

  _allSessions() {
    const names = new Set(['__default__']);
    for (const name of this.registeredPartitions.keys()) names.add(name);
    return Array.from(names);
  }

  _sessionFor(name) {
    return name === '__default__' ? session.defaultSession : session.fromPartition(name);
  }

  _isRouted(partitionName) {
    if (partitionName === '__default__') return false; // app UI + translator; never proxy app shell
    if (partitionName.startsWith('temp:')) return false;
    // Utility (non-account) persistent partitions are never proxied.
    const platform = inferPlatformFromPartition(partitionName, this.registeredPartitions);
    if (!platform) return this.routingScope === 'all' ? this.registeredPartitions.has(partitionName) : false;
    if (this.routingScope === 'all') return true;
    return PROXY_PLATFORMS.includes(platform);
  }

  /* ---------------- proxy application ---------------- */

  // Proxy OFF is `direct`, not `system`: on Linux `system` triggers WPAD/PAC
  // discovery which stalls requests. TUN-based OS VPNs still work with direct.
  _offProxyConfig() {
    return { mode: 'direct' };
  }

  _proxyConfigFor(partitionName) {
    if (this.mode === 'system') return this._offProxyConfig();
    if (!this._isRouted(partitionName)) return this._offProxyConfig();

    if (this.mode === 'tor') {
      const t = this.torManager.getStatus();
      if (t.status !== 'running') return this._offProxyConfig(); // never route to a dead socks
      return { mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${t.torPort}` };
    }
    if (this.mode === 'key') {
      if (this.singBoxStatus !== 'running' || !this.singBoxPort) return this._offProxyConfig();
      return { mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${this.singBoxPort}` };
    }
    if (this.mode === 'custom') {
      const c = this.customProxy;
      if (!c || !c.host || !c.port) return this._offProxyConfig();
      return { mode: 'fixed_servers', proxyRules: `${c.protocol}://${c.host}:${c.port}` };
    }
    return this._offProxyConfig();
  }

  _proxySignature(config = {}) {
    return JSON.stringify({
      mode: config.mode || 'direct',
      proxyRules: config.proxyRules || '',
      proxyBypassRules: config.proxyBypassRules || '',
      pacScript: config.pacScript || '',
    });
  }

  /**
   * Apply a proxy config only when it differs from the last applied config for
   * this partition. Returns true when the session proxy actually changed.
   */
  async applyToSession(sess, partitionName = '__default__') {
    if (!sess) return false;
    const config = this._proxyConfigFor(partitionName);
    const signature = this._proxySignature(config);
    if (this.appliedProxy.get(partitionName) === signature) return false;
    try {
      await sess.setProxy(config);
      this.appliedProxy.set(partitionName, signature);
      return true;
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[networkManager] setProxy failed:', err && err.message);
      return false;
    }
  }

  async applyToPartition(partitionName) {
    if (!partitionName) return;
    this.registerPartition(partitionName);
    const sess = this._sessionFor(partitionName);
    const changed = await this.applyToSession(sess, partitionName);
    // Only reset live connections when the route actually changed; otherwise
    // active Telegram WebSockets would be needlessly torn down.
    if (changed) {
      try { await sess.closeAllConnections?.(); } catch { /* ignore */ }
    }
  }

  async applyToAllPartitions() {
    const names = this._allSessions();
    await Promise.all(names.map(async (name) => {
      const sess = this._sessionFor(name);
      const changed = await this.applyToSession(sess, name);
      if (changed) {
        try { await sess.closeAllConnections?.(); } catch { /* ignore */ }
      }
    }));
  }

  async setProxySystemEverywhere() {
    const names = this._allSessions();
    await Promise.all(names.map(async (name) => {
      try { await this.applyToSession(this._sessionFor(name), name); } catch { /* ignore */ }
    }));
  }

  /**
   * Called from app.on('session-created', ...) so a webview partition gets its
   * proxy before the first request is issued, rather than mid-load.
   */
  handleSessionCreated(sess) {
    if (!sess || sess === session.defaultSession) return;
    const partitionName = this._partitionNameForSession(sess);
    if (partitionName) {
      this.registerPartition(partitionName);
      void this.applyToSession(sess, partitionName);
      return;
    }

    // Unknown persistent partitions (AI tool drawers, etc.) should also avoid
    // Chromium's slow Linux WPAD/PAC path. In-memory probe sessions have no
    // storage path and are left alone so explicit probe configs never race.
    const base = this._storageBaseForSession(sess);
    if (!base) return;
    const key = `persist:${base}`;
    const config = this._offProxyConfig();
    const signature = this._proxySignature(config);
    if (this.appliedProxy.get(key) === signature) return;
    this.appliedProxy.set(key, signature);
    void sess.setProxy(config).catch(() => {
      this.appliedProxy.delete(key);
    });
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
    const base = this._storageBaseForSession(sess);
    if (!base) return null;
    for (const name of this.registeredPartitions.keys()) {
      if (name === base || name.replace(/^persist:/, '') === base) return name;
    }
    return null;
  }

  /* ---------------- init ---------------- */
  async init() {
    // Remove any stale runtime config left behind by a previous crash.
    try { this._removeSingBoxConfigSync(); } catch { /* ignore */ }

    // Load persisted (non-secret + safeStorage-encrypted) prefs AFTER
    // app ready; still always launch in `system`, Tor OFF, no child.
    try { this.routingScope = sessionStore.getPref(SCOPE_PREF, 'proxy-platforms') || 'proxy-platforms'; } catch { this.routingScope = 'proxy-platforms'; }
    if (!ROUTING_SCOPES.includes(this.routingScope)) this.routingScope = 'proxy-platforms';
    try { this.activeKeyId = sessionStore.getPref(ACTIVE_KEY_PREF, null); } catch { this.activeKeyId = null; }
    try { this.customProxy = this._loadCustomProxy(); } catch { this.customProxy = null; }
    if (this.customProxy) {
      this._proxyAuth = { username: this.customProxy.username || '', password: this.customProxy.password || '', host: this.customProxy.host, port: this.customProxy.port };
    }

    // STRICT: always launch in `system`, Tor OFF, no child spawned, no
    // stale exit-IP/status from a previous session.
    this.mode = 'system';
    this._resetStats();
    await this.setProxySystemEverywhere();
    this._broadcast({ status: 'ready', mode: 'system', exitIp: null });
  }

  /* ---------------- mode switching (serialized) ---------------- */
  setMode(mode, payload = {}) {
    return this.lock.run(async () => {
      if (!MODES.includes(mode)) throw new Error(`Unknown network mode: ${mode}`);
      const previous = this.mode;

      // Tear down anything from previous modes; only one active at a time.
      if (previous === 'tor' && mode !== 'tor') await this.torManager.stop();
      if (previous === 'key' && mode !== 'key') await this._stopSingBox();

      this.mode = mode;
      this.error = null;
      if (mode !== 'system') this._resetStats();

      if (mode === 'system') {
        await this.torManager.stop();
        await this._stopSingBox();
        await this.setProxySystemEverywhere();
        this._resetStats();
        this._broadcast({ mode: 'system', status: 'stopped', exitIp: null, country: null, latencyMs: null, error: null });
        return { success: true, mode: 'system' };
      }

      if (mode === 'tor') {
        const result = await this.torManager.start();
        if (!result.success) {
          const message = result.reason === 'binary_missing'
            ? 'Tor binary is not available. Add it under resources/tor/<platform>-<arch>/ or install Tor.'
            : (result.error || 'Tor failed to start.');
          this.mode = 'system';
          this._resetStats();
          this.error = message;
          await this.setProxySystemEverywhere();
          this._broadcast({ error: this.error, mode: 'system', status: 'stopped', exitIp: null });
          return { success: false, reason: result.reason || 'tor_failed', mode: this.mode, error: this.error };
        }
        await this.applyToAllPartitions();
      } else if (mode === 'key') {
        const started = await this._startSingBoxForActiveKey(payload);
        if (!started.success) {
          const message = started.error || 'Failed to start key tunnel.';
          this.mode = 'system';
          this._resetStats();
          this.error = message;
          await this.setProxySystemEverywhere();
          this._broadcast({ error: this.error, mode: 'system', status: 'stopped', exitIp: null });
          return { success: false, reason: started.reason || 'key_failed', mode: this.mode, error: this.error };
        }
        await this.applyToAllPartitions();
      } else if (mode === 'custom') {
        try {
          if (payload && payload.protocol) await this._setCustomProxy(payload);
          await this.applyToAllPartitions();
        } catch (err) {
          const message = err && err.message ? err.message : 'Invalid custom proxy.';
          this.mode = 'system';
          this._resetStats();
          this.error = message;
          await this.setProxySystemEverywhere();
          this._broadcast({ error: this.error, mode: 'system', status: 'stopped', exitIp: null });
          return { success: false, reason: 'invalid_custom_proxy', mode: this.mode, error: this.error };
        }
      }

      this._broadcast({ mode: this.mode });
      return { success: true, mode: this.mode };
    });
  }

  /* ---------------- Tor (manual) ---------------- */
  async toggleTor(enabled) {
    return this.lock.run(async () => {
      if (enabled) {
        if (this.mode !== 'tor') {
          if (this.mode === 'key') await this._stopSingBox();
        }
        this._torCancelRequested = false;
        const result = await this.torManager.start();

        // Explicit Cancel while connecting is a user stop, not a failure.
        if (this._torCancelRequested) {
          this._torCancelRequested = false;
          this.mode = 'system';
          await this.setProxySystemEverywhere();
          this._resetStats();
          this._broadcast({ mode: 'system', status: 'stopped', exitIp: null, error: null, torBootstrapped: 0 });
          return { success: true, status: 'stopped', mode: 'system', cancelled: true };
        }

        if (!result.success) {
          const reason = result.reason || 'tor_failed';
          this.mode = 'system';
          await this.setProxySystemEverywhere();
          this._resetStats();
          this.error = reason === 'binary_missing'
            ? 'Tor binary is not available. Add it under resources/tor/<platform>-<arch>/ or install Tor.'
            : (result.error || 'Tor failed to start.');
          this._broadcast({ error: this.error, mode: 'system', status: 'stopped', exitIp: null });
          return { success: false, reason, status: this.torManager.getStatus().status, mode: this.mode, error: this.error };
        }
        this.mode = 'tor';
        this._resetStats();
        await this.applyToAllPartitions();
        this._broadcast({ mode: 'tor' });
        return { success: true, status: 'running', mode: 'tor' };
      }

      // OFF -> stop immediately, revert to system.
      await this.torManager.stop();
      if (this.mode === 'tor') {
        this.mode = 'system';
      }
      await this.setProxySystemEverywhere();
      this._resetStats();
      this._broadcast({ mode: this.mode, status: 'stopped', exitIp: null, error: null });
      return { success: true, status: 'stopped', mode: this.mode, exitIp: null };
    });
  }

  /**
   * Cancel an in-flight Tor bootstrap without waiting behind the serialized
   * start lock. This intentionally bypasses `this.lock`; toggleTor() observes
   * `_torCancelRequested` and performs the final system reset.
   */
  cancelTor() {
    this._torCancelRequested = true;
    return this.torManager.cancel();
  }

  restartTor() {
    return this.lock.run(async () => {
      this._torCancelRequested = false;
      const result = await this.torManager.restart();
      if (this._torCancelRequested) {
        this._torCancelRequested = false;
        this.mode = 'system';
        await this.setProxySystemEverywhere();
        this._resetStats();
        this._broadcast({ mode: 'system', status: 'stopped', exitIp: null, error: null, torBootstrapped: 0 });
        return { success: true, status: 'stopped', mode: 'system', cancelled: true };
      }
      if (!result.success) {
        this.mode = 'system';
        await this.setProxySystemEverywhere();
        this._resetStats();
        this.error = result.reason === 'binary_missing'
          ? 'Tor binary is not available.'
          : (result.error || 'Tor restart failed.');
        this._broadcast({ error: this.error, mode: 'system', status: 'stopped', exitIp: null });
        return { success: false, reason: result.reason, status: result.status, error: this.error };
      }
      this.mode = 'tor';
      await this.applyToAllPartitions();
      this._broadcast({ mode: 'tor' });
      return { success: true, status: result.status, mode: 'tor' };
    });
  }

  /* ---------------- routing scope ---------------- */
  setRoutingScope(scope) {
    return this.lock.run(async () => {
      const next = scope === 'all' || scope === true ? 'all' : 'proxy-platforms';
      this.routingScope = next;
      sessionStore.setPref(SCOPE_PREF, next);
      await this.applyToAllPartitions();
      this._broadcast({ routingScope: next });
      return { success: true, routingScope: next };
    });
  }

  /* ---------------- custom proxy ---------------- */
  _loadCustomProxy() {
    try {
      const raw = sessionStore.getSecurePref(CUSTOM_PREF, null);
      if (raw && raw.host && raw.port) return raw;
    } catch { /* ignore */ }
    return null;
  }

  _setCustomProxy(input) {
    const protocol = input.protocol === 'http' ? 'http' : 'socks5';
    const host = String(input.host || '').trim();
    const port = Number(input.port);
    if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
      throw new Error('Custom proxy requires a valid host and port (1-65535).');
    }
    // Omitted username/password fields keep the previously saved credentials
    // so reconnecting without retyping a password never wipes it.
    const prev = this.customProxy;
    this.customProxy = {
      protocol, host, port,
      username: input.username !== undefined ? String(input.username || '') : (prev?.username || ''),
      password: input.password !== undefined ? String(input.password || '') : (prev?.password || ''),
    };
    // in-memory creds for Electron `login`
    this._proxyAuth = {
      username: this.customProxy.username,
      password: this.customProxy.password,
      host,
      port,
    };
    // persist encrypted; never log
    sessionStore.setSecurePref(CUSTOM_PREF, this.customProxy);
    return this._sanitizeCustom(this.customProxy);
  }

  setCustomProxy(input) {
    return this.lock.run(async () => {
      const sanitized = this._setCustomProxy(input);
      if (this.mode === 'custom') await this.applyToAllPartitions();
      this._broadcast({ custom: sanitized });
      return { success: true, custom: sanitized };
    });
  }

  /* ---------------- Electron `login` (proxy auth) ---------------- */
  handleProxyLogin(event, authInfo, callback) {
    try {
      if (!authInfo || !authInfo.isProxy) return false;
      const host = authInfo.host || '';
      const port = authInfo.port || null;
      const username = this._proxyAuth.username || '';
      const password = this._proxyAuth.password || '';
      // Only answer when we actually have credentials.
      if (!username && !password) return false;
      // Match host when known; otherwise answer any proxy challenge.
      if (this._proxyAuth.host && host && this._proxyAuth.host !== host) return false;
      event.preventDefault();
      callback(username, password);
      return true;
    } catch {
      return false;
    }
  }

  /* ---------------- key profiles (encrypted) ---------------- */
  _getKeyProfiles() {
    try { return sessionStore.getSecurePref(KEYS_PREF, []) || []; } catch { return []; }
  }

  listKeyProfiles() {
    return this._getKeyProfiles().map((p) => ({
      id: p.id, name: p.name, protocol: p.protocol, tag: p.tag || '',
      server: p.server, serverPort: p.server_port, createdAt: p.createdAt,
      active: p.id === this.activeKeyId,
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
    sessionStore.setSecurePref(KEYS_PREF, profiles); // safeStorage-encrypted
    if (!this.activeKeyId) this.activeKeyId = id;
    sessionStore.setPref(ACTIVE_KEY_PREF, this.activeKeyId);
    this._broadcast({ key: { ...this.getState().key, activeKeyId: this.activeKeyId } });
    return { success: true, profile: { id, name: profile.name, protocol: profile.protocol, server: profile.server, serverPort: profile.server_port } };
  }

  deleteKeyProfile(id) {
    let profiles = this._getKeyProfiles();
    profiles = profiles.filter((p) => p.id !== id);
    sessionStore.setSecurePref(KEYS_PREF, profiles);
    if (this.activeKeyId === id) {
      this.activeKeyId = profiles.length ? profiles[0].id : null;
      sessionStore.setPref(ACTIVE_KEY_PREF, this.activeKeyId);
    }
    this._broadcast({ key: { ...this.getState().key, activeKeyId: this.activeKeyId } });
    return { success: true, activeKeyId: this.activeKeyId };
  }

  setActiveKey(id) {
    return this.lock.run(async () => {
      const profiles = this._getKeyProfiles();
      if (!profiles.some((p) => p.id === id)) return { success: false, error: 'Key profile not found' };
      this.activeKeyId = id;
      sessionStore.setPref(ACTIVE_KEY_PREF, id);
      if (this.mode === 'key') {
        await this._stopSingBox();
        const started = await this._startSingBoxForActiveKey({});
        if (!started.success) { this._broadcast({ error: started.error }); return { success: false, error: started.error }; }
        await this.applyToAllPartitions();
      }
      this._broadcast({ key: { ...this.getState().key, activeKeyId: id } });
      return { success: true, activeKeyId: id };
    });
  }

  /* ---------------- sing-box lifecycle (same serialized lock) ---------------- */
  _activeKeyProfile() {
    const profiles = this._getKeyProfiles();
    return profiles.find((p) => p.id === this.activeKeyId) || null;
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
      try { fs.chmodSync(tmpPath, 0o600); } catch { /* best effort */ }
    }
    fs.renameSync(tmpPath, configPath);
    if (process.platform !== 'win32') {
      try { fs.chmodSync(configPath, 0o600); } catch { /* best effort */ }
    }
  }

  _removeSingBoxConfigSync() {
    const configPath = this.singBoxConfigPath || this._singBoxConfigPath();
    this.singBoxConfigPath = null;
    try { fs.rmSync(configPath, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(`${configPath}.tmp`, { force: true }); } catch { /* ignore */ }
  }

  async _startSingBoxForActiveKey(payload = {}) {
    // If caller passed a raw key, validate + use it ephemerally.
    let profile = null;
    if (payload && (payload.key || payload.uri)) {
      const parsed = parseAccessKey(payload.key || payload.uri);
      if (!parsed.ok) return { success: false, reason: 'invalid_key', error: parsed.error };
      profile = parsed.value;
    } else {
      const saved = this._activeKeyProfile();
      if (saved) {
        const parsed = parseAccessKey(saved.rawUri);
        if (!parsed.ok) return { success: false, reason: 'invalid_key', error: parsed.error };
        profile = parsed.value;
      }
    }
    if (!profile) return { success: false, reason: 'no_key', error: 'No access key selected. Paste or select a key profile.' };
    return this._startSingBox(profile);
  }

  async _startSingBox(profile) {
    await this._stopSingBox();

    this.singBoxStatus = 'starting';
    this.singBoxError = null;
    this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'starting' } });

    const binary = await resolveSingBoxBinary();
    if (!binary.path) {
      this.singBoxStatus = 'binary_missing';
      this.singBoxError = 'sing-box binary not found. Install sing-box (resources/sing-box/<platform>-<arch>/sing-box[.exe], or `sing-box` in PATH).';
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'binary_missing' } });
      return { success: false, reason: 'binary_missing', error: this.singBoxError };
    }

    // local free port
    const port = await getAvailablePort(0, '127.0.0.1');

    // runtime config in userData/proxy/sing-box-config.json (0600 on POSIX)
    const configDir = this._singBoxConfigDir();
    fs.mkdirSync(configDir, { recursive: true, mode: 0o700 });
    if (process.platform !== 'win32') {
      try { fs.chmodSync(configDir, 0o700); } catch { /* best effort */ }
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
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed' } });
      return { success: false, reason: 'config_write_failed', error: this.singBoxError };
    }

    let child;
    try {
      const { spawn } = require('node:child_process');
      child = spawn(binary.path, ['run', '-c', configPath], { detached: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      this._removeSingBoxConfigSync();
      this.singBoxStatus = 'failed';
      this.singBoxError = err && err.message;
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed' } });
      return { success: false, reason: 'spawn_failed', error: this.singBoxError };
    }

    this.singBoxChild = child;
    this.singBoxPort = port;

    child.on('error', (err) => {
      if (this.singBoxChild !== child) return;
      this._removeSingBoxConfigSync();
      this.singBoxStatus = 'failed';
      this.singBoxError = err && err.message;
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed' } });
    });
    child.on('close', (code) => {
      if (this.singBoxChild === child) {
        this.singBoxChild = null;
        this._removeSingBoxConfigSync();
        if (this.singBoxStatus === 'running' || this.singBoxStatus === 'starting') {
          this.singBoxStatus = 'stopped';
          this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'stopped' } });
        }
      }
    });
    // swallow child output; never log raw keys
    child.stdout?.on('data', () => {});
    child.stderr?.on('data', () => {});

    // Wait briefly for the local SOCKS inbound to accept TCP.
    const ready = await this._waitForSocks(port, 8000);
    if (!ready) {
      await this._stopSingBox();
      this.singBoxStatus = 'failed';
      this.singBoxError = 'sing-box started but local SOCKS port did not open.';
      this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'failed' } });
      return { success: false, reason: 'not_ready', error: this.singBoxError };
    }

    this.singBoxStatus = 'running';
    this._broadcast({ key: { ...this.getState().key, singBoxStatus: 'running', singBoxPort: port } });
    return { success: true, port };
  }

  async _waitForSocks(port, timeoutMs) {
    const { isPortOpen } = require('./processUtils');
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await isPortOpen(port, '127.0.0.1', 300)) return true;
      await new Promise((r) => setTimeout(r, 150));
    }
    return false;
  }

  async _stopSingBox() {
    const child = this.singBoxChild;
    this.singBoxChild = null;
    this.singBoxPort = null;
    if (child) await terminateChild(child, { graceMs: 2500 });
    this._removeSingBoxConfigSync();
    this.singBoxStatus = 'stopped';
    this.singBoxError = null;
  }

  killSync() {
    killChildSync(this.singBoxChild);
    this.singBoxChild = null;
    this.singBoxPort = null;
    this._removeSingBoxConfigSync();
    this.torManager.killSync();
  }

  /* ---------------- test connection / check IP ---------------- */
  async testConnection() {
    this.checking = true;
    this._broadcast({ checking: true });
    const tempName = 'temp:net-check';
    let temp;
    const startedAt = Date.now();
    try {
      temp = session.fromPartition(tempName, { cache: false });
      // apply the currently active routed proxy explicitly
      const probeConfig = this._probeProxyConfig();
      try { await temp.setProxy(probeConfig); } catch { /* ignore */ }

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let data = null;
      try {
        const response = await net.fetch('https://ipinfo.io/json', { session: temp, signal: controller.signal });
        if (response.ok) data = await response.json();
      } catch { /* fall through to ipify */ }
      finally { clearTimeout(timeout); }

      let ip = data && data.ip ? String(data.ip) : null;
      let country = data && (data.country || data.country_code) ? String(data.country) : null;
      let countryCode = data && data.country ? String(data.country) : null;
      let city = data && data.city ? String(data.city) : null;

      if (!ip) {
        const controller2 = new AbortController();
        const t2 = setTimeout(() => controller2.abort(), 10000);
        try {
          const resp = await net.fetch('https://api.ipify.org/?format=json', { session: temp, signal: controller2.signal });
          if (resp.ok) { const j = await resp.json(); ip = j && j.ip ? String(j.ip) : null; }
        } catch { /* ignore */ } finally { clearTimeout(t2); }
      }

      const latencyMs = Date.now() - startedAt;
      const success = Boolean(ip);
      this.exitIp = ip;
      this.country = country || countryCode || null;
      this.latencyMs = latencyMs;
      this.checking = false;
      const result = {
        success,
        exitIp: ip, ip,
        country: country || null, countryCode: countryCode || null, city: city || null,
        latencyMs,
        error: success ? null : 'Could not reach the exit-IP service through the active route.',
      };
      this._broadcast({ checking: false, exitIp: ip, country: this.country, latencyMs });
      return result;
    } catch (err) {
      this.checking = false;
      const result = { success: false, exitIp: null, ip: null, country: null, latencyMs: Date.now() - startedAt, error: err && err.message ? String(err.message) : 'Test connection failed' };
      this._broadcast({ checking: false, ...result });
      return result;
    } finally {
      if (temp) {
        try { await temp.setProxy(this._offProxyConfig()); } catch { /* ignore */ }
        try { await temp.clearStorageData(); } catch { /* ignore */ }
      }
    }
  }

  _probeProxyConfig() {
    if (this.mode === 'system') return this._offProxyConfig();
    if (this.mode === 'tor') {
      const t = this.torManager.getStatus();
      return t.status === 'running' ? { mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${t.torPort}` } : this._offProxyConfig();
    }
    if (this.mode === 'key') {
      return this.singBoxStatus === 'running' && this.singBoxPort ? { mode: 'fixed_servers', proxyRules: `socks5://127.0.0.1:${this.singBoxPort}` } : this._offProxyConfig();
    }
    if (this.mode === 'custom') {
      const c = this.customProxy;
      return c && c.host && c.port ? { mode: 'fixed_servers', proxyRules: `${c.protocol}://${c.host}:${c.port}` } : this._offProxyConfig();
    }
    return this._offProxyConfig();
  }

  /* ---------------- shutdown ---------------- */
  async shutdown() {
    // Cancel bypasses the serialized lock so an in-flight bootstrap is killed
    // immediately instead of blocking quit for up to the bootstrap timeout.
    try { await this.torManager.cancel(); } catch { /* ignore */ }
    const result = await this.lock.run(async () => {
      try { await this.torManager.stop(); } catch { /* ignore */ }
      try { await this._stopSingBox(); } catch { /* ignore */ }
    });
    this._removeSingBoxConfigSync();
    return result;
  }
}

const networkManager = new NetworkManager();

// `redact` re-exported for callers that log proxy rules.
module.exports = { networkManager, NetworkManager, MODES, ROUTING_SCOPES, redact, redactKeyProfile };
