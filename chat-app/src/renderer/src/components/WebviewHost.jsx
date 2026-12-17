/* =============================================================
   renderer/components/WebviewHost.jsx
   Hosts isolated per-account webviews: the active account loads
   immediately, inactive accounts lazy-load on first click, per-account
   Pro scale controls, refresh/hard-reload, media pause on inactive,
   translator config handshake, retry on flaky load, and (N) unread-badge
   parsing.
============================================================= */

import { useEffect, useRef, useState, useCallback } from 'react';
import { isTranslatablePlatform, platformUrl, PROXY_PLATFORMS, webviewUserAgent } from '@renderer/config/platforms';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { AlertTriangle, Globe2, RefreshCw } from 'lucide-react';
import Button from '@renderer/components/ui/Button';
import Spinner from '@renderer/components/ui/Spinner';
import WorkspaceToolbar from './WorkspaceToolbar';
import {
  DEFAULT_WEBVIEW_SCALE,
  clampWebviewScale,
  readWebviewScale,
  writeWebviewScale,
} from '@renderer/utils/webviewScale';

const MAX_RETRIES = 3;
const INITIAL_LOAD_TIMEOUT = 10000;
// Upper bound for the per-account Refresh spinner. Some sites (WhatsApp Web,
// TikTok) keep background iframes/trackers loading forever, so a stop event
// may never arrive on slow/VPN connections.
const REFRESH_SAFETY_TIMEOUT = 10000;

const unreadRe = /\((\d+)\)/;

const ROUTE_LABELS = {
  direct: 'Direct',
  multix_vpn: 'MultiX VPN',
  tor: 'Tor',
  access_key: 'Access Key',
  custom: 'Custom Proxy',
};

// Chromium loads chrome-error://chromewebdata/ (and sometimes about:blank)
// after a failed main-frame navigation. Those are not real pages: treating
// them as such is what used to clear the error overlay and leave a blank pane.
function isErrorPageUrl(url) {
  try {
    return !url || url.startsWith('chrome-error://') || url.startsWith('about:');
  } catch {
    return true;
  }
}

function webviewTargetUrl(account) {
  return (account && (platformUrl(account.platform) || account.platformUrl)) || '';
}

// Always navigate with loadURL() when stuck on Chromium's internal error page
// (reload() can re-load chrome-error:// or stall). Normal refreshes keep reload.
function navigateWebview(wv, account, force = false) {
  if (!wv) return false;
  const targetUrl = webviewTargetUrl(account);
  if (!targetUrl) return false;
  try {
    const current = typeof wv.getURL === 'function' ? wv.getURL() : '';
    if (force || isErrorPageUrl(current)) wv.loadURL(targetUrl);
    else wv.reload();
    return true;
  } catch {
    try {
      wv.loadURL(targetUrl);
      return true;
    } catch {
      return false;
    }
  }
}

const TRANSLATE_REQUEST_CHANNEL = 'multix:translate-request';
const TRANSLATE_RESPONSE_CHANNEL = 'multix:translate-response';
const TRANSLATOR_LOG_CHANNEL = 'multix:log';

function sendToWebview(wv, channel, payload) {
  try {
    const result = wv.send(channel, payload);
    if (result && typeof result.catch === 'function') result.catch(() => {});
  } catch { /* webview may be gone */ }
}

function layoutWebview(wv, visible) {
  if (!wv) return;
  wv.style.position = 'absolute';
  wv.style.inset = '0';
  wv.style.width = '100%';
  wv.style.height = '100%';
  wv.style.flex = '1 1 auto';
  wv.style.minWidth = '0';
  wv.style.minHeight = '0';
  wv.style.border = 'none';
  wv.style.display = visible ? 'flex' : 'none';
}

async function callTranslateApi(text, targetLang, sourceLang, context) {
  const api = typeof window !== 'undefined' ? window.electronAPI : null;
  if (api && (typeof api.translateDetailed === 'function' || typeof api.translateText === 'function')) {
    const result = typeof api.translateDetailed === 'function'
      ? await api.translateDetailed({
        text,
        targetLang,
        sourceLang: sourceLang || 'auto',
        ...(Array.isArray(context) && context.length ? { context } : {}),
      })
      : await api.translateText(sourceLang || 'auto', targetLang, text, context);
    if (typeof result === 'string') {
      if (!result) throw new Error('translation returned empty text');
      return result;
    }
    if (result && result.success) {
      const out = result.data && typeof result.data.text === 'string' ? result.data.text : '';
      if (!out) throw new Error('translation returned empty text');
      return out;
    }
    throw new Error((result && result.error) || 'translation failed');
  }

  const legacy = typeof window !== 'undefined' ? window.multix && window.multix.translate : null;
  if (legacy && (typeof legacy.translate === 'function' || typeof legacy.translateText === 'function')) {
    const result = typeof legacy.translate === 'function'
      ? await legacy.translate({
        text,
        targetLang,
        sourceLang: sourceLang || 'auto',
        ...(Array.isArray(context) && context.length ? { context } : {}),
      })
      : await legacy.translateText(sourceLang || 'auto', targetLang, text);
    if (typeof result === 'string') {
      if (!result) throw new Error('translation returned empty text');
      return result;
    }
    if (result && result.success) {
      const out = result.data && typeof result.data.text === 'string' ? result.data.text : '';
      if (!out) throw new Error('translation returned empty text');
      return out;
    }
    throw new Error((result && result.error) || 'translation failed');
  }

  throw new Error('translation bridge unavailable');
}

const TRANSLATOR_ON_BY_DEFAULT = new Set(['telegram', 'whatsapp']);

function normalizePlatformId(platform) {
  return String(platform || '').trim().toLowerCase();
}

function translatorSettingsFor(account) {
  const platform = normalizePlatformId(account.platform);
  const stored = account.translatorSettings || {};
  // Accept either `autoTranslate` or `outgoingAutoTranslate`; default ON.
  const autoRaw = stored.autoTranslate !== undefined ? stored.autoTranslate : stored.outgoingAutoTranslate;
  return {
    enabled: stored.enabled === undefined
      ? TRANSLATOR_ON_BY_DEFAULT.has(platform)
      : stored.enabled === true,
    // Outgoing auto-translate is independent of plan tier: it is passed through
    // for Free and Pro users alike and is only skipped when explicitly disabled.
    autoTranslate: autoRaw === undefined ? true : autoRaw !== false,
    outgoingLanguage: stored.outgoingLanguage || stored.outgoingLang || 'en',
    incomingLanguage: stored.incomingLanguage || stored.incomingLang || 'my',
  };
}

function translatorEnabledFor(account) {
  // WhatsApp translation is always on for translatable accounts; other platforms
  // honour the per-account toggle. No plan gating: Free and Pro users alike get
  // outgoing + incoming live translation whenever it is enabled.
  if (normalizePlatformId(account.platform) === 'whatsapp') return true;
  return Boolean(translatorSettingsFor(account).enabled);
}

export default function WebviewHost({ activeAccountId, accounts, onAccountChange, isPro = false }) {
  const containerRef = useRef(null);
  const viewElements = useRef(new Map());
  const webviewCleanupsRef = useRef(new Map());
  const loadedOnceRef = useRef(new Set());
  const domReadyRef = useRef(new Set());
  const failedRef = useRef(new Set());
  // Sticky flag for a main-frame did-fail-load. dom-ready/did-finish-load fired
  // by Chromium's internal error page must never clear loadError while this is
  // set; only an intentional retry/route-change navigation clears it.
  const failedMainFrameRef = useRef(new Set());
  const fallbackTimers = useRef(new Map());
  const refreshTimers = useRef(new Map());
  const routeSignaturesRef = useRef(new Map());
  const routeReloadTimers = useRef(new Map());
  const accountsRef = useRef(accounts);
  const isProRef = useRef(isPro);
  const [preloadUrl, setPreloadUrl] = useState('');
  const [loading, setLoading] = useState(() => new Set());
  const [refreshing, setRefreshing] = useState(() => new Set());
  const [scales, setScales] = useState({});
  const [errors, setErrors] = useState({});
  const [loadNotices, setLoadNotices] = useState({});

  const { setUnread, setStatus } = useAccountsStore();
  const openModal = useUiStore((state) => state.openModal);
  const globalNetworkMode = useSystemStore((state) => state.network.mode);
  const globalCustom = useSystemStore((state) => state.network.custom);
  const accountNetworkOverrides = useSystemStore((state) => state.network.accountOverrides);
  const warpState = useSystemStore((state) => state.network.warp);
  const keyState = useSystemStore((state) => state.network.key);
  const torState = useSystemStore((state) => state.tor);
  const reconnect = useSystemStore((state) => state.reconnect);
  const installMultiXVpn = useSystemStore((state) => state.installMultiXVpn);
  const setAccountMode = useSystemStore((state) => state.setAccountMode);
  const cancelNetwork = useSystemStore((state) => state.cancelNetwork);

  accountsRef.current = accounts;
  isProRef.current = isPro;

  const showLoadNotice = useCallback((accountId) => {
    setLoadNotices((prev) => (prev[accountId] ? prev : { ...prev, [accountId]: true }));
  }, []);

  const clearLoadNotice = useCallback((accountId) => {
    setLoadNotices((prev) => {
      if (!prev[accountId]) return prev;
      const next = { ...prev };
      delete next[accountId];
      return next;
    });
  }, []);

  const routeSignatureFor = useCallback((account) => {
    const override = accountNetworkOverrides?.[account.accountId] || account.network || null;
    const mode = override && override.mode && override.mode !== 'inherit'
      ? override.mode
      : (globalNetworkMode || 'direct');
    if (mode === 'direct') return { key: 'direct', pending: false };
    if (mode === 'custom') {
      const custom = override?.custom || override?.customProxy || globalCustom || null;
      return {
        key: `custom:${custom?.protocol || ''}:${custom?.host || ''}:${custom?.port || ''}`,
        pending: false,
      };
    }
    if (mode === 'multix_vpn') {
      const status = warpState?.status || 'disconnected';
      return {
        key: `vpn:${status}:${warpState?.port || 40000}`,
        pending: status === 'connecting' || status === 'installing',
      };
    }
    if (mode === 'tor') {
      const status = torState?.status || 'stopped';
      return {
        key: `tor:${status}:${torState?.torPort || 9150}`,
        pending: status === 'starting',
      };
    }
    if (mode === 'access_key') {
      const status = keyState?.singBoxStatus || 'stopped';
      return {
        key: `key:${status}:${keyState?.singBoxPort || ''}`,
        pending: status === 'starting',
      };
    }
    return { key: String(mode), pending: false };
  }, [accountNetworkOverrides, globalNetworkMode, globalCustom, warpState, keyState, torState]);

  const routeSignatureForRef = useRef(routeSignatureFor);
  routeSignatureForRef.current = routeSignatureFor;

  // Effective route for one account (per-account override falling back to the
  // global mode) plus the readiness/error of the engine that route needs. This
  // mirrors AccountCard/SubPanel so the webview overlay agrees with the sidebar.
  const routeEngineFor = useCallback((account) => {
    if (!account) return null;
    const override = accountNetworkOverrides?.[account.accountId] || account.network || null;
    const mode = override && override.mode && override.mode !== 'inherit'
      ? override.mode
      : (globalNetworkMode || 'direct');

    if (mode === 'direct') {
      return { mode, state: 'direct', message: null, statusText: null };
    }
    if (mode === 'multix_vpn') {
      const status = warpState?.status || 'disconnected';
      if (status === 'connected') return { mode, state: 'ready', message: null, statusText: null };
      if (status === 'connecting' || status === 'installing') {
        return {
          mode,
          state: 'connecting',
          message: null,
          statusText: status === 'installing' ? 'Installing MultiX VPN…' : 'Connecting to MultiX VPN…',
        };
      }
      return {
        mode,
        state: 'error',
        message: warpState?.error || 'MultiX VPN is unavailable. Reconnect it from Network settings or switch to Direct.',
        statusText: null,
      };
    }
    if (mode === 'tor') {
      const status = torState?.status || 'stopped';
      if (status === 'running') return { mode, state: 'ready', message: null, statusText: null };
      if (status === 'starting' || torState?.toggling || torState?.restarting) {
        return { mode, state: 'connecting', message: null, statusText: 'Starting Tor…' };
      }
      return {
        mode,
        state: 'error',
        message: torState?.error || 'Tor is unavailable. Reconnect it from Network settings or switch to Direct.',
        statusText: null,
      };
    }
    if (mode === 'access_key') {
      const status = keyState?.singBoxStatus || 'stopped';
      if (status === 'running') return { mode, state: 'ready', message: null, statusText: null };
      if (status === 'starting') {
        return { mode, state: 'connecting', message: null, statusText: 'Starting Access Key…' };
      }
      return {
        mode,
        state: 'error',
        message: keyState?.singBoxError || 'Access Key VPN is unavailable. Reconnect it from Network settings or switch to Direct.',
        statusText: null,
      };
    }
    if (mode === 'custom') {
      const custom = override?.custom || override?.customProxy || globalCustom || null;
      if (custom) return { mode, state: 'ready', message: null, statusText: null };
      return {
        mode,
        state: 'error',
        message: 'Custom proxy is not configured. Add one in Network settings or switch to Direct.',
        statusText: null,
      };
    }
    return {
      mode,
      state: 'error',
      message: `${ROUTE_LABELS[mode] || mode} route is unavailable.`,
      statusText: null,
    };
  }, [accountNetworkOverrides, globalNetworkMode, globalCustom, warpState, keyState, torState]);

  const setRefreshingFor = useCallback((accountId, value) => {
    setRefreshing((prev) => {
      if (value === prev.has(accountId)) return prev;
      const next = new Set(prev);
      if (value) next.add(accountId);
      else next.delete(accountId);
      return next;
    });
  }, []);

  const clearRefreshTimer = useCallback((accountId) => {
    const timer = refreshTimers.current.get(accountId);
    if (!timer) return;
    clearTimeout(timer);
    refreshTimers.current.delete(accountId);
  }, []);

  // Only an explicit Refresh/Hard Refresh may start the spinner, and every stop
  // signal (or the safety timeout) must return it to the idle state.
  const beginRefreshing = useCallback((accountId) => {
    clearRefreshTimer(accountId);
    setRefreshingFor(accountId, true);
    const timer = setTimeout(() => {
      refreshTimers.current.delete(accountId);
      setRefreshingFor(accountId, false);
    }, REFRESH_SAFETY_TIMEOUT);
    refreshTimers.current.set(accountId, timer);
  }, [clearRefreshTimer, setRefreshingFor]);

  const finishRefreshing = useCallback((accountId) => {
    clearRefreshTimer(accountId);
    setRefreshingFor(accountId, false);
  }, [clearRefreshTimer, setRefreshingFor]);

  const applyZoom = useCallback((accountId) => {
    const wv = viewElements.current.get(accountId);
    if (!wv || !wv.isConnected) return;
    const scale = isProRef.current ? readWebviewScale(accountId) : DEFAULT_WEBVIEW_SCALE;
    try {
      wv.setZoomFactor(scale);
    } catch { /* webview not ready */ }
    setScales((prev) => (prev[accountId] === scale ? prev : { ...prev, [accountId]: scale }));
  }, []);

  // Resolve the trusted, absolute file:// URL to dist/preload/webview.js.
  useEffect(() => {
    let cancelled = false;
    const api = window.multix;
    if (!api || !api.system || typeof api.system.webviewPreload !== 'function') return undefined;
    api.system.webviewPreload()
      .then((res) => {
        if (cancelled) return;
        if (res && res.success && res.data && res.data.url) setPreloadUrl(res.data.url);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const sendTranslatorConfig = useCallback((wv, accountId) => {
    if (!wv || !accountId) return;
    const account = accountsRef.current.find((item) => item.accountId === accountId);
    const platform = account ? normalizePlatformId(account.platform) : '';
    if (!account || !isTranslatablePlatform(platform)) return;
    const settings = translatorSettingsFor(account);
    const payload = {
      enabled: translatorEnabledFor(account),
      autoTranslate: settings.autoTranslate !== false,
      // `outgoingLang` is what the webview translator reads for outgoing
      // auto-translation (typed text -> outgoingLang). Passed for Free + Pro.
      outgoingLang: settings.outgoingLanguage,
      // `outgoingLanguage` alias kept for older preloads.
      outgoingLanguage: settings.outgoingLanguage,
      incomingLang: settings.incomingLanguage,
      platform,
    };
    sendToWebview(wv, 'translator:config', payload);
  }, []);

  const updateLoading = useCallback((accountId, isLoading) => {
    setLoading((prev) => {
      const next = new Set(prev);
      if (isLoading) next.add(accountId);
      else next.delete(accountId);
      return next;
    });
    if (isLoading) setStatus(accountId, 'loading');
  }, [setStatus]);

  const createWebview = useCallback((account) => {
    if (viewElements.current.has(account.accountId)) return viewElements.current.get(account.accountId);
    const translatorPlatform = isTranslatablePlatform(account.platform);
    // The translator preload is only attached to Telegram/WhatsApp. Other
    // platforms load as plain webviews with no injected translation engine.
    if (translatorPlatform && !preloadUrl) return null;
    const { document } = window;
    const accountId = account.accountId;
    // Use the platform config as the canonical URL so stored accounts created
    // before the Web K switch still load https://web.telegram.org/k/.
    const targetUrl = platformUrl(account.platform) || account.platformUrl || '';
    const wv = document.createElement('webview');
    wv.id = `view_${accountId}`;
    wv.setAttribute('partition', account.partitionName);
    if (translatorPlatform && preloadUrl) wv.setAttribute('preload', preloadUrl);
    // The main process forces sandbox=true + contextIsolation=true for every
    // webview. Keep the attributes aligned; no allowpopups is set.
    wv.setAttribute('webpreferences', 'contextIsolation=yes, sandbox=yes');
    wv.setAttribute('data-src', targetUrl);
    wv.setAttribute('useragent', webviewUserAgent());
    wv.className = 'mx-webview hidden';
    layoutWebview(wv, false);

    const platform = account.platform;

    const cleanups = [];
    const listen = (target, type, handler, options) => {
      target.addEventListener(type, handler, options);
      cleanups.push(() => {
        try { target.removeEventListener(type, handler, options); } catch { /* ignore */ }
      });
    };
    webviewCleanupsRef.current.set(accountId, cleanups);

    const replyToTranslateRequest = (payload = {}) => {
      const reqId = payload.reqId;
      if (!reqId) return;
      const text = typeof payload.text === 'string' ? payload.text : '';
      const targetLang = typeof payload.targetLang === 'string' ? payload.targetLang : '';
      const sourceLang = typeof payload.sourceLang === 'string' ? payload.sourceLang : 'auto';
      const context = Array.isArray(payload.context) ? payload.context.slice(-4) : [];

      if (!text || !targetLang) {
        sendToWebview(wv, TRANSLATE_RESPONSE_CHANNEL, {
          reqId,
          translatedText: '',
          error: 'missing text or targetLang',
        });
        return;
      }

      void callTranslateApi(text, targetLang, sourceLang, context)
        .then((translatedText) => {
          sendToWebview(wv, TRANSLATE_RESPONSE_CHANNEL, {
            reqId,
            translatedText,
            error: null,
          });
        })
        .catch((err) => {
          const error = err && err.message ? err.message : 'translation failed';
          console.error('[webview-translator] host translation failed:', error);
          sendToWebview(wv, TRANSLATE_RESPONSE_CHANNEL, {
            reqId,
            translatedText: '',
            error,
          });
        });
    };

    const onIpcMessage = (event) => {
      try {
        const payload = event.args && event.args[0] ? event.args[0] : {};
        if (event.channel === 'translator:ready') {
          sendTranslatorConfig(wv, accountId);
          return;
        }
        if (event.channel === TRANSLATOR_LOG_CHANNEL) {
          const message = typeof payload.message === 'string' ? payload.message : JSON.stringify(payload);
          if (payload.level === 'error') console.error('[webview-translator]', message);
          else console.log('[webview-translator]', message);
          return;
        }
        if (event.channel === TRANSLATE_REQUEST_CHANNEL) {
          replyToTranslateRequest(payload);
        }
      } catch (err) {
        console.error('[webview-translator] ipc-message handling failed:', err && err.message);
      }
    };

    // Only a real, non-error main-frame URL may mark the account ready. Chromium
    // fires dom-ready/did-finish-load for its internal chrome-error:// page too;
    // treating that as success is what cleared loadError and left a blank pane.
    const isSuccessfulMainFrame = () => {
      if (failedMainFrameRef.current.has(accountId)) return false;
      try {
        const url = wv.getURL();
        return Boolean(url) && !isErrorPageUrl(url);
      } catch {
        return false;
      }
    };

    const clearFallbackTimer = () => {
      const timer = fallbackTimers.current.get(accountId);
      if (!timer) return;
      clearTimeout(timer);
      fallbackTimers.current.delete(accountId);
    };

    const markReady = () => {
      loadedOnceRef.current.add(accountId);
      failedRef.current.delete(accountId);
      failedMainFrameRef.current.delete(accountId);
      clearFallbackTimer();
      clearLoadNotice(accountId);
      updateLoading(accountId, false);
      setStatus(accountId, 'ready');
      setErrors((prev) => {
        if (!prev[accountId]) return prev;
        const next = { ...prev };
        delete next[accountId];
        return next;
      });
    };

    const onDomReady = () => {
      domReadyRef.current.add(accountId);
      finishRefreshing(accountId);
      if (!isSuccessfulMainFrame()) return;
      applyZoom(accountId);
      // Config handshake trigger: the preload is guaranteed to be alive here.
      sendTranslatorConfig(wv, accountId);
      markReady();
    };

    const onStoppedLoading = () => {
      finishRefreshing(accountId);
      if (!isSuccessfulMainFrame()) return;
      sendTranslatorConfig(wv, accountId);
      markReady();
    };

    const onFinishedLoad = () => {
      finishRefreshing(accountId);
      if (!isSuccessfulMainFrame()) return;
      applyZoom(accountId);
      sendTranslatorConfig(wv, accountId);
      markReady();
    };

    // The preload announces itself so we can push the latest config even if
    // it started after our first dom-ready/did-finish-load dispatch. The same
    // listener also services host-mediated translation requests and logs.
    listen(wv, 'ipc-message', onIpcMessage);

    // Only the very first load may show the blocking full-screen overlay.
    // SPAs (Telegram/WhatsApp) fire did-start-loading for hash navigation,
    // service workers, and subframes; those must never re-lock the UI. They
    // must also never flip the Refresh button into its spinning state — the
    // spinner is driven solely by explicit user refreshes.
    listen(wv, 'did-start-loading', () => {
      clearLoadNotice(accountId);
      if (loadedOnceRef.current.has(accountId)) return;
      updateLoading(accountId, true);
    });
    listen(wv, 'dom-ready', onDomReady);
    listen(wv, 'did-stop-loading', onStoppedLoading);
    listen(wv, 'did-finish-load', onFinishedLoad);
    listen(wv, 'render-process-gone', () => finishRefreshing(accountId));
    listen(wv, 'crashed', () => finishRefreshing(accountId));

    // Title parsing for unread badges.
    listen(wv, 'page-title-updated', (e) => {
      const title = e.title || '';
      const m = title.match(unreadRe);
      const n = m ? parseInt(m[1], 10) : 0;
      setUnread(accountId, n);
    });

    // Retry on flaky load. ERR_ABORTED (-3) is a navigation, not a failure.
    let retries = 0;
    listen(wv, 'did-fail-load', (event) => {
      // Aborted navigations (redirects, SPA route changes) are normal. Just
      // release the loading gate so it can be picked up by the next event.
      if (event.errorCode === -3) {
        if (event.isMainFrame) {
          finishRefreshing(accountId);
          if (!loadedOnceRef.current.has(accountId)) updateLoading(accountId, false);
        }
        return;
      }
      if (!event.isMainFrame) return;
      finishRefreshing(accountId);
      showLoadNotice(accountId);

      if (event.errorCode === -118 && retries < MAX_RETRIES && PROXY_PLATFORMS.includes(platform)) {
        retries += 1;
        updateLoading(accountId, true);
        setTimeout(() => {
          try {
            wv.reload();
          } catch {
            failedMainFrameRef.current.add(accountId);
            updateLoading(accountId, false);
            setStatus(accountId, 'error');
            setErrors((prev) => ({ ...prev, [accountId]: 'load_failed' }));
          }
        }, 5000);
        return;
      }

      // A main-frame failure must never leave a blank webview. Surface the
      // reason on a blocking overlay (with Retry) even if the account loaded
      // before a proxy/network change.
      failedRef.current.add(accountId);
      failedMainFrameRef.current.add(accountId);
      clearFallbackTimer();
      updateLoading(accountId, false);
      setStatus(accountId, 'error');
      const codeSuffix = event.errorCode ? ` (${event.errorCode})` : '';
      const reason = event.errorDescription
        ? `${event.errorDescription}${codeSuffix}`
        : `Load failed${codeSuffix}`;
      setErrors((prev) => ({ ...prev, [accountId]: reason }));
    });

    routeSignaturesRef.current.set(accountId, routeSignatureForRef.current(account));
    containerRef.current.appendChild(wv);
    viewElements.current.set(accountId, wv);

    // Active accounts load immediately, with no artificial queue delay.
    wv.src = targetUrl;

    // Safety net: never let a stalled third-party tracker keep the blocking
    // overlay up on an already-visible page.
    const fallbackTimer = setTimeout(() => {
      fallbackTimers.current.delete(accountId);
      if (loadedOnceRef.current.has(accountId) || failedRef.current.has(accountId)) return;
      markReady();
    }, INITIAL_LOAD_TIMEOUT);
    fallbackTimers.current.set(accountId, fallbackTimer);

    return wv;
  }, [preloadUrl, sendTranslatorConfig, setUnread, setStatus, updateLoading, finishRefreshing, applyZoom, clearLoadNotice, showLoadNotice]);

  useEffect(() => () => {
    fallbackTimers.current.forEach((timer) => clearTimeout(timer));
    fallbackTimers.current.clear();
    refreshTimers.current.forEach((timer) => clearTimeout(timer));
    refreshTimers.current.clear();
    routeReloadTimers.current.forEach((timer) => clearTimeout(timer));
    routeReloadTimers.current.clear();
    webviewCleanupsRef.current.forEach((cleanups) => {
      cleanups.forEach((cleanup) => {
        try { cleanup(); } catch { /* ignore */ }
      });
    });
    webviewCleanupsRef.current.clear();
  }, []);

  // Reload every webview whose effective proxy route changed once the route
  // settles (engine connected/failed, global mode changed, or per-account
  // override changed). Progress/connecting broadcasts update the signature
  // without forcing a premature reload.
  useEffect(() => {
    viewElements.current.forEach((wv, accountId) => {
      if (!wv || !wv.isConnected) return;
      const account = accountsRef.current.find((item) => item.accountId === accountId);
      if (!account) return;
      const signature = routeSignatureFor(account);
      const previous = routeSignaturesRef.current.get(accountId);
      if (!previous) {
        routeSignaturesRef.current.set(accountId, signature);
        return;
      }
      if (previous.key === signature.key) return;
      routeSignaturesRef.current.set(accountId, signature);
      if (signature.pending) return;

      const existing = routeReloadTimers.current.get(accountId);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        routeReloadTimers.current.delete(accountId);
        const target = viewElements.current.get(accountId);
        if (!target || !target.isConnected) return;
        clearLoadNotice(accountId);
        failedRef.current.delete(accountId);
        failedMainFrameRef.current.delete(accountId);
        setErrors((prev) => {
          if (!prev[accountId]) return prev;
          const next = { ...prev };
          delete next[accountId];
          return next;
        });
        navigateWebview(target, account, true);
      }, 250);
      routeReloadTimers.current.set(accountId, timer);
    });
  }, [routeSignatureFor, clearLoadNotice]);

  // Auto-activate the first account immediately so it owns the network/CPU
  // instead of waiting for a staggered background preload.
  useEffect(() => {
    if (activeAccountId) return;
    if (!accounts.length) return;
    onAccountChange(accounts[0].accountId);
  }, [activeAccountId, accounts, onAccountChange]);

  // Push live config updates whenever the account settings change
  // (toggle ON/OFF, outgoing/incoming language changes).
  useEffect(() => {
    viewElements.current.forEach((wv, id) => sendTranslatorConfig(wv, id));
  }, [accounts, sendTranslatorConfig]);

  // Backfill the preload attribute if a webview was created before the URL
  // resolved. Main also enforces the same preload in will-attach-webview.
  useEffect(() => {
    if (!preloadUrl) return;
    viewElements.current.forEach((wv, id) => {
      const account = accountsRef.current.find((item) => item.accountId === id);
      if (!account || !isTranslatablePlatform(account.platform)) return;
      try {
        if (wv.getAttribute('preload') !== preloadUrl) wv.setAttribute('preload', preloadUrl);
      } catch { /* ignore */ }
    });
  }, [preloadUrl]);

  // Switch active account.
  useEffect(() => {
    if (!activeAccountId) return;
    let target = viewElements.current.get(activeAccountId);
    if (!target) {
      const acc = accounts.find((a) => a.accountId === activeAccountId);
      if (!acc) return;
      updateLoading(activeAccountId, true);
      createWebview(acc);
      target = viewElements.current.get(activeAccountId);
      if (!target) return;
    }

    // Pause media in every other webview.
    viewElements.current.forEach((wv, id) => {
      if (id === activeAccountId) return;
      try {
        wv.executeJavaScript(`
          (() => {
            document.querySelectorAll('video, audio').forEach((m) => m.pause());
            document.querySelectorAll('iframe').forEach((iframe) => {
              try { const d = iframe.contentDocument || iframe.contentWindow.document; if (d) d.querySelectorAll('video, audio').forEach((m) => m.pause()); } catch {}
            });
          })();
        `).catch(() => {});
      } catch {}
      layoutWebview(wv, false);
      wv.classList.add('hidden');
    });

    // Show + focus target.
    layoutWebview(target, true);
    target.classList.remove('hidden');
    applyZoom(activeAccountId);

    // Re-assert translator config when switching chats/accounts.
    sendTranslatorConfig(target, activeAccountId);

    // Clear badge for the now-active account.
    setUnread(activeAccountId, 0);
  }, [activeAccountId, accounts, setUnread, createWebview, updateLoading, sendTranslatorConfig, applyZoom]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      if (!activeAccountId) return;
      const wv = viewElements.current.get(activeAccountId);
      if (wv && wv.isConnected) layoutWebview(wv, true);
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [activeAccountId]);

  useEffect(() => {
    if (!activeAccountId) return;
    setScales((prev) => (
      prev[activeAccountId] !== undefined
        ? prev
        : { ...prev, [activeAccountId]: readWebviewScale(activeAccountId) }
    ));
  }, [activeAccountId]);

  useEffect(() => {
    const next = {};
    viewElements.current.forEach((wv, id) => {
      const scale = isPro ? readWebviewScale(id) : DEFAULT_WEBVIEW_SCALE;
      if (wv && wv.isConnected) {
        try { wv.setZoomFactor(scale); } catch { /* ignore */ }
      }
      next[id] = scale;
    });
    setScales((prev) => {
      let changed = false;
      const merged = { ...prev };
      Object.entries(next).forEach(([id, scale]) => {
        if (merged[id] === scale) return;
        merged[id] = scale;
        changed = true;
      });
      return changed ? merged : prev;
    });
  }, [isPro]);

  const activeAccount = activeAccountId ? accounts.find((account) => account.accountId === activeAccountId) : null;
  const activeError = activeAccountId ? errors[activeAccountId] : null;
  const activeEngine = routeEngineFor(activeAccount);
  const engineErrorText = activeEngine?.state === 'error'
    ? (activeEngine.message || 'The route engine is unavailable.')
    : null;
  const isEngineFailure = Boolean(engineErrorText);
  // The engine error takes precedence over a webview load error so the exact
  // reason (e.g. a WARP UDP handshake timeout) is always shown.
  const overlayError = engineErrorText || activeError;
  const overlayConnecting = !overlayError && activeEngine?.state === 'connecting';
  const activeIsLoading = activeAccountId
    ? loading.has(activeAccountId) && !overlayError
    : loading.size > 0;
  const canSwitchToDirect = Boolean(activeAccount && activeEngine && activeEngine.mode !== 'direct');

  const reconnectEngine = useCallback(async (mode) => {
    if (!mode || mode === 'direct' || mode === 'custom') return { success: false };
    try {
      if (mode === 'multix_vpn' && warpState && (warpState.installed === false || warpState.available === false)) {
        return await installMultiXVpn();
      }
      return await reconnect(mode);
    } catch (err) {
      console.warn('[webview] engine reconnect failed:', err && err.message);
      return { success: false };
    }
  }, [reconnect, installMultiXVpn, warpState]);

  const clearActiveFailureState = useCallback(() => {
    if (!activeAccountId) return;
    clearLoadNotice(activeAccountId);
    setErrors((prev) => {
      if (!prev[activeAccountId]) return prev;
      const next = { ...prev };
      delete next[activeAccountId];
      return next;
    });
    failedRef.current.delete(activeAccountId);
    failedMainFrameRef.current.delete(activeAccountId);
  }, [activeAccountId, clearLoadNotice]);

  const retryActive = async () => {
    if (!activeAccountId) return;
    const account = activeAccount || accountsRef.current.find((item) => item.accountId === activeAccountId);
    const target = viewElements.current.get(activeAccountId);
    clearActiveFailureState();
    updateLoading(activeAccountId, true);
    setStatus(activeAccountId, 'loading');

    // Reconnect the required route engine first when that is what broke.
    if (activeEngine && (activeEngine.state === 'error' || activeEngine.state === 'connecting')) {
      await reconnectEngine(activeEngine.mode);
    }

    // loadURL() (not reload()) is required to escape chrome-error://chromewebdata/.
    if (!target || !account || !navigateWebview(target, account, true)) {
      updateLoading(activeAccountId, false);
      setStatus(activeAccountId, 'error');
    }
  };

  const switchToDirect = async () => {
    if (!activeAccountId || !activeAccount) return;
    const target = viewElements.current.get(activeAccountId);
    clearActiveFailureState();
    // Cancel any in-flight connect/probe so switching this account to Direct
    // never waits on a slow VPN handshake.
    void cancelNetwork();
    updateLoading(activeAccountId, true);
    setStatus(activeAccountId, 'loading');
    try {
      const res = await setAccountMode(activeAccount.accountId, activeAccount.partitionName, 'direct');
      if (res && res.success === false) throw new Error(res.error || res.message || 'Could not switch to Direct.');
      if (target && target.isConnected) navigateWebview(target, activeAccount, true);
    } catch (err) {
      updateLoading(activeAccountId, false);
      setStatus(activeAccountId, 'error');
      console.warn('[webview] switch to Direct failed:', err && err.message);
    }
  };

  const refreshActive = useCallback((hard = false) => {
    if (!activeAccountId) return;
    const target = viewElements.current.get(activeAccountId);
    if (!target || !target.isConnected || typeof target.reload !== 'function') return;
    const account = accountsRef.current.find((item) => item.accountId === activeAccountId);
    clearLoadNotice(activeAccountId);
    setErrors((prev) => {
      if (!prev[activeAccountId]) return prev;
      const next = { ...prev };
      delete next[activeAccountId];
      return next;
    });
    failedRef.current.delete(activeAccountId);
    failedMainFrameRef.current.delete(activeAccountId);
    beginRefreshing(activeAccountId);
    try {
      const current = typeof target.getURL === 'function' ? target.getURL() : '';
      if (isErrorPageUrl(current)) {
        const url = webviewTargetUrl(account);
        if (url) target.loadURL(url);
      } else if (hard && typeof target.reloadIgnoringCache === 'function') target.reloadIgnoringCache();
      else target.reload();
    } catch (err) {
      finishRefreshing(activeAccountId);
      console.warn('[webview] refresh skipped:', err && err.message);
    }
  }, [activeAccountId, beginRefreshing, finishRefreshing, clearLoadNotice]);

  const changeScale = useCallback((delta) => {
    if (!activeAccountId) return;
    if (!isProRef.current) {
      openModal('proScale');
      return;
    }
    const next = clampWebviewScale(readWebviewScale(activeAccountId) + delta);
    writeWebviewScale(activeAccountId, next);
    const target = viewElements.current.get(activeAccountId);
    if (target && target.isConnected) {
      try { target.setZoomFactor(next); } catch { /* ignore */ }
    }
    setScales((prev) => ({ ...prev, [activeAccountId]: next }));
  }, [activeAccountId, openModal]);

  const resetScale = useCallback(() => {
    if (!activeAccountId) return;
    if (!isProRef.current) {
      openModal('proScale');
      return;
    }
    writeWebviewScale(activeAccountId, DEFAULT_WEBVIEW_SCALE);
    const target = viewElements.current.get(activeAccountId);
    if (target && target.isConnected) {
      try { target.setZoomFactor(DEFAULT_WEBVIEW_SCALE); } catch { /* ignore */ }
    }
    setScales((prev) => ({ ...prev, [activeAccountId]: DEFAULT_WEBVIEW_SCALE }));
  }, [activeAccountId, openModal]);

  const lockedScaleControl = useCallback(() => openModal('proScale'), [openModal]);

  const activeScale = isPro
    ? (activeAccountId ? (scales[activeAccountId] ?? readWebviewScale(activeAccountId)) : DEFAULT_WEBVIEW_SCALE)
    : DEFAULT_WEBVIEW_SCALE;
  const activeNotice = activeAccountId ? Boolean(loadNotices[activeAccountId]) : false;
  const activeStatus = (overlayError || activeNotice) ? 'error'
    : (overlayConnecting || activeIsLoading) ? 'loading'
      : activeAccount ? 'ready' : 'idle';
  const activeRefreshing = activeAccountId ? refreshing.has(activeAccountId) : false;

  return (
    <div className="relative flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-app">
      {activeAccount ? (
        <WorkspaceToolbar
          account={activeAccount}
          status={activeStatus}
          isPro={isPro}
          scale={activeScale}
          refreshing={activeRefreshing}
          onRefresh={refreshActive}
          onScaleChange={changeScale}
          onResetScale={resetScale}
          onLockedControl={lockedScaleControl}
        />
      ) : null}
      {activeAccount && activeNotice && !overlayError ? (
        <div
          role="status"
          className="flex flex-shrink-0 items-center gap-2 border-b border-warning/30 bg-warning/10 px-3 py-1.5 text-[11px] font-medium text-warning-strong"
        >
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">
            Page didn't load properly. Click Refresh to reload this account.
          </span>
          <Button
            variant="secondary"
            size="xs"
            icon={RefreshCw}
            onClick={() => refreshActive()}
            className="flex-shrink-0 border-warning/40 bg-surface text-warning-strong hover:bg-warning/10"
          >
            Refresh
          </Button>
        </div>
      ) : null}
      <div
        ref={containerRef}
        className="relative min-h-0 min-w-0 w-full flex-1 overflow-hidden bg-app"
        aria-busy={Boolean(activeIsLoading || overlayConnecting)}
      >
        {overlayError ? (
          <div
            role="alert"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-app p-6 text-center animate-fade-in"
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-danger-strong">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">
                {isEngineFailure ? 'Route engine unavailable' : 'This account could not be loaded'}
              </p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-ink-muted">{String(overlayError)}</p>
              {isEngineFailure && activeEngine?.mode ? (
                <p className="mt-2 text-[11px] leading-5 text-ink-muted">
                  Route: {ROUTE_LABELS[activeEngine.mode] || activeEngine.mode}. Reconnect it, or switch this account to Direct.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" size="sm" icon={RefreshCw} onClick={retryActive}>
                Retry
              </Button>
              {canSwitchToDirect ? (
                <Button variant="secondary" size="sm" icon={Globe2} onClick={switchToDirect}>
                  Switch to Direct
                </Button>
              ) : null}
            </div>
          </div>
        ) : overlayConnecting ? (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-app/95 animate-fade-in" aria-live="polite">
            <Spinner size="lg" className="text-accent-strong" />
            <span className="text-xs font-medium text-ink-secondary">
              {activeEngine?.statusText || 'Connecting route engine…'}
            </span>
          </div>
        ) : activeIsLoading ? (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-app/95 animate-fade-in" aria-live="polite">
            <Spinner size="lg" className="text-accent-strong" />
            <span className="text-xs font-medium text-ink-secondary">
              Loading {activeAccount ? activeAccount.accountName : 'account'}…
            </span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
