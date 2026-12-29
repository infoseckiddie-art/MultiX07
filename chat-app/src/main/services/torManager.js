/* =============================================================
   main/services/torManager.js
   Cross-platform Tor Expert Bundle process manager.

   STRICT MANUAL-ONLY LIFECYCLE
   - Never auto-starts; start() is only called on explicit user ON.
   - All start()/stop()/restart() calls are serialized through one
     async lock queue; rapid clicks can never race tor/data/lock or
     the SOCKS port.
   - start(): immediate 'starting'; dynamic loopback port (prefer
     9150, auto-fallback to a free port); streams
     `Bootstrapped (\d+)%` progress; emits `network:status-changed`;
     fetches exitIp asynchronously in background once 100%
     bootstrapped (never blocks the UI toggle); does NOT block on
     exitIp.
   - stop(): stoppingIntentionally = true; SIGTERM then 2.5s
     SIGKILL (POSIX) / `taskkill /PID <pid> /T /F` (Windows); awaits
     `close`; verifies the port is free; clears exitIp = null; emits
     status 'stopped' (NEVER 'failed' on user stop).
   - binary missing -> { success:false, reason:'binary_missing' },
     status 'unavailable', app keeps working.
   - killed on before-quit + will-quit via networkManager.shutdown().

   Binary: bundled resources/tor/<os>-<arch>/tor(.exe), else `tor` on PATH
   torrc:  app.getPath('userData')/tor/torrc
           app.getPath('userData')/tor/torrc-defaults (empty, ignores system)
   data:   app.getPath('userData')/tor/data
   Socks:  127.0.0.1:9150 (or a free fallback port); logs to stdout/stderr
============================================================= */

const { spawn, spawnSync } = require('node:child_process');
const { app } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const {
  SerialLock,
  getAvailablePort,
  waitForPortFree,
  terminateChild,
  killChildSync,
} = require('./processUtils');
const { probeSocks5Https } = require('./socksProbe');
const processRegistry = require('./processRegistry');

// Dedicated app SOCKS port. 9050 is intentionally avoided because the Linux
// system `tor` service (and Tor Browser) commonly own it. If 9150 is taken we
// still fall back to an OS-assigned free loopback port.
const SOCKS_PORT = 9150;
const SOCKS_HOST = '127.0.0.1';
const BOOTSTRAP_TIMEOUT_MS = (() => {
  const raw = Number(process.env.MULTIX_TOR_BOOTSTRAP_TIMEOUT_MS);
  return Number.isFinite(raw) && raw >= 10000 && raw <= 300000 ? raw : 90000;
})();
const KILL_GRACE_MS = 2500;
const TOR_BUNDLE_BASE_URL = 'https://dist.torproject.org/torbrowser';
const TOR_BUNDLE_VERSION_FALLBACKS = ['14.5.4', '14.5.3', '14.0.4', '13.5.2'];

function platformDir() {
  switch (process.platform) {
    case 'win32':
      return 'win32-x64';
    case 'darwin':
      return process.arch === 'arm64' ? 'darwin-arm64' : 'darwin-x64';
    case 'linux':
      return 'linux-x64';
    default:
      return 'linux-x64';
  }
}

function binaryName() {
  return process.platform === 'win32' ? 'tor.exe' : 'tor';
}

function resourcesRoot() {
  return app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), 'resources');
}

function torResourceDir() {
  return path.join(resourcesRoot(), 'tor', platformDir());
}

function torBinaryPath() {
  return path.join(torResourceDir(), binaryName());
}

function torUserDataBinaryPath() {
  return path.join(app.getPath('userData'), 'bin', binaryName());
}

function isExecutableFile(candidate) {
  try {
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isFile()) return false;
    if (process.platform !== 'win32') fs.accessSync(candidate, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Prefer the bundled Expert Bundle binary, then an explicit override, then a
 * `tor` found on PATH (common in Linux dev installs / system packages). The
 * bundled path is returned as a last resort so error messages stay useful.
 */
function resolveTorBinary() {
  const bundled = torBinaryPath();

  // A bundled binary extracted from a zip can lose its executable bit.
  if (process.platform !== 'win32') {
    try {
      if (fs.existsSync(bundled) && fs.statSync(bundled).isFile()) {
        try { fs.accessSync(bundled, fs.constants.X_OK); }
        catch { fs.chmodSync(bundled, 0o755); }
      }
    } catch { /* ignore */ }
  }
  if (isExecutableFile(bundled)) return bundled;

  const override = process.env.MULTIX_TOR_BINARY;
  if (override && isExecutableFile(override)) return override;

  const installed = torUserDataBinaryPath();
  if (isExecutableFile(installed)) return installed;

  const name = binaryName();
  const dirs = [
    ...String(process.env.PATH || '').split(path.delimiter).filter(Boolean),
    // GUI-launched apps often have a minimal PATH that omits sbin dirs.
    '/usr/local/bin', '/usr/bin', '/usr/sbin', '/sbin',
    '/opt/homebrew/bin', '/opt/local/bin',
  ];
  for (const dir of dirs) {
    const candidate = path.join(dir, name);
    if (isExecutableFile(candidate)) return candidate;
  }
  return bundled;
}

async function fetchWithTimeout(url, timeoutMs = 120000, signal = null) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onAbort = () => { try { controller.abort(); } catch { /* ignore */ } };
  if (signal) {
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  try {
    return await fetch(url, {
      headers: { 'User-Agent': 'MultiX' },
      redirect: 'follow',
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

function compareTorVersions(a, b) {
  const left = String(a).split('.').map((n) => Number(n) || 0);
  const right = String(b).split('.').map((n) => Number(n) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    if ((left[i] || 0) !== (right[i] || 0)) return (left[i] || 0) < (right[i] || 0) ? 1 : -1;
  }
  return 0;
}

async function discoverTorBundleVersions(signal) {
  const envVersion = String(process.env.MULTIX_TOR_BUNDLE_VERSION || '').trim();
  if (envVersion) return [envVersion];
  try {
    const response = await fetchWithTimeout(`${TOR_BUNDLE_BASE_URL}/`, 15000, signal);
    if (response.ok) {
      const html = await response.text();
      const versions = Array.from(html.matchAll(/href="(\d+\.\d+(?:\.\d+)?)\/"/g), (m) => m[1]);
      const unique = Array.from(new Set(versions)).sort(compareTorVersions);
      if (unique.length) return unique.slice(0, 4);
    }
  } catch (err) {
    console.warn('[Tor] bundle version discovery failed:', err && err.message ? err.message : String(err));
  }
  return TOR_BUNDLE_VERSION_FALLBACKS.slice();
}

function torBundleAssetNames(version) {
  const osName = process.platform === 'win32' ? 'windows' : (process.platform === 'darwin' ? 'macos' : 'linux');
  const arches = process.arch === 'arm64' ? ['aarch64', 'arm64'] : ['x86_64', 'amd64'];
  const names = [];
  for (const arch of arches) names.push(`tor-expert-bundle-${osName}-${arch}-${version}.tar.gz`);
  return names;
}

function findExtractedTorBinary(root) {
  const wanted = new Set([binaryName(), 'tor', 'tor.exe']);
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (entry.isFile() && wanted.has(entry.name.toLowerCase())) return fullPath;
    }
  }
  return null;
}

async function downloadTorBundle(signal = null) {
  if (!['linux', 'win32', 'darwin'].includes(process.platform)) {
    throw new Error('unsupported platform');
  }
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'multix-tor-'));
  const binDir = path.dirname(torUserDataBinaryPath());
  const destPath = torUserDataBinaryPath();
  let lastError = null;
  try {
    const urls = [];
    const override = String(process.env.MULTIX_TOR_BUNDLE_URL || '').trim();
    if (override) {
      urls.push(override);
    } else {
      const base = String(process.env.MULTIX_TOR_MIRROR || TOR_BUNDLE_BASE_URL).replace(/\/+$/, '');
      const versions = await discoverTorBundleVersions(signal);
      for (const version of versions) {
        for (const name of torBundleAssetNames(version)) {
          urls.push(`${base}/${version}/${name}`);
        }
      }
    }

    for (const url of urls) {
      if (signal && signal.aborted) throw new Error('download cancelled');
      let archivePath = '';
      try {
        const response = await fetchWithTimeout(url, 180000, signal);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = Buffer.from(await response.arrayBuffer());
        const safeName = path.basename(new URL(url).pathname) || 'tor-expert-bundle.tar.gz';
        archivePath = path.join(tempDir, `${Date.now()}-${safeName}`);
        fs.writeFileSync(archivePath, data);

        const extractDir = path.join(tempDir, `extract-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
        fs.mkdirSync(extractDir, { recursive: true });
        const tarCommand = process.platform === 'win32' ? 'tar.exe' : 'tar';
        const extracted = spawnSync(tarCommand, ['-xzf', archivePath, '-C', extractDir], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 120000,
        });
        if (extracted.error || extracted.status !== 0) throw new Error('Tor archive extraction failed');
        const sourcePath = findExtractedTorBinary(extractDir);
        if (!sourcePath) throw new Error('Tor binary not found in archive');

        fs.mkdirSync(binDir, { recursive: true });
        const tmpDest = `${destPath}.tmp`;
        fs.copyFileSync(sourcePath, tmpDest);
        if (process.platform !== 'win32') {
          try { fs.chmodSync(tmpDest, 0o755); } catch { /* ignore */ }
        }
        try { fs.rmSync(destPath, { force: true }); } catch { /* ignore */ }
        fs.renameSync(tmpDest, destPath);
        console.warn('[Tor] downloaded Tor Expert Bundle binary');
        return destPath;
      } catch (err) {
        lastError = err;
        console.warn(`[Tor] bundle download attempt failed (${url}): ${err && err.message ? err.message : String(err)}`);
      } finally {
        try { if (archivePath) fs.rmSync(archivePath, { force: true }); } catch { /* ignore */ }
      }
    }
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  throw lastError || new Error('Tor download failed');
}

function clearStaleDataLock() {
  try {
    const lockFile = path.join(torDataDir(), 'lock');
    if (fs.existsSync(lockFile)) fs.rmSync(lockFile, { force: true });
  } catch { /* ignore */ }
}

function torrcPath() {
  return path.join(app.getPath('userData'), 'tor', 'torrc');
}

function torrcDefaultsPath() {
  return path.join(app.getPath('userData'), 'tor', 'torrc-defaults');
}

function torDataDir() {
  return path.join(app.getPath('userData'), 'tor', 'data');
}

function commonResourceDir() {
  return path.join(resourcesRoot(), 'tor', 'common');
}

function geoipPath() {
  return path.join(commonResourceDir(), 'geoip');
}

function geoip6Path() {
  return path.join(commonResourceDir(), 'geoip6');
}

function generateTorrc(socksPort = SOCKS_PORT) {
  const dir = path.dirname(torrcPath());
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(torDataDir(), { recursive: true });

  // SocksPort / DataDirectory / Log are passed on the command line so they
  // always win over any system torrc. Keep only the remaining tunables here.
  const configLines = [
    '# Managed by MultiX. Do not edit while the app is running.',
    'ClientOnly 1',
  ];
  if (fs.existsSync(geoipPath())) configLines.push(`GeoIPFile ${geoipPath()}`);
  if (fs.existsSync(geoip6Path())) configLines.push(`GeoIPv6File ${geoip6Path()}`);
  configLines.push(
    'CircuitBuildTimeout 30',
    'KeepalivePeriod 60',
    'NewCircuitPeriod 30'
  );
  const config = configLines.join('\n') + '\n';
  fs.writeFileSync(torrcPath(), config);

  // An empty defaults torrc prevents /etc/tor/torrc (or the Tor Browser
  // defaults shipped in resources/) from injecting conflicting SocksPort,
  // DataDirectory, or Log directives.
  fs.writeFileSync(torrcDefaultsPath(), '# Managed by MultiX. Intentionally empty.\n');

  return torrcPath();
}

class TorManager {
  constructor() {
    this.process = null;            // alias child
    this.child = null;
    this.status = 'stopped';        // stopped | starting | running | failed | unavailable
    this.binary = resolveTorBinary();
    this.torPort = SOCKS_PORT;
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.lastError = null;
    this.stoppingIntentionally = false;
    this.lock = new SerialLock();
    this.emitter = null;            // (event, payload) => void, set by networkManager
    this._closePromise = null;
    this._closeResolve = null;
    this._startedAt = null;
    this._readers = [];
    this._logTail = [];
    this._lastExit = null;
    this._cancelToken = 0;
    this._downloadAbort = null;
    this._probeAbort = null;
  }

  /* ---- events ---- */
  setEmitter(fn) { this.emitter = typeof fn === 'function' ? fn : null; }

  _emit(payload = {}) {
    try {
      this.emitter?.('network:status-changed', {
        kind: 'tor',
        ...this.getStatus(),
        ...payload,
      });
    } catch { /* emitter must never crash tor */ }
  }

  /* ---- binary ---- */
  isBinaryAvailable() {
    try {
      return fs.existsSync(this.binary) && fs.statSync(this.binary).isFile();
    } catch {
      return false;
    }
  }

  /* ---- serialized API ---- */
  start() { return this.lock.run(() => this._start()); }
  stop() { return this.lock.run(() => this._stop()); }
  restart() { return this.lock.run(async () => { await this._stop(); return this._start(); }); }

  /**
   * Cancel an in-flight bootstrap immediately. Deliberately bypasses the
   * serialized start lock so the UI Cancel button is responsive while
   * `_start()` is still waiting on bootstrap progress.
   */
  async cancel() {
    this._cancelToken += 1;
    try { this._downloadAbort?.abort(); } catch { /* ignore */ }
    try { this._probeAbort?.abort(); } catch { /* ignore */ }
    this._downloadAbort = null;
    this._probeAbort = null;
    this.stoppingIntentionally = true;
    await this._stopChild();
    this.child = null;
    this.process = null;
    this.status = 'stopped';
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.lastError = null;
    try { this._closeResolve?.(); } catch { /* ignore */ }
    this.stoppingIntentionally = false;
    this._emit({ status: 'stopped', exitIp: null, torBootstrapped: 0 });
    return { success: true, status: 'stopped', exitIp: null };
  }

  /** Kill synchronously; used on will-quit after async shutdown. */
  killSync() {
    this._cancelToken += 1;
    try { this._downloadAbort?.abort(); } catch { /* ignore */ }
    try { this._probeAbort?.abort(); } catch { /* ignore */ }
    this._downloadAbort = null;
    this._probeAbort = null;
    this.stoppingIntentionally = true;
    const child = this.child || this.process;
    killChildSync(child);
    try { if (child && child.pid) processRegistry.unregisterChild(child.pid); } catch { /* ignore */ }
    this.child = null;
    this.process = null;
    this.status = 'stopped';
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.lastError = null;
    this.stoppingIntentionally = false;
  }

  /* ---- internals ---- */
  async _start() {
    const cancelToken = this._cancelToken;
    if (this.child && this.status === 'running') {
      const verified = await this._verifyEgress(cancelToken);
      if (verified.ok) {
        return { success: true, status: this.status, binary: this.binary };
      }
      console.warn('[Tor] cached process failed egress verification:', verified.error || 'unknown');
    }

    if (cancelToken !== this._cancelToken) {
      return { success: false, status: 'stopped', binary: this.binary, error: null };
    }

    // Ensure no leftover child before spawning (inside the lock).
    if (this.child) await this._stopChild();
    this._readers = [];
    this._logTail = [];
    this._lastExit = null;

    // Re-resolve each start so a binary installed after launch is picked up.
    this.binary = resolveTorBinary();
    if (!this.isBinaryAvailable()) {
      if (cancelToken !== this._cancelToken) {
        return { success: false, status: 'stopped', binary: this.binary, error: null };
      }
      this.status = 'starting';
      this.bootstrapped = 0;
      this.lastError = null;
      this._emit({ status: 'starting', torBootstrapped: 0, installing: true });
      const controller = new AbortController();
      this._downloadAbort = controller;
      try {
        await downloadTorBundle(controller.signal);
        this.binary = resolveTorBinary();
        if (!this.isBinaryAvailable()) throw new Error('Tor binary missing after download');
        console.warn(`[Tor] using Tor binary at ${this.binary}`);
      } catch (err) {
        if (cancelToken !== this._cancelToken || controller.signal.aborted) {
          return { success: false, status: 'stopped', binary: this.binary, error: null };
        }
        const message = 'Tor binary is not available and automatic download failed. Check your internet connection or install Tor.';
        console.error('[Tor] automatic download failed:', err && err.message ? err.message : String(err));
        this.status = 'failed';
        this.bootstrapped = 0;
        this.lastError = message;
        this._emit({ status: 'failed', reason: 'binary_missing', error: message, installing: false });
        return { success: false, reason: 'binary_missing', error: message, binary: this.binary, status: this.status };
      } finally {
        if (this._downloadAbort === controller) this._downloadAbort = null;
      }
    }

    if (cancelToken !== this._cancelToken) {
      return { success: false, status: 'stopped', binary: this.binary, error: null };
    }

    // Dedicated 9150; auto-fallback to a free loopback port if occupied.
    this.torPort = await getAvailablePort(SOCKS_PORT, SOCKS_HOST);
    if (cancelToken !== this._cancelToken) {
      return { success: false, status: 'stopped', binary: this.binary, error: null };
    }
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.lastError = null;
    this.stoppingIntentionally = false;
    this.status = 'starting';
    this._startedAt = Date.now();
    this._emit({ status: 'starting' });

    generateTorrc(this.torPort);

    if (cancelToken !== this._cancelToken) {
      return { success: false, status: 'stopped', binary: this.binary, error: null };
    }

    // Clear a stale Tor data lock from a previous crash (we already
    // serialize, so no other instance of this app owns it).
    clearStaleDataLock();

    // Command-line options always win over any system torrc. The empty
    // --defaults-torrc prevents /etc/tor/torrc from adding a second SocksPort
    // (e.g. the system service's 9050) or a conflicting DataDirectory/Log.
    const args = [
      '--defaults-torrc', torrcDefaultsPath(),
      '-f', torrcPath(),
      '--SocksPort', `${SOCKS_HOST}:${this.torPort}`,
      '--DataDirectory', torDataDir(),
      '--Log', 'notice stdout',
      '--Log', 'err stderr',
    ];

    let child;
    try {
      child = spawn(this.binary, args, {
        detached: false,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to spawn Tor.';
      console.error('[Tor] spawn failed:', message);
      this.status = 'failed';
      this.lastError = message;
      this._emit({ status: 'failed', error: message });
      return { success: false, status: 'failed', error: message };
    }

    this.child = child;
    this.process = child;
    try { processRegistry.registerChild('tor', child); } catch { /* best-effort */ }
    child.once('exit', () => {
      try { processRegistry.unregisterChild(child.pid); } catch { /* best-effort */ }
    });

    this._closePromise = new Promise((resolve) => { this._closeResolve = resolve; });
    child.once('close', () => { this._closeResolve?.(); });

    const outcome = await new Promise((resolve) => {
      let resolved = false;
      const finish = (result) => { if (!resolved) { resolved = true; resolve(result); } };

      const handleLine = (rawLine) => {
        const line = String(rawLine || '').trim();
        if (!line) return;
        this._logTail.push(line);
        if (this._logTail.length > 80) this._logTail.shift();

        const match = line.match(/Bootstrapped\s+(\d+)%/);
        if (match) {
          const percent = Math.max(0, Math.min(100, parseInt(match[1], 10)));
          this.bootstrapped = percent;
          this._emit({ status: this.status === 'running' ? 'running' : 'starting', torBootstrapped: percent });
          if (percent >= 100) finish({ phase: 'bootstrapped' });
          return;
        }

        // Keep the last meaningful warning/error so a failed startup can be
        // surfaced to the UI instead of silently hanging at 0%.
        if (/\[(?:warn|err)\]/i.test(line)
          || /problem bootstrapping|failed to|permission denied|address already in use|no such file|unsupported/i.test(line)) {
          this.lastError = line;
          console.warn(`[Tor] ${line}`);
        }
      };

      const attach = (stream) => {
        if (!stream) return;
        const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
        rl.on('line', handleLine);
        rl.on('error', () => { /* ignore */ });
        this._readers.push(rl);
      };
      attach(child.stdout);
      attach(child.stderr);

      child.once('error', (err) => {
        const message = err && err.message ? err.message : 'Failed to spawn Tor.';
        // eslint-disable-next-line no-console
        console.error('[Tor spawn error]', message);
        if (!this.stoppingIntentionally) {
          this.status = 'failed';
          this.lastError = message;
          this._emit({ status: 'failed', error: message });
        }
        finish({ phase: 'error', error: message });
      });

      child.once('close', (code) => {
        const intentional = this.stoppingIntentionally;
        this._lastExit = { code };
        if (this.child === child) { this.child = null; this.process = null; }
        if (!intentional) {
          console.error(`[Tor] exited unexpectedly code=${code}; tail=${this._logTail.slice(-8).join(' | ')}`);
          const wasRunning = this.status === 'running';
          const wasActive = wasRunning || this.status === 'starting';
          if (wasActive) {
            const message = this.lastError || (this.bootstrapped >= 100
              ? `Tor exited unexpectedly (code ${code ?? 'unknown'}).`
              : `Tor exited before bootstrapping finished (code ${code ?? 'unknown'}).`);
            // Unexpected exit after fully running -> stopped; during startup/verification -> failed.
            this.status = wasRunning ? 'stopped' : 'failed';
            this.exitIp = null;
            if (this.status === 'failed') this.lastError = message;
            this._emit({ status: this.status, exitIp: null, code, error: message });
          }
        }
        finish({ phase: 'exited', intentional, code });
      });

      // Bounded bootstrap wait. Never mark running just because the SOCKS
      // port accepts TCP: Tor opens SocksPort while still at 0-99%.
      const timeout = setTimeout(() => {
        const alive = child.exitCode === null && !child.killed;
        finish({ phase: 'timeout', alive });
      }, BOOTSTRAP_TIMEOUT_MS);
      timeout.unref?.();
      child.once('close', () => clearTimeout(timeout));
    });

    if (outcome.phase === 'bootstrapped') {
      this.status = 'starting';
      this._emit({ status: 'starting', torBootstrapped: 100 });
      // 100% bootstrap is necessary but not sufficient: verify real egress
      // through the Tor SocksPort before declaring Connected.
      const verified = await this._verifyEgress(cancelToken);
      if (this.status === 'stopped' || this.stoppingIntentionally) {
        return {
          success: false,
          status: 'stopped',
          binary: this.binary,
          torPort: this.torPort,
          error: null,
        };
      }
      const alive = Boolean(this.child) && !this.stoppingIntentionally;
      if (verified.ok && alive) {
        this.status = 'running';
        this.bootstrapped = 100;
        if (verified.ip) this.exitIp = verified.ip;
        this.lastError = null;
        this._emit({
          status: 'running',
          torBootstrapped: 100,
          exitIp: this.exitIp || null,
        });
        return { success: true, status: 'running', binary: this.binary, torPort: this.torPort, error: null };
      }
      const message = verified.ok
        ? 'Tor exited before egress verification completed.'
        : (verified.error || 'Tor egress verification failed.');
      await this._failAndStop(message);
      return {
        success: false,
        status: this.status,
        binary: this.binary,
        torPort: this.torPort,
        error: this.lastError,
      };
    }

    if (outcome.phase === 'timeout') {
      const percent = Math.max(0, Math.min(99, this.bootstrapped));
      const message = outcome.alive
        ? `Tor bootstrap stalled at ${percent}% — direct Tor may be blocked on this network.`
        : 'Tor process exited before bootstrapping finished.';
      console.warn('[Tor] bootstrap timeout:', message, this._logTail.slice(-5).join(' | '));
      await this._failAndStop(message);
      return {
        success: false,
        status: this.status,
        binary: this.binary,
        torPort: this.torPort,
        error: this.lastError,
      };
    }

    // Spawn error / unexpected exit during startup.
    if (!this.stoppingIntentionally && !outcome.intentional) {
      await this._stopChild();
      if (this.status === 'starting') {
        this.status = 'failed';
        this.lastError = this.lastError || outcome.error || 'Tor failed to start.';
        this._emit({ status: 'failed', error: this.lastError, torBootstrapped: this.bootstrapped });
      }
    }

    return {
      success: false,
      status: this.status,
      binary: this.binary,
      torPort: this.torPort,
      error: this.lastError || outcome.error || 'Tor failed to start.',
    };
  }

  async _failAndStop(message) {
    console.error('[Tor] start failed:', message);
    this.stoppingIntentionally = true;
    try { await this._stopChild(); } catch { /* ignore */ }
    clearStaleDataLock();
    this.stoppingIntentionally = false;
    this.status = 'failed';
    this.lastError = message;
    this.exitIp = null;
    this.country = null;
    this._emit({
      status: 'failed',
      error: message,
      torBootstrapped: this.bootstrapped,
    });
  }

  async _verifyEgress(cancelToken = this._cancelToken) {
    const targets = [
      { targetHost: 'api.ipify.org', path: '/?format=json' },
      { targetHost: 'www.cloudflare.com', path: '/cdn-cgi/trace' },
    ];
    const controller = new AbortController();
    this._probeAbort = controller;
    const isCancelled = () => cancelToken !== this._cancelToken || controller.signal.aborted;
    let lastError = null;
    try {
      for (const target of targets) {
        if (isCancelled()) return { ok: false, error: 'Tor egress probe cancelled' };
        try {
          const result = await probeSocks5Https({
            proxyHost: SOCKS_HOST,
            proxyPort: this.torPort,
            targetHost: target.targetHost,
            targetPort: 443,
            path: target.path,
            timeoutMs: 15000,
            signal: controller.signal,
          });
          if (result.status !== 200) {
            lastError = `Tor egress probe returned HTTP ${result.status}`;
            continue;
          }
          let ip = null;
          try {
            const data = JSON.parse(result.body);
            if (data && data.ip) ip = String(data.ip);
          } catch { /* trace endpoint is not JSON */ }
          if (!ip) {
            const match = result.body.match(/(?:^|\n)ip=([^\r\n]+)/);
            if (match) ip = match[1].trim();
          }
          return { ok: true, ip };
        } catch (err) {
          if (isCancelled()) return { ok: false, error: 'Tor egress probe cancelled' };
          lastError = err && err.message ? err.message : 'Tor egress probe failed';
        }
      }
      return { ok: false, error: lastError || 'Tor egress verification failed' };
    } finally {
      if (this._probeAbort === controller) this._probeAbort = null;
    }
  }

  async _stop() {
    this.stoppingIntentionally = true;
    await this._stopChild();

    // Verify the port is free.
    const port = this.torPort;
    const free = await waitForPortFree(port, SOCKS_HOST);
    if (!free) {
      // eslint-disable-next-line no-console
      console.warn(`[Tor] port ${port} still busy after stop`);
    }

    this.child = null;
    this.process = null;
    clearStaleDataLock();
    this.status = 'stopped';
    this.bootstrapped = 0;
    this.exitIp = null;      // EXIT IP: —
    this.country = null;
    this.lastError = null;
    this.stoppingIntentionally = false;

    const result = { success: true, status: 'stopped', exitIp: null };
    this._emit({ status: 'stopped', exitIp: null });
    return result;
  }

  async _stopChild() {
    for (const rl of this._readers) {
      try { rl.close(); } catch { /* ignore */ }
    }
    this._readers = [];

    const child = this.child || this.process;
    if (!child) return;
    await terminateChild(child, { graceMs: KILL_GRACE_MS });
    this.child = null;
    this.process = null;
    clearStaleDataLock();
  }

  /* ---- exit IP (background; never blocks toggle) ---- */
  async _fetchExitIpAsync() {
    try {
      const { session, net } = require('electron');
      const checkSession = session.fromPartition('temp:tor-exit-ip', { cache: false });
      await checkSession.setProxy({ mode: 'fixed_servers', proxyRules: `socks5://${SOCKS_HOST}:${this.torPort}` });
      try { await checkSession.closeAllConnections?.(); } catch { /* ignore */ }
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 12000);
      let ip = null;
      try {
        const response = await net.fetch('https://api.ipify.org/?format=json', { session: checkSession, signal: controller.signal });
        if (response.ok) {
          const data = await response.json();
          ip = data && data.ip ? String(data.ip) : null;
        }
      } finally {
        clearTimeout(t);
      }
      try { await checkSession.setProxy({ mode: 'direct' }); } catch { /* ignore */ }
      try { await checkSession.closeAllConnections?.(); } catch { /* ignore */ }
      try { await checkSession.clearStorageData(); } catch { /* ignore */ }

      if (ip && !this.stoppingIntentionally && this.status === 'running') {
        this.exitIp = ip;
        this._emit({ status: 'running', exitIp: ip });
      }
    } catch {
      // exit IP is best-effort; never fail Tor because of it.
    }
  }

  /* ---- status ---- */
  getSocksProxy() { return `${SOCKS_HOST}:${this.torPort}`; }
  getProxyRules() { return `socks5://${SOCKS_HOST}:${this.torPort}`; }

  getStatus() {
    return {
      status: this.status,
      binary: this.binary,
      available: this.isBinaryAvailable(),
      socks: `${SOCKS_HOST}:${this.torPort}`,
      torPort: this.torPort,
      bootstrapped: this.bootstrapped,
      exitIp: this.exitIp,
      country: this.country,
      // Only surface a stored diagnostic once startup has actually failed.
      error: this.status === 'failed' ? this.lastError : null,
      stoppingIntentionally: this.stoppingIntentionally,
    };
  }
}

const torManager = new TorManager();

module.exports = {
  torManager,
  TorManager,
  SOCKS_PORT,
  SOCKS_HOST,
  generateTorrc,
  torBinaryPath,
  torUserDataBinaryPath,
  platformDir,
  torrcPath,
  torDataDir,
};
