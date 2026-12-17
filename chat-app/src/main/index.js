/* =============================================================
   main/index.js
   BrowserWindow lifecycle, OS-aware User-Agent, Tor startup,
   webview security policy, and IPC registration.
============================================================= */

const { app, BrowserWindow, Menu, ipcMain, session, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { ApiClient } = require('./services/apiClient');
const { registerIpc } = require('./ipc');
const { torManager } = require('./services/torManager');
const { warpManager } = require('./services/warpManager');
const { networkManager } = require('./services/networkManager');
const processRegistry = require('./services/processRegistry');
const config = require('./config');
const sessionStore = require('./services/sessionStore');
const { isGmailGoogleUrl } = require('./urlSecurity');

const BOOT_AT = Date.now();
let mainWindow = null;
let apiClient = null;
let backgroundEnginesStarted = false;

function kickBackgroundEngines() {
  if (backgroundEnginesStarted) return;
  backgroundEnginesStarted = true;
  void networkManager.startBackgroundEngines().catch((err) => {
    console.error('[main] background engine start failed:', err && err.message ? err.message : err);
  });
}

// Absolute file:// URL to the compiled webview preload. Exposed to the
// renderer so `<webview preload=…>` is always a valid, existing URL. The
// main-process override uses the filesystem path, which is what
// `will-attach-webview`'s webPreferences expects.
const webviewPreloadPath = path.join(__dirname, '..', 'preload', 'webview.js');
const webviewPreloadUrl = pathToFileURL(webviewPreloadPath).href;
const rendererRootUrl = pathToFileURL(path.join(__dirname, '..', 'renderer')).href;

// Exact host allowlist for webviews. Deliberately excludes wildcard
// subdomains so a compromised or look-alike host cannot load a webview.
const TRUSTED_WEBVIEW_HOSTS = new Set(
  Object.values(config.PLATFORMS)
    .map((platform) => {
      try { return new URL(platform.url).hostname.toLowerCase(); } catch { return ''; }
    })
    .filter(Boolean)
);
// Google sign-in for Gmail happens on a separate exact host.
TRUSTED_WEBVIEW_HOSTS.add('accounts.google.com');
TRUSTED_WEBVIEW_HOSTS.add('myaccount.google.com');
// AI tool drawer webviews (exact hosts).
TRUSTED_WEBVIEW_HOSTS.add('translate.google.com');
TRUSTED_WEBVIEW_HOSTS.add('copilot.microsoft.com');
TRUSTED_WEBVIEW_HOSTS.add('chat.deepseek.com');
// Microsoft sign-in hosts used by the Copilot tool.
TRUSTED_WEBVIEW_HOSTS.add('login.microsoftonline.com');
TRUSTED_WEBVIEW_HOSTS.add('login.live.com');
TRUSTED_WEBVIEW_HOSTS.add('login.microsoft.com');
TRUSTED_WEBVIEW_HOSTS.add('account.microsoft.com');

// The live translator preload is only injected into the exact Telegram Web
// and WhatsApp Web hosts. All other platforms are plain webviews.
const TRUSTED_TRANSLATION_HOSTS = new Set(['web.telegram.org', 'web.whatsapp.com']);

function httpsHostOf(value) {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' ? url.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

function isTrustedWebviewUrl(value) {
  const host = httpsHostOf(value);
  return Boolean(host && TRUSTED_WEBVIEW_HOSTS.has(host));
}

function isTrustedTranslationUrl(value) {
  const host = httpsHostOf(value);
  return Boolean(host && TRUSTED_TRANSLATION_HOSTS.has(host));
}

function currentGuestUrl(guest) {
  try {
    return guest && typeof guest.getURL === 'function' ? guest.getURL() : '';
  } catch {
    return '';
  }
}

// Gmail reloads and signs in through several Google hosts. Treat the guest as
// being in the Gmail flow when it is already on one of those hosts (including
// mid-redirect), or when it is starting the initial Gmail load. This keeps
// Google redirects inside the webview without granting the Google allowlist to
// unrelated third-party platforms.
function isGmailNavigation(guest, targetUrl) {
  if (isGmailGoogleUrl(currentGuestUrl(guest))) return true;
  try {
    const url = new URL(String(targetUrl || ''));
    return url.protocol === 'https:' && url.hostname.toLowerCase() === 'mail.google.com';
  } catch {
    return false;
  }
}

function isAppOrigin(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol === 'file:') {
      return url.href === rendererRootUrl || url.href.startsWith(`${rendererRootUrl}/`);
    }
    if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL) {
      const dev = new URL(process.env.ELECTRON_RENDERER_URL);
      return url.origin === dev.origin;
    }
    return false;
  } catch {
    return false;
  }
}

function openExternalIfHttps(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol === 'https:') void shell.openExternal(url.href);
  } catch { /* ignore invalid URLs */ }
}

// Block top-level navigation away from the local app origin in the main
// window so the trusted preload never runs against remote content.
function guardMainWindowNavigation(event, url) {
  if (isAppOrigin(url)) return;
  event.preventDefault();
  openExternalIfHttps(url);
}

// Attach navigation/popup guards to each guest webview. Only exact trusted
// https hosts may be navigated to; everything else is denied and, when safe,
// handed to the OS browser.
function attachWebviewGuards(guest) {
  if (!guest || guest.__multixGuardsAttached) return;
  guest.__multixGuardsAttached = true;

  const guard = (event, url) => {
    if (!url || url === 'about:blank') return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'about:') return;
      if (parsed.protocol === 'https:') {
        if (TRUSTED_WEBVIEW_HOSTS.has(parsed.hostname.toLowerCase())) return;
        if (isGmailNavigation(guest, url)) return;
      }
    } catch {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    openExternalIfHttps(url);
  };

  guest.on('will-navigate', guard);
  guest.on('will-redirect', guard);

  // Programmatic `webview.src` changes bypass will-navigate, so also stop any
  // top-level navigation that lands outside the exact allowlist.
  guest.on('did-start-navigation', (_event, url, _isInPlace, isMainFrame) => {
    if (!isMainFrame || !url) return;
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'about:' || parsed.protocol === 'chrome-error:') {
        return;
      }
      if (parsed.protocol === 'https:') {
        if (TRUSTED_WEBVIEW_HOSTS.has(parsed.hostname.toLowerCase())) return;
        if (isGmailNavigation(guest, url)) return;
      }
    } catch { /* fall through to block */ }

    try { guest.stop(); } catch { /* ignore */ }
    try { guest.loadURL('about:blank'); } catch { /* ignore */ }
  });

  // No `allowpopups`: guest windows are denied and https links open externally.
  guest.setWindowOpenHandler(({ url }) => {
    openExternalIfHttps(url);
    return { action: 'deny' };
  });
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

function packagedMenuTemplate() {
  const template = [];
  if (process.platform === 'darwin') {
    template.push({ role: 'appMenu' });
  } else {
    template.push({ label: 'File', submenu: [{ role: 'quit' }] });
  }
  template.push({ role: 'editMenu' });
  template.push({ label: 'Window', submenu: [{ role: 'minimize' }, { role: 'close' }] });
  return template;
}

function configureApplicationMenu() {
  if (!app.isPackaged) return;
  Menu.setApplicationMenu(Menu.buildFromTemplate(packagedMenuTemplate()));
}

function hardenWebContents(contents) {
  if (!contents) return;

  contents.on('devtools-opened', () => {
    try { contents.closeDevTools(); } catch { /* ignore */ }
  });

  contents.on('before-input-event', (event, input) => {
    const key = String(input.key || '').toLowerCase();
    const isMac = process.platform === 'darwin';
    const primaryModifier = isMac ? input.meta : input.control;
    const developerModifier = isMac ? input.alt : input.shift;
    const isDevToolsKey = key === 'i' || key === 'j' || key === 'c';
    if (key === 'f12' || (primaryModifier && developerModifier && isDevToolsKey)) {
      event.preventDefault();
    }
  });

  contents.on('context-menu', (event) => {
    event.preventDefault();
  });
}

app.on('web-contents-created', (_event, contents) => {
  if (!app.isPackaged) return;
  hardenWebContents(contents);
});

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

  let windowShown = false;
  const showWindow = (reason) => {
    if (windowShown || !mainWindow || mainWindow.isDestroyed()) return;
    windowShown = true;
    try { mainWindow.show(); } catch { /* ignore */ }
    console.log(`[boot] window shown (${reason}) in ${Date.now() - BOOT_AT}ms`);
    kickBackgroundEngines();
  };

  mainWindow.once('ready-to-show', () => showWindow('ready-to-show'));
  mainWindow.webContents.on('did-finish-load', () => showWindow('did-finish-load'));

  // Isolated webview preload + strict preferences.
  mainWindow.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    const src = params && typeof params.src === 'string' ? params.src : '';
    const requestedPreload = params && typeof params.preload === 'string' ? params.preload : '';

    // Reject untrusted initial sources outright. `about:blank` is the
    // placeholder used by lazily-loaded tool webviews.
    const srcIsBlank = !src || src.startsWith('about:');
    if (src && !srcIsBlank && !isTrustedWebviewUrl(src)) {
      event.preventDefault();
      return;
    }

    const requestedPreloadMatches = requestedPreload
      && (requestedPreload === webviewPreloadUrl || requestedPreload === webviewPreloadPath);
    if (isTrustedTranslationUrl(src) || (!src && requestedPreloadMatches)) {
      webPreferences.preload = webviewPreloadPath;
    } else {
      delete webPreferences.preload;
    }

    webPreferences.contextIsolation = true;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.sandbox = true;
    webPreferences.webSecurity = true;
    webPreferences.allowRunningInsecureContent = false;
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
    attachWebviewGuards(guest);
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

  // Block navigation away from the local app origin in the main window.
  mainWindow.webContents.on('will-navigate', guardMainWindowNavigation);
  mainWindow.webContents.on('will-redirect', guardMainWindowNavigation);

  // Only allow https external navigation; everything else opens externally.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalIfHttps(url);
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
  configureApplicationMenu();

  // OS-aware default User-Agent for all sessions.
  const defaultSession = session.defaultSession;
  try {
    defaultSession.setUserAgent(config.userAgentForPlatform());
  } catch (err) {
    console.error('[main] setUserAgent failed:', err && err.message);
  }

  apiClient = new ApiClient({
    baseUrl: config.API_BASE_URL,
    updateBaseUrl: config.UPDATE_BASE_URL,
    sessionStore,
  });
  registerIpc(ipcMain, { apiClient, sessionStore, torManager, networkManager, config, webviewPreloadUrl });

  // Fast init only: load encrypted network settings + plan guard and apply
  // routing. Engine processes start after the window is visible so a cold
  // start never waits on network I/O or VPN handshakes.
  void networkManager.init().catch((err) => {
    console.error('[main] network init failed:', err && err.message);
  });

  createWindow();

  // Safety net: if ready-to-show never fires (e.g. renderer failed to load),
  // still start background engines shortly after boot.
  const fallback = setTimeout(kickBackgroundEngines, 2500);
  fallback.unref?.();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---- clean shutdown: cancel probes/connects, kill tracked engine children ----
let quitting = false;

async function performShutdown() {
  try {
    await Promise.race([
      networkManager.shutdown(),
      new Promise((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch { /* ignore */ }
  try { networkManager.killSync(); } catch { /* ignore */ }
  try { processRegistry.killAllSync(); } catch { /* ignore */ }
}

app.on('before-quit', (event) => {
  if (quitting) return;
  quitting = true;
  event.preventDefault();
  void performShutdown().finally(() => {
    try { app.quit(); } catch { app.exit(0); }
  });
});

app.on('will-quit', () => {
  // last-resort synchronous kill
  try { networkManager.killSync(); } catch { /* ignore */ }
  try { processRegistry.killAllSync(); } catch { /* ignore */ }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    if (quitting) return;
    quitting = true;
    void performShutdown().finally(() => {
      try { app.exit(0); } catch { process.exit(0); }
    });
  });
}

// Electron proxy auth (`login` event): answer proxy challenges with
// credentials from the active custom proxy. Never logs secrets.
app.on('login', (event, webContents, details, authInfo, callback) => {
  try {
    networkManager.handleProxyLogin(event, webContents, details, authInfo, callback);
  } catch { /* ignore */ }
});

// Expose window for IPC modules to reach. (apiClient assigned first.)
global.multiX = { mainWindow: () => mainWindow, apiClient, config, torManager, warpManager, networkManager, sessionStore, processRegistry };
