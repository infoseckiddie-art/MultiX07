/* =============================================================
   main/services/processRegistry.js
   Small, persistent registry of MultiX engine child PIDs.

   - Records spawned engine PIDs (multix-vpn-engine / wireproxy,
     tor, sing-box) under app.getPath('userData').
   - Cleans up orphaned engines left by a previous crash before a
     new engine is spawned, so loopback SOCKS ports never conflict.
   - Force-terminates the whole process tree on quit (taskkill /T /F
     on Windows, SIGTERM -> SIGKILL within 1s on POSIX).
   - All spawned commands use shell:false + windowsHide:true and
     argument arrays, so paths containing spaces are safe.
   ============================================================= */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const PID_FILE_NAME = 'multix-engine-pids.json';
const IS_WINDOWS = process.platform === 'win32';

function userDataDir() {
  try {
    return app.getPath('userData');
  } catch {
    return path.join(os.homedir(), '.config', 'MultiX');
  }
}

function registryPath(userData = null) {
  return path.join(userData || userDataDir(), PID_FILE_NAME);
}

function readRegistry(userData = null) {
  try {
    const parsed = JSON.parse(fs.readFileSync(registryPath(userData), 'utf8'));
    return Array.isArray(parsed && parsed.children) ? parsed.children : [];
  } catch {
    return [];
  }
}

function writeRegistry(children, userData = null) {
  const target = registryPath(userData);
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify({ version: 1, children })}\n`, 'utf8');
    try { fs.rmSync(target, { force: true }); } catch { /* best-effort */ }
    fs.renameSync(tmp, target);
  } catch { /* the registry is best-effort diagnostics only */ }
}

function registerChild(name, child, userData = null) {
  const pid = child && child.pid;
  if (!Number.isInteger(pid) || pid <= 0) return;
  const children = readRegistry(userData).filter((entry) => entry.pid !== pid);
  children.push({ name: String(name || 'engine'), pid, startedAt: Date.now() });
  writeRegistry(children.slice(-16), userData);
}

function unregisterChild(pid, userData = null) {
  if (!Number.isInteger(pid)) return;
  const children = readRegistry(userData).filter((entry) => entry.pid !== pid);
  writeRegistry(children, userData);
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  if (IS_WINDOWS) {
    try {
      const result = spawnSync(
        'tasklist',
        ['/FI', `PID eq ${pid}`, '/NH', '/FO', 'CSV'],
        { windowsHide: true, encoding: 'utf8', timeout: 3000 }
      );
      if (result.error) return false;
      return String(result.stdout || '').includes(String(pid));
    } catch {
      return false;
    }
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function killWindowsTree(pid) {
  try {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 3000,
    });
  } catch { /* best-effort */ }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function killPid(pid, graceMs = 900) {
  if (!isAlive(pid)) return;
  if (IS_WINDOWS) {
    killWindowsTree(pid);
    return;
  }
  try { process.kill(pid, 'SIGTERM'); } catch { return; }
  const deadline = Date.now() + Math.max(50, graceMs);
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return;
    await sleep(40);
  }
  try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
}

/** Remove any engine left running by a previous crashed session. */
async function cleanupOrphans(userData = null) {
  const children = readRegistry(userData);
  if (!children.length) return { cleaned: [] };
  const cleaned = [];
  for (const entry of children) {
    if (isAlive(entry.pid)) {
      await killPid(entry.pid, 900);
      cleaned.push({ name: entry.name, pid: entry.pid });
    }
  }
  writeRegistry([], userData);
  return { cleaned };
}

/** Synchronous last-resort kill used on will-quit / SIGINT / SIGTERM. */
function killAllSync(userData = null) {
  const children = readRegistry(userData);
  if (!children.length) return;
  for (const entry of children) {
    if (!isAlive(entry.pid)) continue;
    if (IS_WINDOWS) killWindowsTree(entry.pid);
    else {
      try { process.kill(entry.pid, 'SIGKILL'); } catch { /* already gone */ }
    }
  }
  writeRegistry([], userData);
}

/** Abort in-flight work, kill children, then quit. Installed once in main. */
function installSignalHandlers(onSignal, appQuit) {
  let handled = false;
  const handler = () => {
    if (handled) return;
    handled = true;
    try { onSignal?.(); } catch { /* ignore */ }
    killAllSync();
    try { appQuit?.(); } catch { /* ignore */ }
  };
  process.once('SIGINT', handler);
  process.once('SIGTERM', handler);
  return () => {
    process.removeListener('SIGINT', handler);
    process.removeListener('SIGTERM', handler);
  };
}

module.exports = {
  PID_FILE_NAME,
  registryPath,
  readRegistry,
  writeRegistry,
  registerChild,
  unregisterChild,
  isAlive,
  killPid,
  cleanupOrphans,
  killAllSync,
  installSignalHandlers,
};
