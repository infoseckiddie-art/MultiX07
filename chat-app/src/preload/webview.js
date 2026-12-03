/* =============================================================
   preload/webview.js
   Isolated live-translator preload for Telegram (Web K + Web A)
   and WhatsApp Web.

   The engine runs inside the webview preload (contextIsolation on,
   sandbox off). It receives its config from WebviewHost via
   `ipcRenderer.on('translator:config')`, announces readiness with
   `sendToHost('translator:ready')`, translates incoming bubbles
   inline through a host-mediated IPC bridge, and intercepts outgoing
   sends in the window capture phase.

   Translation lines are built with createElement/textContent only -
   never innerHTML.
============================================================= */

import { contextBridge, ipcRenderer } from 'electron';

const TRANSLATION_CLASS = 'multix-translation';
const MAX_TEXT_LENGTH = 1500;
const SCAN_DEBOUNCE_MS = 350;
const RESCAN_INTERVAL_MS = 1200;
const TRANSLATE_TIMEOUT_MS = 30000;
const FAILURE_TTL_MS = 20000;
const MAX_FAILED_KEYS = 200;
const MAX_CONCURRENT_TRANSLATIONS = 6;

const TRANSLATE_REQUEST_CHANNEL = 'multix:translate-request';
const TRANSLATE_RESPONSE_CHANNEL = 'multix:translate-response';
const LOG_CHANNEL = 'multix:log';

const TELEGRAM_EXCLUDE = [
  '.time',
  '.time-inner',
  '.reactions',
  '.reply',
  '.multix-translation',
  '.MessageMeta',
  '.message-time',
  '.clearfix',
  'button',
  'svg',
  'path',
  'use',
];

const WHATSAPP_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
];

const SELECTORS = {
  telegram: {
    incoming: [
      '.bubble:not(.is-out) .message',
      '.bubble:not(.is-out) .translatable-message',
      '.Message:not(.own) .text-content',
    ],
    composer: [
      '.input-message-input:not(.input-message-input-fake)[contenteditable="true"]',
      '#editable-message-text[contenteditable="true"]',
    ],
    sendButton: ['button.btn-send', '.btn-send'],
    exclude: TELEGRAM_EXCLUDE,
  },
  whatsapp: {
    incoming: ['div.message-in span.selectable-text.copyable-text'],
    composer: [
      'footer div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    sendButton: [
      'button[data-testid="send"]',
      'button[aria-label="Send"]',
      'span[data-icon="send"]',
    ],
    exclude: WHATSAPP_EXCLUDE,
  },
};

const CONTEXT_MAX = 4;

const CONTEXT_SELECTORS = {
  telegram: ['.bubble', '.Message'],
  whatsapp: ['div.message-in', 'div.message-out'],
};

let config = {
  enabled: false,
  outgoingLang: 'en',
  incomingLang: 'my',
  platform: '',
};

let started = false;
let pendingStart = false;
let observer = null;
let scanTimer = null;
let scanInterval = null;
let initialTimers = [];
let listenersAttached = false;
let isSendingTranslated = false;
let isSyntheticSend = false;
let activeTranslations = 0;
let requestCounter = 0;
let lastCandidateLogAt = 0;
let lastEmptyLogAt = 0;

const pendingRequests = new Map();
const failedAttempts = new Map();

function serializeArg(arg) {
  if (arg instanceof Error) return arg.message;
  if (arg && typeof arg === 'object') {
    try { return JSON.stringify(arg); } catch { return String(arg); }
  }
  return String(arg);
}

function emitLog(level, args) {
  try {
    ipcRenderer.sendToHost(LOG_CHANNEL, {
      level,
      message: args.map(serializeArg).join(' '),
    });
  } catch { /* host may not be listening yet */ }
}

function log(...args) {
  try { console.log('[webview-translator]', ...args); } catch { /* ignore */ }
  emitLog('info', args);
}

function logError(...args) {
  try { console.error('[webview-translator]', ...args); } catch { /* ignore */ }
  emitLog('error', args);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function currentPlatform() {
  try {
    const host = String(location.hostname || '').toLowerCase();
    if (host.includes('whatsapp')) return 'whatsapp';
    if (host.includes('telegram')) return 'telegram';
  } catch { /* ignore */ }
  return config.platform || '';
}

function selectorsForCurrentPlatform() {
  return SELECTORS[currentPlatform()] || null;
}

function normalizeLang(code, fallback) {
  const raw = String(code || '').trim().toLowerCase().replace(/_/g, '-');
  const base = raw.split('-')[0];
  return base || fallback;
}

function cleanText(text) {
  return String(text || '')
    .replace(/[\u200B\u200C\u200D\uFEFF]/g, '')
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function removeMessageTime(text) {
  let result = String(text || '');
  result = result.replace(/[\uE000-\uF8FF]/g, '');
  result = result.replace(/(^|\s)\d{1,2}:\d{2}(?=\s|$)/g, ' ');
  result = result.replace(/(^|\s)\d{1,2}:\d{2}\s?(?:AM|PM)(?=\s|$)/gi, ' ');
  result = result.replace(/\s+\d{1,2}:\d{2}\s*$/g, '');
  return result.replace(/[ \t]+/g, ' ').trim();
}

function isTimeOnly(text) {
  const value = cleanText(text);
  return /^\d{1,2}:\d{2}$/.test(value) || /^\d{1,2}:\d{2}\s?(?:AM|PM)$/i.test(value);
}

function detectLanguage(text) {
  if (/[\u1000-\u109F]/.test(text)) return 'my';
  if (/[\u4E00-\u9FFF]/.test(text)) return 'zh';
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(text)) return 'ja';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  if (/[\u0980-\u09FF]/.test(text)) return 'bn';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0100-\u017F]/.test(text)) return 'fr';
  if (/[\u00C0-\u00FF]/.test(text)) return 'es';
  if (/[\u1E00-\u1EFF]/.test(text)) return 'vi';
  if (/[\u00C4-\u00DC]/.test(text)) return 'de';
  return 'en';
}

function extractCleanText(element, cfg) {
  if (!element) return '';
  let raw = '';
  try {
    const clone = element.cloneNode(true);
    if (cfg && cfg.exclude && cfg.exclude.length) {
      clone.querySelectorAll(cfg.exclude.join(',')).forEach((node) => {
        try { node.remove(); } catch { /* ignore */ }
      });
    }
    raw = clone.innerText || clone.textContent || '';
  } catch {
    raw = element.innerText || element.textContent || '';
  }
  let text = cleanText(raw);
  if (isTimeOnly(text)) return '';
  text = removeMessageTime(text);
  return text;
}

function contextTextFromNode(node, cfg) {
  if (!node) return '';
  const platform = currentPlatform();
  let textEl = node;
  if (platform === 'telegram') {
    textEl = node.querySelector('.message, .translatable-message, .text-content') || node;
  } else if (platform === 'whatsapp') {
    textEl = node.querySelector('span.selectable-text.copyable-text') || node;
  }
  const text = extractCleanText(textEl, cfg);
  if (!text || text.length > MAX_TEXT_LENGTH) return '';
  return text.slice(0, 240);
}

function contextRoleForNode(node, platform) {
  if (!node || !node.classList) return 'them';
  if (platform === 'telegram') {
    if (node.classList.contains('is-out') || node.classList.contains('own')) return 'me';
    return 'them';
  }
  if (platform === 'whatsapp') {
    if (node.classList.contains('message-out')) return 'me';
    return 'them';
  }
  return 'them';
}

function contextAnchorFor(element, platform) {
  if (!element || !element.closest) return null;
  const selector = platform === 'whatsapp' ? 'div.message-in, div.message-out' : '.bubble, .Message';
  try {
    return element.closest(selector);
  } catch {
    return null;
  }
}

function collectContext(element, max = CONTEXT_MAX) {
  const platform = currentPlatform();
  const selectors = CONTEXT_SELECTORS[platform];
  const cfg = selectorsForCurrentPlatform();
  if (!selectors || !cfg) return [];

  let nodes = [];
  for (const selector of selectors) {
    try {
      document.querySelectorAll(selector).forEach((node) => nodes.push(node));
    } catch { /* ignore invalid selector */ }
  }
  nodes = [...new Set(nodes)].filter((node) => !isTranslationNode(node));
  if (!nodes.length) return [];

  const anchor = contextAnchorFor(element, platform);
  const anchorIndex = anchor ? nodes.indexOf(anchor) : -1;
  const end = anchorIndex >= 0 ? anchorIndex : nodes.length;
  const start = Math.max(0, end - max);
  const recent = nodes.slice(start, end);

  const context = [];
  for (const node of recent) {
    const text = contextTextFromNode(node, cfg);
    if (!text) continue;
    context.push({ role: contextRoleForNode(node, platform), text });
  }
  return context.slice(-max);
}

function isTranslationNode(node) {
  if (!node) return false;
  const element = node.nodeType === 1 ? node : node.parentElement;
  return Boolean(element && element.closest && element.closest('.' + TRANSLATION_CLASS));
}

function handleTranslateResponse(_event, payload) {
  const reqId = payload && payload.reqId;
  if (!reqId) return;
  const pending = pendingRequests.get(reqId);
  if (!pending) return;
  pendingRequests.delete(reqId);
  clearTimeout(pending.timer);
  if (payload.error) {
    pending.reject(new Error(String(payload.error)));
  } else {
    pending.resolve(String(payload.translatedText || ''));
  }
}

function callTranslate(text, targetLang, sourceLang, context) {
  return new Promise((resolve, reject) => {
    const reqId = `${Date.now().toString(36)}-${++requestCounter}`;
    const timer = setTimeout(() => {
      pendingRequests.delete(reqId);
      reject(new Error(`translation request timed out after ${TRANSLATE_TIMEOUT_MS}ms`));
    }, TRANSLATE_TIMEOUT_MS);

    pendingRequests.set(reqId, { resolve, reject, timer });

    try {
      ipcRenderer.sendToHost(TRANSLATE_REQUEST_CHANNEL, {
        reqId,
        text,
        targetLang,
        sourceLang,
        ...(Array.isArray(context) && context.length ? { context } : {}),
      });
    } catch (err) {
      clearTimeout(timer);
      pendingRequests.delete(reqId);
      reject(err);
    }
  });
}

function failureKey(targetLang, text) {
  return `${targetLang}:${text}`;
}

function shouldSkipFailed(key) {
  const at = failedAttempts.get(key);
  if (!at) return false;
  if (Date.now() - at > FAILURE_TTL_MS) {
    failedAttempts.delete(key);
    return false;
  }
  return true;
}

function markFailed(key) {
  failedAttempts.set(key, Date.now());
  while (failedAttempts.size > MAX_FAILED_KEYS) {
    const oldest = failedAttempts.keys().next().value;
    failedAttempts.delete(oldest);
  }
}

function removeTranslationFor(element) {
  if (!element) return;
  const existing = element.__multixTranslationEl;
  if (existing && existing.parentNode) {
    try { existing.remove(); } catch { /* ignore */ }
  }
  element.__multixTranslationEl = null;
  if (element.querySelectorAll) {
    element.querySelectorAll('.' + TRANSLATION_CLASS).forEach((node) => {
      try { node.remove(); } catch { /* ignore */ }
    });
  }
}

function appendTranslation(element, translated, targetLang) {
  removeTranslationFor(element);
  const line = document.createElement('div');
  line.className = TRANSLATION_CLASS;
  line.setAttribute('data-multix-lang', targetLang);
  const text = document.createElement('span');
  text.className = 'multix-translation-text';
  text.textContent = translated;
  text.style.unicodeBidi = 'plaintext';
  line.appendChild(text);
  line.style.marginTop = '4px';
  line.style.paddingTop = '4px';
  line.style.borderTop = '1px solid rgba(128, 128, 128, 0.28)';
  line.style.color = 'rgba(128, 128, 128, 0.95)';
  line.style.lineHeight = '1.55';
  line.style.fontSize = '0.95em';
  line.style.whiteSpace = 'pre-wrap';
  line.style.wordBreak = 'break-word';

  if (targetLang === 'ar') {
    line.setAttribute('dir', 'rtl');
    line.style.direction = 'rtl';
    line.style.textAlign = 'right';
  } else {
    line.setAttribute('dir', 'auto');
    line.style.textAlign = 'left';
  }

  const parent = element.parentNode;
  if (parent) parent.insertBefore(line, element.nextSibling);
  else element.appendChild(line);

  element.__multixTranslationEl = line;
  element.setAttribute('data-multix-translated', targetLang);
}

async function translateIncoming(element, targetLang) {
  if (!config.enabled) return;
  if (!element || element.isConnected === false) return;
  if (isTranslationNode(element)) return;
  if (element.closest && element.closest('[contenteditable="true"]')) return;

  const marked = element.getAttribute && element.getAttribute('data-multix-translated');
  if (marked === targetLang) {
    const existing = element.__multixTranslationEl;
    if (existing && existing.isConnected) return;
    if (element.__multixTranslationText) {
      appendTranslation(element, element.__multixTranslationText, targetLang);
      return;
    }
    element.removeAttribute('data-multix-translated');
  }
  if (element.dataset && element.dataset.multixTranslating === '1') return;
  if (marked && marked !== targetLang) removeTranslationFor(element);

  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return;

  const original = extractCleanText(element, cfg);
  if (!original || original.length > MAX_TEXT_LENGTH) return;
  if (/^https?:\/\/\S+$/i.test(original)) return;

  const sourceLang = detectLanguage(original);
  if (sourceLang === targetLang) {
    element.setAttribute('data-multix-translated', targetLang);
    return;
  }

  const key = failureKey(targetLang, original);
  if (shouldSkipFailed(key)) return;
  if (activeTranslations >= MAX_CONCURRENT_TRANSLATIONS) return;

  element.dataset.multixTranslating = '1';
  activeTranslations += 1;
  try {
    const context = collectContext(element);
    const translated = await callTranslate(original, targetLang, sourceLang, context);
    if (!config.enabled) return;
    if (normalizeLang(config.incomingLang, 'my') !== targetLang) return;

    const finalTranslation = removeMessageTime(cleanText(translated));
    if (!finalTranslation || finalTranslation.toLowerCase() === original.toLowerCase()) {
      markFailed(key);
      return;
    }

    element.__multixTranslationText = finalTranslation;
    appendTranslation(element, finalTranslation, targetLang);
    failedAttempts.delete(key);
    log(`incoming translated ${original.length} chars ${sourceLang}->${targetLang}`);
  } catch (err) {
    markFailed(key);
    if (config.enabled) {
      logError('incoming translation failed', `${sourceLang}->${targetLang}:`, err && err.message ? err.message : err);
    }
  } finally {
    activeTranslations = Math.max(0, activeTranslations - 1);
    if (element.dataset) delete element.dataset.multixTranslating;
  }
}

function scanIncoming() {
  if (!config.enabled) return;
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return;

  const targetLang = normalizeLang(config.incomingLang, 'my');
  const candidates = [];
  for (const selector of cfg.incoming) {
    try {
      document.querySelectorAll(selector).forEach((el) => candidates.push(el));
    } catch { /* ignore invalid selector */ }
  }

  const unique = [...new Set(candidates)];
  const targets = unique.filter(
    (el) => !unique.some((other) => other !== el && el.contains(other))
  );

  if (!targets.length) {
    if (document.visibilityState === 'visible' && Date.now() - lastEmptyLogAt > 15000) {
      lastEmptyLogAt = Date.now();
      log('scan: no incoming candidates yet for', currentPlatform());
    }
    return;
  }

  if (Date.now() - lastCandidateLogAt > 10000) {
    lastCandidateLogAt = Date.now();
    log(`scan: ${targets.length} incoming candidate(s), target=${targetLang}`);
  }

  targets.forEach((el) => {
    if (!config.enabled) return;
    void translateIncoming(el, targetLang);
  });
}

function scheduleScan(delay = SCAN_DEBOUNCE_MS) {
  if (!config.enabled) return;
  clearTimeout(scanTimer);
  scanTimer = setTimeout(scanIncoming, delay);
}

function onMutations(mutations) {
  if (!config.enabled) return;
  for (const mutation of mutations) {
    if (mutation.type === 'characterData') {
      scheduleScan();
      return;
    }
    if (mutation.type !== 'childList') continue;

    for (const node of mutation.addedNodes) {
      if (isTranslationNode(node)) continue;
      scheduleScan();
      return;
    }
    for (const node of mutation.removedNodes) {
      if (isTranslationNode(node)) continue;
      scheduleScan();
      return;
    }
  }
}

function getComposerFromNode(node) {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return null;
  let element = node;
  if (element && element.nodeType === 3) element = element.parentElement;
  if (!element || !element.closest) return null;
  for (const selector of cfg.composer) {
    try {
      const found = element.closest(selector);
      if (found) return found;
    } catch { /* ignore */ }
  }
  return null;
}

function findVisibleComposer() {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return null;
  for (const selector of cfg.composer) {
    try {
      const elements = document.querySelectorAll(selector);
      for (const el of elements) {
        if (el.offsetParent !== null) return el;
      }
    } catch { /* ignore */ }
  }
  return null;
}

function isVisibleElement(el) {
  if (!el) return false;
  try {
    return el.offsetParent !== null || el.getClientRects().length > 0;
  } catch {
    return false;
  }
}

function findSendButton(composer) {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return null;

  const scopes = [];
  const container = composer && composer.closest
    ? composer.closest('.chat-input, .chat-input-main, .chat-input-container, .input-message-container')
    : null;
  if (container) scopes.push(container);
  scopes.push(document);

  for (const scope of scopes) {
    for (const selector of cfg.sendButton) {
      try {
        const elements = scope.querySelectorAll(selector);
        for (const el of elements) {
          const button = el.closest('button') || el;
          if (isVisibleElement(button)) return button;
        }
      } catch { /* ignore */ }
    }
  }
  return null;
}

function getComposerText(composer) {
  if (!composer) return '';
  if (composer.matches && composer.matches('textarea')) return cleanText(composer.value);
  return cleanText(composer.innerText || composer.textContent || '');
}

function setComposerText(composer, text) {
  if (!composer) return;
  try {
    composer.focus();
    if (composer.matches && composer.matches('textarea')) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      if (descriptor && descriptor.set) descriptor.set.call(composer, text);
      else composer.value = text;
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(composer);
      selection.removeAllRanges();
      selection.addRange(range);
    }

    let inserted = false;
    try {
      inserted = document.execCommand('insertText', false, text);
    } catch { /* ignore */ }

    if (!inserted) {
      composer.textContent = text;
    }

    try {
      composer.dispatchEvent(new InputEvent('input', {
        bubbles: true,
        cancelable: true,
        inputType: 'insertText',
        data: text,
      }));
    } catch { /* ignore */ }
  } catch (err) {
    logError('setComposerText error', err && err.message);
  }
}

function sendNow(composer, preferredButton) {
  const usablePreferred = preferredButton && preferredButton.isConnected !== false ? preferredButton : null;
  const button = usablePreferred || findSendButton(composer);
  if (button && typeof button.click === 'function') {
    isSyntheticSend = true;
    try { button.click(); } catch { isSyntheticSend = false; }
    isSyntheticSend = false;
    return;
  }
  if (!composer) return;
  isSyntheticSend = true;
  try {
    composer.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    }));
  } catch { /* ignore */ } finally {
    isSyntheticSend = false;
  }
}

async function translateAndSend(composer, original, preferredButton) {
  const targetLang = normalizeLang(config.outgoingLang, 'en');
  const sourceLang = detectLanguage(original);
  isSendingTranslated = true;
  try {
    log(`outgoing: ${original.length} chars ${sourceLang}->${targetLang}`);
    if (sourceLang !== targetLang) {
      const context = collectContext(null);
      const translated = await callTranslate(original, targetLang, sourceLang, context);
      const finalTranslation = cleanText(translated);
      if (finalTranslation && finalTranslation.toLowerCase() !== original.toLowerCase()) {
        setComposerText(composer, finalTranslation);
        log(`outgoing translated ${original.length} chars ${sourceLang}->${targetLang}`);
        await sleep(120);
      } else {
        log(`outgoing translation returned no change ${sourceLang}->${targetLang}`);
      }
    }
    sendNow(composer, preferredButton);
  } catch (err) {
    logError('outgoing translation failed', `${sourceLang}->${targetLang}:`, err && err.message ? err.message : err);
    sendNow(composer, preferredButton);
  } finally {
    setTimeout(() => { isSendingTranslated = false; }, 700);
  }
}

function onKeyDown(event) {
  if (!config.enabled) return;
  if (isSyntheticSend) {
    isSyntheticSend = false;
    return;
  }
  const isEnter =
    event.key === 'Enter' &&
    !event.shiftKey &&
    !event.isComposing &&
    event.keyCode !== 229;

  if (isSendingTranslated) {
    if (!isEnter) return;
    const composer = getComposerFromNode(event.target) || getComposerFromNode(document.activeElement);
    if (!composer) return;
    // Block extra user sends while the translation/send is in flight.
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  if (!isEnter) return;

  const composer = getComposerFromNode(event.target) || getComposerFromNode(document.activeElement);
  if (!composer) return;

  const original = getComposerText(composer);
  if (!original) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  void translateAndSend(composer, original, null);
}

function onClick(event) {
  if (!config.enabled) return;
  if (isSyntheticSend) {
    isSyntheticSend = false;
    return;
  }

  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return;

  const target = event.target;
  if (!target || !target.closest) return;

  let clickedButton = null;
  for (const selector of cfg.sendButton) {
    try {
      const match = target.closest(selector);
      if (match) {
        clickedButton = match.closest('button') || match;
        break;
      }
    } catch { /* ignore */ }
  }
  if (!clickedButton) return;

  if (isSendingTranslated) {
    // Block extra user clicks while the translation/send is in flight.
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  const composer = getComposerFromNode(document.activeElement) || findVisibleComposer();
  if (!composer) return;

  const original = getComposerText(composer);
  if (!original) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  void translateAndSend(composer, original, clickedButton);
}

function attachListeners() {
  if (listenersAttached) return;
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', onClick, true);
  listenersAttached = true;
}

function detachListeners() {
  if (!listenersAttached) return;
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('click', onClick, true);
  listenersAttached = false;
}

function clearInitialScans() {
  initialTimers.forEach((timer) => clearTimeout(timer));
  initialTimers = [];
}

function startScanInterval() {
  if (scanInterval) return;
  scanInterval = setInterval(() => {
    if (config.enabled) scanIncoming();
  }, RESCAN_INTERVAL_MS);
}

function stopScanInterval() {
  if (!scanInterval) return;
  clearInterval(scanInterval);
  scanInterval = null;
}

function start() {
  if (!config.enabled) return;

  const root = document.documentElement;
  if (!root) {
    if (!pendingStart) {
      pendingStart = true;
      document.addEventListener('DOMContentLoaded', () => {
        pendingStart = false;
        if (config.enabled) start();
      }, { once: true });
    }
    return;
  }

  if (started) {
    startScanInterval();
    scheduleScan(0);
    return;
  }

  started = true;
  observer = new MutationObserver(onMutations);
  observer.observe(root, { childList: true, subtree: true, characterData: true });
  attachListeners();
  startScanInterval();

  clearInitialScans();
  scheduleScan(0);
  initialTimers.push(setTimeout(scanIncoming, 800));
  initialTimers.push(setTimeout(scanIncoming, 2000));
  initialTimers.push(setTimeout(scanIncoming, 4000));
  log(`observer attached on documentElement; rescan every ${RESCAN_INTERVAL_MS}ms`);
}

function stop() {
  started = false;
  clearTimeout(scanTimer);
  scanTimer = null;
  clearInitialScans();
  stopScanInterval();
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  detachListeners();

  pendingRequests.forEach((pending) => {
    clearTimeout(pending.timer);
    try { pending.reject(new Error('translator stopped')); } catch { /* ignore */ }
  });
  pendingRequests.clear();
}

function clearTranslations() {
  document.querySelectorAll('.' + TRANSLATION_CLASS).forEach((el) => {
    try { el.remove(); } catch { /* ignore */ }
  });
  document.querySelectorAll('[data-multix-translated]').forEach((el) => {
    try {
      el.removeAttribute('data-multix-translated');
      el.__multixTranslationEl = null;
      el.__multixTranslationText = null;
    } catch { /* ignore */ }
  });
  document.querySelectorAll('[data-multix-translating]').forEach((el) => {
    try { delete el.dataset.multixTranslating; } catch { /* ignore */ }
  });
  failedAttempts.clear();
}

function applyConfig(next = {}) {
  const previousIncoming = config.incomingLang;
  const previousPlatform = config.platform;

  config = {
    enabled: next.enabled === true,
    outgoingLang: normalizeLang(next.outgoingLang, 'en'),
    incomingLang: normalizeLang(next.incomingLang, 'my'),
    platform: next.platform || previousPlatform || currentPlatform(),
  };

  log(`config updated: enabled=${config.enabled} out=${config.outgoingLang} in=${config.incomingLang}`);

  if (!config.enabled) {
    stop();
    clearTranslations();
    return;
  }

  const incomingChanged = previousIncoming !== config.incomingLang;
  const platformChanged = Boolean(previousPlatform) && previousPlatform !== config.platform;
  if (incomingChanged || platformChanged) {
    // Drop old lines so they are rebuilt for the new target language/selector set.
    clearTranslations();
  }

  start();
  scheduleScan(0);
}

ipcRenderer.on(TRANSLATE_RESPONSE_CHANNEL, handleTranslateResponse);
ipcRenderer.on('translator:config', (_event, next) => {
  try {
    applyConfig(next || {});
  } catch (err) {
    logError('config apply error', err && err.message ? err.message : err);
  }
});

// Expose a tiny compatibility bridge for the page (and for any legacy
// injected code). The engine itself talks to the host via sendToHost.
contextBridge.exposeInMainWorld('electronAPI', {
  translate: (payload) => ipcRenderer.invoke('translate:text', payload || {}),
  translateText: (from, to, text) =>
    ipcRenderer.invoke('translate:text', { text, targetLang: to, sourceLang: from }),
  translateTextToEnglish: (text) =>
    ipcRenderer.invoke('translate:text-to-english', { text }),
});

log('preload loaded on ' + (() => { try { return location.href; } catch { return 'unknown'; } })());

function announceReady() {
  try { ipcRenderer.sendToHost('translator:ready'); } catch { /* ignore */ }
}

announceReady();
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', announceReady, { once: true });
}
try {
  window.addEventListener('load', announceReady, { once: true });
} catch { /* ignore */ }
