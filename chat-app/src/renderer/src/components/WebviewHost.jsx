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
import { useUiStore } from '@renderer/store/useUiStore';
import { AlertTriangle, RefreshCw } from 'lucide-react';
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
  const fallbackTimers = useRef(new Map());
  const refreshTimers = useRef(new Map());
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

    const isRealPage = () => {
      try {
        const url = wv.getURL();
        return Boolean(url) && !url.startsWith('about:');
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
      if (!isRealPage()) return;
      applyZoom(accountId);
      // Config handshake trigger: the preload is guaranteed to be alive here.
      sendTranslatorConfig(wv, accountId);
      markReady();
    };

    const onStoppedLoading = () => {
      finishRefreshing(accountId);
      if (!isRealPage()) return;
      sendTranslatorConfig(wv, accountId);
      markReady();
    };

    const onFinishedLoad = () => {
      finishRefreshing(accountId);
      if (!isRealPage()) return;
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
            updateLoading(accountId, false);
            setStatus(accountId, 'error');
            setErrors((prev) => ({ ...prev, [accountId]: 'load_failed' }));
          }
        }, 5000);
        return;
      }

      // Once an account has loaded successfully, keep the blocking overlay out
      // of the way and surface the failure through the subtle inline notice.
      const alreadyLoaded = loadedOnceRef.current.has(accountId);
      failedRef.current.add(accountId);
      clearFallbackTimer();
      updateLoading(accountId, false);
      setStatus(accountId, 'error');
      if (!alreadyLoaded) {
        setErrors((prev) => ({ ...prev, [accountId]: event.errorDescription || 'load_failed' }));
      }
    });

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
    webviewCleanupsRef.current.forEach((cleanups) => {
      cleanups.forEach((cleanup) => {
        try { cleanup(); } catch { /* ignore */ }
      });
    });
    webviewCleanupsRef.current.clear();
  }, []);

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
  const activeIsLoading = activeAccountId
    ? loading.has(activeAccountId) && !activeError
    : loading.size > 0;

  const retryActive = () => {
    if (!activeAccountId) return;
    const target = viewElements.current.get(activeAccountId);
    if (!target) return;
    clearLoadNotice(activeAccountId);
    setErrors((prev) => {
      if (!prev[activeAccountId]) return prev;
      const next = { ...prev };
      delete next[activeAccountId];
      return next;
    });
    failedRef.current.delete(activeAccountId);
    updateLoading(activeAccountId, true);
    setStatus(activeAccountId, 'loading');
    try {
      target.reload();
    } catch {
      updateLoading(activeAccountId, false);
      setStatus(activeAccountId, 'error');
    }
  };

  const refreshActive = useCallback((hard = false) => {
    if (!activeAccountId) return;
    const target = viewElements.current.get(activeAccountId);
    if (!target || !target.isConnected || typeof target.reload !== 'function') return;
    clearLoadNotice(activeAccountId);
    setErrors((prev) => {
      if (!prev[activeAccountId]) return prev;
      const next = { ...prev };
      delete next[activeAccountId];
      return next;
    });
    beginRefreshing(activeAccountId);
    try {
      if (hard && typeof target.reloadIgnoringCache === 'function') target.reloadIgnoringCache();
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
  const activeStatus = (activeError || activeNotice) ? 'error' : activeIsLoading ? 'loading' : activeAccount ? 'ready' : 'idle';
  const activeRefreshing = activeAccountId ? refreshing.has(activeAccountId) : false;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-app">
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
      {activeAccount && activeNotice ? (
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
      <div ref={containerRef} className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-app" aria-busy={activeIsLoading}>
        {activeIsLoading ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2 bg-app/95 animate-fade-in" aria-live="polite">
            <Spinner size="lg" className="text-accent-strong" />
            <span className="text-xs font-medium text-ink-secondary">
              Loading {activeAccount ? activeAccount.accountName : 'account'}…
            </span>
          </div>
        ) : null}
        {activeError ? (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-app p-6 text-center animate-fade-in">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-surface text-warning-strong">
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold text-ink">This account could not be loaded</p>
              <p className="mt-1 max-w-sm text-xs leading-5 text-ink-muted">{String(activeError)}</p>
            </div>
            <Button variant="primary" size="sm" icon={RefreshCw} onClick={retryActive}>
              Retry
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
