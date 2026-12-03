/* =============================================================
   main/services/processUtils.js
   Shared, cross-platform process + port helpers.

   - SerialLock: async mutex queue (FIFO) for start/stop/restart
   - getAvailablePort: preferred port, auto-fallback to a free one
   - waitForPortFree / isPortFree: verify a loopback port is released
   - terminateChild: SIGTERM -> 2.5s -> SIGKILL (POSIX) /
     `taskkill /PID <pid> /T /F` (Windows), await `close`
   - redact: never leak keys/passwords in logs
============================================================= */

const { spawn, spawnSync } = require('node:child_process');
const net = require('node:net');

const IS_WINDOWS = process.platform === 'win32';

class SerialLock {
  constructor() {
    this._queue = Promise.resolve();
  }

  /** Enqueue `task`; tasks run one at a time, FIFO. Errors don't poison the queue. */
  run(task) {
    const result = this._queue.then(task, task);
    this._queue = result.then(() => undefined, () => undefined);
    return result;
  }
}

function isPortFree(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.unref();
    server.once('error', () => resolve(false));
    server.listen(port, host, () => {
      server.close(() => resolve(true));
    });
  });
}

function getFreePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

/**
 * Prefer `preferred`; if occupied, ask the OS for a free loopback port.
 * Releases the probe socket before returning so a child can bind it.
 */
async function getAvailablePort(preferred, host = '127.0.0.1') {
  if (preferred && preferred > 0) {
    if (await isPortFree(preferred, host)) return preferred;
  }
  return getFreePort(host);
}

async function waitForPortFree(port, host = '127.0.0.1', { retries = 20, delayMs = 100 } = {}) {
  if (!port || port <= 0) return true;
  for (let i = 0; i < retries; i += 1) {
    if (await isPortFree(port, host)) return true;
    await sleep(delayMs);
  }
  return isPortFree(port, host);
}

function isPortOpen(port, host = '127.0.0.1', timeoutMs = 500) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (open) => {
      try { socket.destroy(); } catch { /* ignore */ }
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once('connect', () => done(true));
    socket.once('timeout', () => done(false));
    socket.once('error', () => done(false));
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function killWindowsTree(pid) {
  try {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/**
 * Terminate a child process deterministically.
 * - Windows: `taskkill /PID <pid> /T /F`
 * - POSIX: SIGTERM, then SIGKILL after `graceMs`
 * - always awaits `close`; safe if already exited
 */
async function terminateChild(child, { graceMs = 2500, awaitClose = true } = {}) {
  if (!child) return true;
  const pid = child.pid;

  let closePromise;
  if (awaitClose) {
    closePromise = new Promise((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null || child.killed) {
        // `close` may have already fired; still resolve on next tick fallback.
      }
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(true); } };
      child.once('close', done);
      child.once('error', done);
      // Safety net so a stuck child can never hang quit.
      setTimeout(done, graceMs + 1500).unref?.();
    });
  }

  if (pid) {
    if (IS_WINDOWS) {
      killWindowsTree(pid);
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
    } else {
      try { child.kill('SIGTERM'); } catch { /* ignore */ }
      const killTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch { /* ignore */ }
      }, graceMs);
      killTimer.unref?.();
      if (closePromise) {
        closePromise.finally(() => clearTimeout(killTimer)).catch(() => {});
      } else {
        // If not awaiting close, clear after grace.
        setTimeout(() => clearTimeout(killTimer), graceMs + 100).unref?.();
      }
    }
  }

  if (closePromise) await closePromise;
  return true;
}

/** Last-resort synchronous kill used during `will-quit`. */
function killChildSync(child) {
  if (!child || !child.pid) return;
  if (IS_WINDOWS) {
    killWindowsTree(child.pid);
    return;
  }
  try { child.kill('SIGKILL'); } catch { /* ignore */ }
}

function redact(value) {
  if (value == null) return value;
  let s = String(value);
  s = s.replace(/(password|passwd|pwd|token|secret|key)=([^&\s#]+)/gi, '$1=***');
  s = s.replace(/:\/\/([^:@\s]+):([^@\s]+)@/g, '://$1:***@');
  return s;
}

module.exports = {
  SerialLock,
  isPortFree,
  getFreePort,
  getAvailablePort,
  waitForPortFree,
  isPortOpen,
  sleep,
  killWindowsTree,
  terminateChild,
  killChildSync,
  redact,
  IS_WINDOWS,
};
