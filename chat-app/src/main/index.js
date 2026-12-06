/* =============================================================
   main/index.js
   BrowserWindow lifecycle, OS-aware User-Agent, Tor startup,
   webview security policy, and IPC registration.
============================================================= */

const { app, BrowserWindow, ipcMain, session } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ApiClient } = require('./services/apiClient');
const { registerIpc } = require('./ipc');
const { torManager } = require('./services/torManager');
const { networkManager } = require('./services/networkManager');
const config = require('./config');
const sessionStore = require('./services/sessionStore');

let mainWindow = null;
let apiClient = null;

// Absolute file:// URL to the compiled webview preload. Exposed to the
// renderer so `<webview preload=…>` is always a valid, existing URL. The
// main-process override uses the filesystem path, which is what
// `will-attach-webview`'s webPreferences expects.
const webviewPreloadPath = path.join(__dirname, '..', 'preload', 'webview.js');
const webviewPreloadUrl = pathToFileURL(webviewPreloadPath).href;

// The live translator preload is only injected into Telegram Web and
// WhatsApp Web. All other platforms are plain webviews.
function isLiveTranslationUrl(value) {
  try {
    const host = new URL(String(value || '')).hostname.toLowerCase();
    return host === 'web.telegram.org'
      || host.endsWith('.telegram.org')
      || host === 'web.whatsapp.com'
      || host.endsWith('.whatsapp.com');
  } catch {
    return false;
  }
}

// Network/compositor performance: avoid UDP QUIC stalls over VPN/TUN
// interfaces and keep hidden webviews from being throttled or backgrounded.
app.commandLine.appendSwitch('disable-quic');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

if (process.platform === 'linux') {
  app.commandLine.appendSwitch('disable-features', 'Vulkan,VaapiVideoDecoder');
}

// Apply the proxy config to a partition at session creation time, before the
// webview starts its first request. This avoids resetting connections mid-load.
app.on('session-created', (sess) => {
  try {
    if (!sess || sess === session.defaultSession) return;
    try { sess.setUserAgent(config.userAgentForPlatform()); } catch { /* ignore */ }
    networkManager.handleSessionCreated(sess);
  } catch { /* never block session creation */ }
});

function webviewAccountLabel(guest) {
  try {
    const storagePath = guest?.session?.storagePath
      || (typeof guest?.session?.getStoragePath === 'function' ? guest.session.getStoragePath() : null);
    const base = storagePath ? path.basename(String(storagePath)) : '';
    const match = base.match(/(telegram|whatsapp|gmail|facebook|messenger|instagram|tiktok|discord)[_-]([A-Za-z0-9_-]+)$/i);
    if (match) return `${match[1].toLowerCase()}_${match[2]}`;
    return base || `webview_${guest?.id ?? 'unknown'}`;
  } catch {
    return `webview_${guest?.id ?? 'unknown'}`;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webviewTag: true,
      devTools: !app.isPackaged,
    },
  });

  // Surface renderer failures in the terminal so blank screens are debuggable.
  mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[main] did-fail-load: ${errorCode} ${errorDescription} (${validatedURL})`);
  });

  mainWindow.webContents.on('render-process-gone', (event, details) => {
    console.error('[main] render-process-gone:', JSON.stringify(details));
  });

  mainWindow.webContents.on('console-message', (event) => {
    console.log(
      `[renderer:${event.level}] ${event.message} (${event.sourceId}:${event.lineNumber})`
    );
  });

  // In dev mode, load from the Vite dev server URL when provided; otherwise
  // fall back to the built renderer index.html (production).
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
    console.log('[main] loading renderer from', process.env.ELECTRON_RENDERER_URL);
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  }

  if (!app.isPackaged) {
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  }

  mainWindow.webContents.on('did-finish-load', () => {
    mainWindow.show();
  });

  // Isolated webview preload + strict preferences.
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    const src = params && typeof params.src === 'string' ? params.src : '';
    const requestedPreload = params && typeof params.preload === 'string' ? params.preload : '';
    if (isLiveTranslationUrl(src) || (!src && requestedPreload)) {
      webPreferences.preload = webviewPreloadPath;
    } else {
      delete webPreferences.preload;
    }
    webPreferences.contextIsolation = true;
    webPreferences.nodeIntegration = false;
    webPreferences.sandbox = false;
    webPreferences.devTools = !app.isPackaged;

    // Track partitions so the network engine can apply proxy to all
    // currently active account partitions + new ones created later.
    // Partition persistence (persist:*) is untouched.
    try {
      const partition = params && typeof params.partition === 'string' ? params.partition : '';
      if (partition) {
        networkManager.registerPartition(partition);
        void networkManager.applyToPartition(partition);
      }
    } catch { /* never block webview attach */ }
  });

  // Dev-only load timing so regressions are visible in the terminal.
  mainWindow.webContents.on('did-attach-webview', (_event, guest) => {
    if (app.isPackaged) return;
    const accountId = webviewAccountLabel(guest);
    let startedAt = Date.now();
    guest.on('did-start-loading', () => {
      startedAt = Date.now();
      console.log(`[webview] ${accountId} did-start-loading (0ms)`);
    });
    guest.on('dom-ready', () => {
      console.log(`[webview] ${accountId} dom-ready (${Date.now() - startedAt}ms)`);
    });
    guest.on('did-finish-load', () => {
      console.log(`[webview] ${accountId} did-finish-load (${Date.now() - startedAt}ms)`);
    });
    guest.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
      if (!isMainFrame) return;
      console.error(`[webview] ${accountId} did-fail-load ${errorCode} ${errorDescription} (${validatedURL})`);
    });

    // Forward guest console output to the main terminal so translator
    // milestones and failures are visible during development.
    guest.on('console-message', (...args) => {
      const [event, level, message] = args;
      const text = event && typeof event === 'object' && typeof event.message === 'string'
        ? event.message
        : message;
      const levelValue = event && typeof event === 'object' && event.level !== undefined
        ? event.level
        : level;
      const isError = levelValue === 'error' || levelValue === 'warning' || Number(levelValue) >= 2;
      if (isError) console.error(`[webview:${accountId}] ${text}`);
      else console.log(`[webview:${accountId}] ${text}`);
    });
  });

  // Only allow https external navigation; everything else opens externally.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'https:') {
        const { shell } = require('electron');
        void shell.openExternal(url);
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  // Deny risky permissions by default.
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission) => {
    if (permission === 'notifications' || permission === 'media') return true;
    return false;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  return mainWindow;
}

app.whenReady().then(async () => {
  // OS-aware default User-Agent for all sessions.
  const defaultSession = session.defaultSession;
  try {
    defaultSession.setUserAgent(config.userAgentForPlatform());
  } catch (err) {
    console.error('[main] setUserAgent failed:', err && err.message);
  }

  apiClient = new ApiClient({ baseUrl: config.API_BASE_URL, sessionStore });
  registerIpc(ipcMain, { apiClient, sessionStore, torManager, networkManager, config, webviewPreloadUrl });

  createWindow();

  // STRICT MANUAL-ONLY TOR: start in `system` mode, Tor OFF, no
  // background Tor process. NOTHING auto-starts Tor on launch.
  try {
    await networkManager.init();
  } catch (err) {
    console.error('[main] network init failed:', err && err.message);
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- clean shutdown: kill Tor + any proxy child processes ----
let quitting = false;
app.on('before-quit', async (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  try {
    await Promise.race([
      networkManager.shutdown(),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  } catch { /* ignore */ }
  try { networkManager.killSync(); } catch { /* ignore */ }
  app.quit();
});

app.on('will-quit', () => {
  // last-resort synchronous kill
  try { networkManager.killSync(); } catch { /* ignore */ }
});

// Electron proxy auth (`login` event): answer proxy challenges with
// credentials from the active custom proxy. Never logs secrets.
app.on('login', (event, _webContents, _request, authInfo, callback) => {
  try {
    networkManager.handleProxyLogin(event, authInfo, callback);
  } catch { /* ignore */ }
});

// Expose window for IPC modules to reach. (apiClient assigned first.)
global.multiX = { mainWindow: () => mainWindow, apiClient, config, torManager, networkManager, sessionStore };
