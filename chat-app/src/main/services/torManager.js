/* =============================================================
   main/services/torManager.js
   Cross-platform Tor Expert Bundle process manager.

   STRICT MANUAL-ONLY LIFECYCLE
   - Never auto-starts; start() is only called on explicit user ON.
   - All start()/stop()/restart() calls are serialized through one
     async lock queue; rapid clicks can never race tor/data/lock or
     the SOCKS port.
   - start(): immediate 'starting'; dynamic loopback port (prefer
     9050, auto-fallback to a free port); streams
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

   Binary: resources/tor/<os>-<arch>/tor(.exe)
   torrc:  app.getPath('userData')/tor/torrc
   data:   app.getPath('userData')/tor/data
============================================================= */

const { spawn } = require('node:child_process');
const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const {
  SerialLock,
  getAvailablePort,
  waitForPortFree,
  isPortOpen,
  terminateChild,
  killChildSync,
} = require('./processUtils');

const SOCKS_PORT = 9050;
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

function torrcPath() {
  return path.join(app.getPath('userData'), 'tor', 'torrc');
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
  const config = [
    `SocksPort ${SOCKS_HOST}:${socksPort}`,
    `DataDirectory ${torDataDir()}`,
    `ClientOnly 1`,
    `Log notice file ${path.join(dir, 'tor-notice.log')}`,
    `Log err file ${path.join(dir, 'tor-err.log')}`,
    `GeoIPFile ${geoipPath()}`,
    `GeoIPv6File ${geoip6Path()}`,
    `CircuitBuildTimeout 30`,
    `KeepalivePeriod 60`,
    `NewCircuitPeriod 30`,
  ].join('\n') + '\n';
  fs.writeFileSync(torrcPath(), config);
  return torrcPath();
}

class TorManager {
  constructor() {
    this.process = null;            // alias child
    this.child = null;
    this.status = 'stopped';        // stopped | starting | running | failed | unavailable
    this.binary = torBinaryPath();
    this.torPort = SOCKS_PORT;
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
    this.stoppingIntentionally = false;
    this.lock = new SerialLock();
    this.emitter = null;            // (event, payload) => void, set by networkManager
    this._closePromise = null;
    this._closeResolve = null;
    this._startedAt = null;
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

    if (!this.isBinaryAvailable()) {
      this.status = 'unavailable';
      this._emit({ status: 'unavailable', reason: 'binary_missing' });
      return { success: false, reason: 'binary_missing', binary: this.binary, status: this.status };
    }

    // Prefer 9050; auto-fallback to a free loopback port if occupied.
    this.torPort = await getAvailablePort(SOCKS_PORT, SOCKS_HOST);
    this.bootstrapped = 0;
    this.exitIp = null;
    this.country = null;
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

    let child;
    try {
      child = spawn(this.binary, ['-f', torrcPath()], {
        detached: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      this.status = 'failed';
      this._emit({ status: 'failed', error: err && err.message });
      return { success: false, status: 'failed', error: err && err.message };
    }

    this.child = child;
    this.process = child;

    this._closePromise = new Promise((resolve) => { this._closeResolve = resolve; });
    child.once('close', () => { this._closeResolve?.(); });

    const readyPromise = new Promise((resolve) => {
      let resolved = false;
      const finish = (ok) => { if (!resolved) { resolved = true; resolve(ok); } };

      const onOutput = (data) => {
        const text = String(data);
        // Stream `Bootstrapped N%` progress.
        const re = /Bootstrapped\s+(\d+)%/g;
        let match;
        while ((match = re.exec(text)) !== null) {
          const percent = Math.max(0, Math.min(100, parseInt(match[1], 10)));
          this.bootstrapped = percent;
          this._emit({ status: this.status === 'starting' ? 'starting' : this.status, torBootstrapped: percent });
          if (percent >= 100) {
            if (this.status === 'starting') {
              this.status = 'running';
              this._emit({ status: 'running', torBootstrapped: 100 });
              // Fetch exit IP asynchronously in background; never block.
              this._fetchExitIpAsync();
            }
            finish(true);
          }
        }
      };

      child.stdout?.on('data', onOutput);
      child.stderr?.on('data', onOutput);

      child.once('error', (err) => {
        // eslint-disable-next-line no-console
        console.error('[Tor spawn error]', err && err.message);
        if (!this.stoppingIntentionally) {
          this.status = 'failed';
          this._emit({ status: 'failed', error: err && err.message });
        }
        finish(false);
      });

      child.once('close', (code) => {
        const intentional = this.stoppingIntentionally;
        if (this.child === child) { this.child = null; this.process = null; }
        if (!intentional) {
          const wasActive = this.status === 'running' || this.status === 'starting';
          if (wasActive) {
            // Unexpected exit -> stopped; only genuine spawn/boot failure is 'failed'.
            this.status = this.bootstrapped >= 100 ? 'stopped' : 'failed';
            this.exitIp = null;
            this._emit({ status: this.status, exitIp: null, code });
          }
        }
        finish(intentional ? true : this.status === 'running');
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

    if (!ok && this.status !== 'failed' && this.status !== 'unavailable' && !this.stoppingIntentionally) {
      // Couldn't confirm bootstrap; don't leave a half-started process.
      await this._stopChild();
      if (this.status === 'starting') {
        this.status = 'stopped';
        this._emit({ status: 'stopped', exitIp: null });
      }
    }

    return { success: this.status === 'running', status: this.status, binary: this.binary, torPort: this.torPort };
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
    this.stoppingIntentionally = false;

    const result = { success: true, status: 'stopped', exitIp: null };
    this._emit({ status: 'stopped', exitIp: null });
    return result;
  }

  async _stopChild() {
    const child = this.child || this.process;
    if (!child) return;
    try { child.stdout?.removeAllListeners('data'); } catch { /* ignore */ }
    try { child.stderr?.removeAllListeners('data'); } catch { /* ignore */ }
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
