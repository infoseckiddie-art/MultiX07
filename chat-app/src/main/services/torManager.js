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

const { spawn } = require('node:child_process');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');

const {
  SerialLock,
  getAvailablePort,
  waitForPortFree,
  isPortOpen,
  terminateChild,
  killChildSync,
} = require('./processUtils');

// Dedicated app SOCKS port. 9050 is intentionally avoided because the Linux
// system `tor` service (and Tor Browser) commonly own it. If 9150 is taken we
// still fall back to an OS-assigned free loopback port.
const SOCKS_PORT = 9150;
const SOCKS_HOST = '127.0.0.1';
const BOOTSTRAP_TIMEOUT_MS = 45000;
const KILL_GRACE_MS = 2500;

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
  return app.isPackaged ? process.resourcesPath : app.getAppPath();
}

function torResourceDir() {
  return path.join(resourcesRoot(), 'tor', platformDir());
}

function torBinaryPath() {
  return path.join(torResourceDir(), binaryName());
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
  const config = [
    '# Managed by MultiX. Do not edit while the app is running.',
    'ClientOnly 1',
    `GeoIPFile ${geoipPath()}`,
    `GeoIPv6File ${geoip6Path()}`,
    'CircuitBuildTimeout 30',
    'KeepalivePeriod 60',
    'NewCircuitPeriod 30',
  ].join('\n') + '\n';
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
    killChildSync(this.child || this.process);
    this.child = null;
    this.process = null;
  }

  /* ---- internals ---- */
  async _start() {
    if (this.child && this.status === 'running') {
      return { success: true, status: this.status, binary: this.binary };
    }

    // Ensure no leftover child before spawning (inside the lock).
    if (this.child) await this._stopChild();
    this._readers = [];

    // Re-resolve each start so a binary installed after launch is picked up.
    this.binary = resolveTorBinary();
    if (!this.isBinaryAvailable()) {
      this.status = 'unavailable';
      this._emit({ status: 'unavailable', reason: 'binary_missing' });
      return { success: false, reason: 'binary_missing', binary: this.binary, status: this.status };
    }

    // Dedicated 9150; auto-fallback to a free loopback port if occupied.
    this.torPort = await getAvailablePort(SOCKS_PORT, SOCKS_HOST);
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.lastError = null;
    this.stoppingIntentionally = false;
    this.status = 'starting';
    this._startedAt = Date.now();
    this._emit({ status: 'starting' });

    generateTorrc(this.torPort);

    // Clear a stale Tor data lock from a previous crash (we already
    // serialize, so no other instance of this app owns it).
    try {
      const lockFile = path.join(torDataDir(), 'lock');
      if (fs.existsSync(lockFile)) fs.rmSync(lockFile, { force: true });
    } catch { /* ignore */ }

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
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const message = err && err.message ? err.message : 'Failed to spawn Tor.';
      this.status = 'failed';
      this.lastError = message;
      this._emit({ status: 'failed', error: message });
      return { success: false, status: 'failed', error: message };
    }

    this.child = child;
    this.process = child;

    this._closePromise = new Promise((resolve) => { this._closeResolve = resolve; });
    child.once('close', () => { this._closeResolve?.(); });

    const readyPromise = new Promise((resolve) => {
      let resolved = false;
      const finish = (ok) => { if (!resolved) { resolved = true; resolve(ok); } };

      const handleLine = (rawLine) => {
        const line = String(rawLine || '').trim();
        if (!line) return;

        const match = line.match(/Bootstrapped\s+(\d+)%/);
        if (match) {
          const percent = Math.max(0, Math.min(100, parseInt(match[1], 10)));
          this.bootstrapped = percent;
          if (percent >= 100 && this.status === 'starting') {
            this.status = 'running';
            this._emit({ status: 'running', torBootstrapped: 100 });
            // Fetch exit IP asynchronously in background; never block.
            this._fetchExitIpAsync();
            finish(true);
          } else {
            this._emit({ status: this.status === 'running' ? 'running' : 'starting', torBootstrapped: percent });
          }
          return;
        }

        // Keep the last meaningful warning/error so a failed startup can be
        // surfaced to the UI instead of silently hanging at 0%.
        if (/\[(warn|err)\]/i.test(line)
          || /problem bootstrapping|failed to|permission denied|address already in use|no such file|unsupported/i.test(line)) {
          this.lastError = line;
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
        finish(false);
      });

      child.once('close', (code) => {
        const intentional = this.stoppingIntentionally;
        if (this.child === child) { this.child = null; this.process = null; }
        if (!intentional) {
          const wasActive = this.status === 'running' || this.status === 'starting';
          if (wasActive) {
            const message = this.lastError || (this.bootstrapped >= 100
              ? `Tor exited unexpectedly (code ${code ?? 'unknown'}).`
              : `Tor exited before bootstrapping finished (code ${code ?? 'unknown'}).`);
            // Unexpected exit after bootstrap -> stopped; during startup -> failed.
            this.status = this.bootstrapped >= 100 ? 'stopped' : 'failed';
            this.exitIp = null;
            if (this.status === 'failed') this.lastError = message;
            this._emit({ status: this.status, exitIp: null, code, error: message });
          }
        }
        finish(intentional ? false : this.status === 'running');
      });

      // Bounded readiness fallback: don't hang forever. Only mark
      // running if the process is alive AND the SOCKS port accepts TCP.
      const timeout = setTimeout(async () => {
        if (resolved) return;
        try {
          const alive = child.exitCode === null && !child.killed;
          const portOpen = alive ? await isPortOpen(this.torPort, SOCKS_HOST) : false;
          if (alive && portOpen) {
            if (this.status === 'starting') {
              this.status = 'running';
              this._emit({ status: 'running', torBootstrapped: this.bootstrapped });
              this._fetchExitIpAsync();
            }
            finish(true);
          } else {
            this.lastError = this.lastError || (alive
              ? `Tor did not finish bootstrapping within ${Math.round(BOOTSTRAP_TIMEOUT_MS / 1000)}s.`
              : 'Tor process exited before bootstrapping finished.');
            if (!this.stoppingIntentionally) {
              this.status = 'failed';
              this._emit({ status: 'failed', error: this.lastError });
            }
            finish(false);
          }
        } catch {
          finish(false);
        }
      }, BOOTSTRAP_TIMEOUT_MS);
      timeout.unref?.();
      child.once('close', () => clearTimeout(timeout));
    });

    const ok = await readyPromise;

    if (!ok && this.status !== 'running' && !this.stoppingIntentionally) {
      // Couldn't confirm bootstrap; don't leave a half-started process.
      await this._stopChild();
      if (this.status === 'starting') {
        this.status = 'failed';
        this.lastError = this.lastError || 'Tor failed to start.';
        this._emit({ status: 'failed', error: this.lastError });
      }
    }

    return {
      success: this.status === 'running',
      status: this.status,
      binary: this.binary,
      torPort: this.torPort,
      error: this.status === 'running' ? null : (this.lastError || undefined),
    };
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
  }

  /* ---- exit IP (background; never blocks toggle) ---- */
  async _fetchExitIpAsync() {
    try {
      const { session, net } = require('electron');
      const checkSession = session.fromPartition('temp:tor-exit-ip', { cache: false });
      await checkSession.setProxy({ mode: 'fixed_servers', proxyRules: `socks5://${SOCKS_HOST}:${this.torPort}` });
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
  platformDir,
  torrcPath,
  torDataDir,
};
