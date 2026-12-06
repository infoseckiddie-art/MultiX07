/* =============================================================
   preload/webview.js
   Isolated live-translator preload for Telegram (Web K + Web A)
   and WhatsApp Web. Other platforms never receive this preload.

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
const CONVERSATION_SCAN_DEBOUNCE_MS = 140;
const RESCAN_INTERVAL_MS = 1200;
const TRANSLATE_TIMEOUT_MS = 30000;
const FAILURE_TTL_MS = 20000;
const MAX_FAILED_KEYS = 200;
const MAX_CONCURRENT_TRANSLATIONS = 4;
const VIEWPORT_MARGIN_PX = 320;
const CONVERSATION_RESCAN_DELAYS = [0, 120, 350, 800, 1600];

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

const FACEBOOK_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
  '[role="button"]',
  '[role="heading"]',
  '[aria-hidden="true"]',
];

const DISCORD_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
  '[class*="reactions"]',
  '[class*="reaction_"]',
  '[class*="timestamp"]',
  '[class*="edited"]',
  '[class*="messageEditor"]',
  '[class*="avatar"]',
  '[class*="reply"]',
];

const INSTAGRAM_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
  'time',
  '[role="button"]',
  '[role="heading"]',
  '[aria-hidden="true"]',
];

const TIKTOK_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
  'time',
  '[role="button"]',
  '[role="heading"]',
  '[aria-hidden="true"]',
];

// TikTok DMs rotate obfuscated class names and do not expose stable direction
// classes, so every message row is resolved through this shared list. Keeping
// it in one place makes direction, context and translation anchoring agree.
const TIKTOK_ROW_SELECTOR = [
  '[data-e2e="chat-item"]',
  '[data-e2e="message-item"]',
  '[data-e2e="chat-message"]',
  '[class*="DivChatItem"]',
  '[class*="DivMessageItem"]',
  '[class*="ChatItem"]',
  '[class*="MessageItem"]',
  '[class*="ChatMessage"]',
].join(', ');

const GMAIL_EXCLUDE = [
  '.multix-translation',
  'button',
  'svg',
  'path',
  'use',
  '.gmail_quote',
  '.gmail_signature',
  '.gmail_attr',
  'blockquote',
  '[style*="display: none"]',
  '[style*="display:none"]',
  '[hidden]',
  '[aria-hidden="true"]',
];

const FACEBOOK_SELECTORS = {
  incoming: [
    'div[role="main"] div[role="row"] div[dir="auto"]',
    'div[role="main"] div[role="gridcell"] div[dir="auto"]',
    'div[role="dialog"] div[role="row"] div[dir="auto"]',
    'div[role="dialog"] div[role="gridcell"] div[dir="auto"]',
    'div[role="complementary"] div[role="row"] div[dir="auto"]',
    'div[role="complementary"] div[role="gridcell"] div[dir="auto"]',
  ],
  composer: [
    'div[role="main"] div[role="textbox"][contenteditable="true"]',
    'div[role="dialog"] div[role="textbox"][contenteditable="true"]',
    'div[role="complementary"] div[role="textbox"][contenteditable="true"]',
    'div[role="textbox"][contenteditable="true"]',
  ],
  sendButton: [
    'div[aria-label="Send"][role="button"]',
    'div[aria-label="Press enter to send"]',
    'div[aria-label="Press Enter to send"]',
    'button[aria-label="Send"]',
    '[aria-label="Send"]',
  ],
  exclude: FACEBOOK_EXCLUDE,
};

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
  facebook: FACEBOOK_SELECTORS,
  messenger: FACEBOOK_SELECTORS,
  discord: {
    incoming: [
      'li[id^="chat-messages-"] [id^="message-content-"]',
      '[id^="message-content-"]',
    ],
    composer: [
      'div[role="textbox"][data-slate-editor="true"]',
      '[data-slate-editor="true"][contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    sendButton: [
      'button[aria-label="Send Message"]',
      '[aria-label="Send Message"]',
    ],
    exclude: DISCORD_EXCLUDE,
  },
  instagram: {
    incoming: [
      'div[role="row"] div[dir="auto"]',
      'div[role="gridcell"] div[dir="auto"]',
      '[role="grid"] div[dir="auto"]',
    ],
    composer: [
      'div[role="textbox"][contenteditable="true"]',
      'textarea[placeholder]',
    ],
    sendButton: [
      'div[role="button"][aria-label="Send"]',
      'button[aria-label="Send"]',
      '[aria-label="Send"]',
    ],
    exclude: INSTAGRAM_EXCLUDE,
  },
  tiktok: {
    incoming: [
      '[data-e2e="chat-item"] [data-e2e="chat-item-text"]',
      '[data-e2e="chat-item"] [data-e2e="message-text"]',
      '[data-e2e="chat-item"] p',
      '[data-e2e="chat-item"]',
      '[data-e2e="message-item"] [data-e2e="message-text"]',
      '[data-e2e="message-item"]',
      '[data-e2e="chat-message"] [data-e2e="chat-message-text"]',
      '[data-e2e="chat-message"]',
      '[data-e2e="message-content"]',
      '[data-e2e="chat-message-text"]',
      '[class*="DivTextContainer"]',
      '[class*="PText"]',
      '[class*="MessageContent"]',
      '[class*="MessageText"]',
      '[class*="ChatMessage"]',
    ],
    composer: [
      '[data-e2e="message-input-area"] [contenteditable="true"]',
      '[data-e2e="message-input-area"] div[contenteditable="true"]',
      '[data-e2e="message-input-area"] textarea',
      '[data-e2e="chat-input"] [contenteditable="true"]',
      '[data-e2e="message-input"] [contenteditable="true"]',
      '[class*="MessageInput"] [contenteditable="true"]',
      '[class*="message-input"] [contenteditable="true"]',
      '[class*="DivInput"] [contenteditable="true"]',
      '[class*="InputContainer"] [contenteditable="true"]',
      '[class*="InputWrapper"] [contenteditable="true"]',
      '[class*="DivEditor"][contenteditable="true"]',
      '[class*="Editor"][contenteditable="true"]',
      'div[contenteditable="true"][role="textbox"]',
      'textarea[placeholder]',
      'footer [contenteditable="true"]',
      'footer div[contenteditable="true"]',
      '[contenteditable="true"]',
    ],
    sendButton: [
      '[data-e2e="message-send"]',
      '[data-e2e="send-message"]',
      '[data-e2e="message-send-button"]',
      '[data-e2e="chat-send"]',
      '[aria-label="Send"]',
      '[aria-label="Send message"]',
      '[class*="SendButton"]',
      'button[type="submit"]',
    ],
    exclude: TIKTOK_EXCLUDE,
  },
  gmail: {
    incoming: [
      'div[role="listitem"] .a3s.aiL',
      '.a3s.aiL',
      '.adn.ads',
    ],
    composer: [
      'div[role="textbox"][contenteditable="true"][aria-label]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    sendButton: [],
    exclude: GMAIL_EXCLUDE,
  },
};

const CONTEXT_MAX = 4;

const CONTEXT_SELECTORS = {
  telegram: ['.bubble', '.Message'],
  whatsapp: ['div.message-in', 'div.message-out'],
  facebook: [
    'div[role="main"] div[role="row"]',
    'div[role="main"] div[role="gridcell"]',
    'div[role="dialog"] div[role="row"]',
    'div[role="dialog"] div[role="gridcell"]',
    'div[role="complementary"] div[role="row"]',
    'div[role="complementary"] div[role="gridcell"]',
  ],
  messenger: [
    'div[role="main"] div[role="row"]',
    'div[role="main"] div[role="gridcell"]',
    'div[role="dialog"] div[role="row"]',
    'div[role="dialog"] div[role="gridcell"]',
    'div[role="complementary"] div[role="row"]',
    'div[role="complementary"] div[role="gridcell"]',
  ],
  discord: ['li[id^="chat-messages-"]'],
  instagram: [
    'div[role="row"]',
    'div[role="gridcell"]',
  ],
  tiktok: [
    TIKTOK_ROW_SELECTOR,
    '[class*="DivTextContainer"]',
  ],
  gmail: [
    '.a3s.aiL',
    '.adn.ads',
  ],
};

// Active-conversation anchors used to detect chat switches and to scope the
// scan to the messages that are actually rendered in the open conversation.
const TELEGRAM_ACTIVE_CHAT_SELECTORS = [
  '#column-center .chat.tabs-tab.active',
  '.chat.tabs-tab.active',
  '#column-center .chat.active',
  '.chat.active',
  '#column-center .chat-container',
  '.chat-container',
];
const TELEGRAM_CHAT_TITLE_SELECTORS = [
  '.chat.tabs-tab.active .topbar .peer-title',
  '#column-center .chat.active .topbar .peer-title',
  '.chat.active .topbar .peer-title',
  '.chat-info .peer-title',
  '.topbar .peer-title',
  '.chat.active .peer-title',
];
const WHATSAPP_ACTIVE_CHAT_SELECTORS = ['#main'];
const WHATSAPP_CHAT_TITLE_SELECTORS = [
  '#main header [data-testid="conversation-info-header-chat-title"]',
  '#main header span[dir="auto"][title]',
  '#main header span[title]',
];

let config = {
  enabled: false,
  autoTranslate: true,
  outgoingLang: 'en',
  incomingLang: 'my',
  platform: '',
};

let started = false;
let pendingStart = false;
let observer = null;
let intersectionObserver = null;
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
let lastObservedUrl = '';
let lastConversationKey = '';
let chatObserver = null;
let chatObserverRoot = null;
let conversationTimers = [];
let lastConversationLogAt = 0;
let tiktokRouteActiveState = null;
let lastTikTokDetectLogAt = 0;
let lastTikTokEmptyLogAt = 0;

const pendingRequests = new Map();
const failedAttempts = new Map();
const observedElements = new Set();
const translationQueue = [];
const queuedElements = new Set();
let discordNameCache = { names: [], at: 0 };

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

// Dedicated, low-noise DevTools trace for the TikTok DM adapter.
function tiktokDebug(...args) {
  try { console.debug('[MultiX TikTok]', ...args); } catch { /* ignore */ }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function hostMatches(host, domain) {
  return host === domain || host.endsWith(`.${domain}`);
}

// Live translation is intentionally limited to Telegram Web (K/A) and
// WhatsApp Web. Every other platform runs as a normal webview with no
// translator routing, observers or outgoing-editor hooks.
const LIVE_TRANSLATION_PLATFORMS = new Set(['telegram', 'whatsapp']);

function currentPlatform() {
  try {
    const host = String(location.hostname || '').toLowerCase();
    if (hostMatches(host, 'web.telegram.org') || hostMatches(host, 'telegram.org')) return 'telegram';
    if (hostMatches(host, 'web.whatsapp.com') || hostMatches(host, 'whatsapp.com')) return 'whatsapp';
  } catch { /* ignore */ }
  return '';
}

function isLiveTranslationPlatform(platform) {
  return LIVE_TRANSLATION_PLATFORMS.has(platform);
}

function platformRouteActive(platform) {
  return isLiveTranslationPlatform(platform);
}

// Telegram/WhatsApp are SPAs as well. Compare the URL on each scan tick so
// route changes are picked up even when history.pushState emits no popstate.
function checkUrlChange() {
  let href = '';
  try { href = String(location.href || ''); } catch { /* ignore */ }
  if (!href || href === lastObservedUrl) return false;
  lastObservedUrl = href;
  onRouteChange();
  return true;
}

function firstVisibleMatch(selectors) {
  for (const selector of selectors) {
    let nodes;
    try { nodes = document.querySelectorAll(selector); } catch { continue; }
    for (const node of nodes) {
      if (isVisibleElement(node)) return node;
    }
  }
  return null;
}

// Resolve the container that currently renders the open conversation. Used to
// scope scans to the active chat and to attach a direct MutationObserver so a
// chat switch is noticed even when the SPA does not touch the URL hash.
function findActiveChatRoot(platform) {
  if (platform === 'whatsapp') {
    return firstVisibleMatch(WHATSAPP_ACTIVE_CHAT_SELECTORS)
      || document.querySelector(WHATSAPP_ACTIVE_CHAT_SELECTORS[0])
      || null;
  }
  if (platform !== 'telegram') return null;

  const root = firstVisibleMatch(TELEGRAM_ACTIVE_CHAT_SELECTORS);
  if (root) return root;

  // Telegram A fallback: anchor on a rendered bubble and walk up to its column.
  try {
    const bubble = document.querySelector('.bubble, .Message');
    if (bubble && bubble.closest) {
      return bubble.closest('#column-center, .chat, .chat-container') || null;
    }
  } catch { /* ignore */ }
  return null;
}

function conversationKeyFor(platform) {
  if (platform === 'whatsapp') {
    const title = firstVisibleMatch(WHATSAPP_CHAT_TITLE_SELECTORS);
    const text = cleanText(title ? (title.getAttribute('title') || title.textContent || '') : '');
    return text ? `whatsapp:${text}` : '';
  }

  let hash = '';
  try { hash = String(location.hash || '').replace(/^#/, '').trim(); } catch { /* ignore */ }
  const title = firstVisibleMatch(TELEGRAM_CHAT_TITLE_SELECTORS);
  const titleText = cleanText(title ? (title.getAttribute('title') || title.textContent || '') : '');
  if (!hash && !titleText) return '';
  return `telegram:${hash}|${titleText}`;
}

function checkConversationChange() {
  if (!config.enabled) return false;
  const platform = currentPlatform();
  if (!isLiveTranslationPlatform(platform)) return false;
  const key = conversationKeyFor(platform);
  if (!key || key === lastConversationKey) return false;
  lastConversationKey = key;
  onConversationChange(key);
  return true;
}

function clearConversationTimers() {
  conversationTimers.forEach((timer) => clearTimeout(timer));
  conversationTimers = [];
}

// Re-scan a few times after a switch because Telegram/WhatsApp paint the new
// conversation asynchronously. Duplicate work is avoided by the per-node hash.
function scheduleConversationScan() {
  clearConversationTimers();
  for (const delay of CONVERSATION_RESCAN_DELAYS) {
    conversationTimers.push(setTimeout(() => {
      if (!config.enabled) return;
      checkConversationChange();
      scanIncoming();
    }, delay));
  }
}

function onConversationChange(key) {
  if (!config.enabled) return;
  ensureObserver();
  const platform = currentPlatform();
  ensureChatObserver(findActiveChatRoot(platform));
  if (Date.now() - lastConversationLogAt > 2000) {
    lastConversationLogAt = Date.now();
    log(`conversation opened/switched (${key}); scanning existing messages`);
  }
  // Translate what is already on screen right now, then keep catching nodes as
  // the app finishes painting the conversation.
  scanIncoming();
  scheduleConversationScan();
}

// Mutations inside the active chat container signal both new incoming bubbles
// and conversation switches on apps that do not touch the URL/hash. Our own
// injected translation lines are ignored so they never re-trigger work.
function onChatMutations(mutations) {
  if (!config.enabled) return;
  let relevant = false;
  for (const mutation of mutations) {
    if (isTranslationNode(mutation.target)) continue;
    if (mutation.type === 'characterData') { relevant = true; break; }
    if (mutation.type !== 'childList') continue;
    for (const node of mutation.addedNodes) {
      if (!isTranslationNode(node)) { relevant = true; break; }
    }
    if (relevant) break;
    for (const node of mutation.removedNodes) {
      if (!isTranslationNode(node)) { relevant = true; break; }
    }
    if (relevant) break;
  }
  if (!relevant) return;

  const platform = currentPlatform();
  if (!isLiveTranslationPlatform(platform)) return;
  // Re-resolve the active-chat root in case the SPA re-rendered/replaced it.
  const root = findActiveChatRoot(platform);
  if (root) ensureChatObserver(root);
  // Detect chat open/switch, then scan existing + newly added incoming bubbles.
  checkConversationChange();
  scheduleScan(CONVERSATION_SCAN_DEBOUNCE_MS);
}

function ensureChatObserver(root) {
  if (!root) {
    if (chatObserver) {
      chatObserver.disconnect();
      chatObserver = null;
    }
    chatObserverRoot = null;
    return;
  }
  if (chatObserver && chatObserverRoot === root) return;
  if (chatObserver) chatObserver.disconnect();
  chatObserverRoot = root;
  try {
    chatObserver = new MutationObserver(onChatMutations);
    chatObserver.observe(root, { childList: true, subtree: true, characterData: true });
  } catch {
    chatObserver = null;
    chatObserverRoot = null;
  }
}

function selectorsForCurrentPlatform() {
  const platform = currentPlatform();
  if (!platformRouteActive(platform)) return null;
  return SELECTORS[platform] || null;
}

// Gmail email bodies can be much longer than a chat bubble.
function maxTextLengthFor(platform) {
  return platform === 'gmail' ? 8000 : MAX_TEXT_LENGTH;
}

function normalizeLang(code, fallback) {
  const raw = String(code || '').trim().toLowerCase().replace(/_/g, '-');
  if (!raw || raw === 'auto') return fallback;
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

function isUiNoiseText(text, platform) {
  const value = cleanText(text);
  if (!value) return true;
  if (/^(active now|edited|seen|delivered|sent|today|yesterday)$/i.test(value)) return true;
  if (platform === 'discord' && /^(click to react|add reaction|react)$/i.test(value)) return true;
  return false;
}

function isTikTokSystemPlaceholder(text) {
  const value = cleanText(text);
  if (!value) return false;
  return /this message type isn['’]?t supported|message type is not supported|unsupported message|couldn['’]?t (load|be loaded)|message unavailable/i.test(value);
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

function hashText(value) {
  const input = String(value || '');
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = ((hash << 5) + hash) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

function translationHash(text, targetLang) {
  return hashText(`${targetLang}\u0000${text}`);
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

function elementRect(element) {
  try { return element.getBoundingClientRect(); } catch { return null; }
}

function chatRootFor(element) {
  if (!element || !element.closest) return null;
  try {
    return element.closest('[role="main"], [role="dialog"], [role="complementary"]');
  } catch {
    return null;
  }
}

function facebookIsOutgoing(element) {
  if (!element || !element.closest) return false;
  const row = element.closest('div[role="row"], div[role="gridcell"]') || element;

  const labelNodes = [element, row, row.parentElement];
  for (const node of labelNodes) {
    if (!node || !node.getAttribute) continue;
    const label = node.getAttribute('aria-label') || '';
    if (/(you sent|sent by you|you:)/i.test(label)) return true;
  }

  try {
    if (row.querySelector && row.querySelector('[aria-label*="You sent" i], [aria-label*="Sent by you" i]')) {
      return true;
    }
  } catch { /* ignore selector support */ }

  const textStart = cleanText(row.textContent || '').slice(0, 80);
  if (/^you sent\b/i.test(textStart)) return true;

  const root = chatRootFor(element);
  const rect = elementRect(element);
  if (root && rect) {
    const rootRect = elementRect(root);
    if (rootRect && rootRect.width > 0) {
      const center = rect.left + rect.width / 2;
      const rootCenter = rootRect.left + rootRect.width / 2;
      const tolerance = Math.max(18, rootRect.width * 0.06);
      if (center > rootCenter + tolerance) return true;
      if (center < rootCenter - tolerance) return false;
    }
  }
  return false;
}

// Find the nearest scrollable message-list container so direction detection
// is relative to the conversation column, not the whole window (which may be
// offset by sidebars on Instagram/TikTok).
function scrollableMessageRoot(element) {
  let node = element && element.parentElement ? element.parentElement : null;
  let depth = 0;
  while (node && depth < 14) {
    try {
      const style = window.getComputedStyle(node);
      const scrolls = /(auto|scroll|overlay)/.test(style.overflowY || '');
      if (scrolls && node.scrollHeight > node.clientHeight + 16) return node;
    } catch { /* ignore */ }
    node = node.parentElement;
    depth += 1;
  }
  return null;
}

// Instagram and TikTok do not expose stable direction classes, so classify
// using the bubble's horizontal center against the conversation container.
function geometryIsOutgoing(element, platform) {
  if (!element || !element.closest) return false;
  let row = element;
  try {
    if (platform === 'instagram') {
      row = element.closest('div[role="row"], div[role="gridcell"]') || element;
    } else if (platform === 'tiktok') {
      row = element.closest('[data-e2e="chat-item"], [data-e2e="message-item"]') || element;
    }
  } catch { /* ignore */ }

  const bubble = elementRect(element) || elementRect(row);
  const root = scrollableMessageRoot(row)
    || chatRootFor(row)
    || (row.closest ? row.closest('section, main') : null);
  const rootRect = elementRect(root);
  if (!bubble || !rootRect || rootRect.width <= 0) return false;

  const center = bubble.left + bubble.width / 2;
  const rootCenter = rootRect.left + rootRect.width / 2;
  const tolerance = Math.max(16, rootRect.width * 0.06);
  if (center > rootCenter + tolerance) return true;
  if (center < rootCenter - tolerance) return false;

  // Short bubbles: fall back to right-edge position inside the column.
  return bubble.right > rootRect.left + rootRect.width * 0.7;
}

function instagramIsOutgoing(element) {
  return geometryIsOutgoing(element, 'instagram');
}

function tiktokMessageRow(element) {
  if (!element || !element.closest) return element;
  try {
    return element.closest(TIKTOK_ROW_SELECTOR) || element;
  } catch {
    return element;
  }
}

// TikTok message text containers are sometimes full-width wrappers and the
// inbox page has an outer scroll area that spans the conversation sidebar too.
// Measuring against that outer root pushes the reference center left, which
// made every incoming bubble look right-aligned (and therefore "outgoing", so
// it was skipped). Anchor on the message row itself instead: incoming bubbles
// hug its left edge, outgoing bubbles its right edge.
function tiktokIsOutgoing(element) {
  if (!element || !element.closest) return false;
  const row = tiktokMessageRow(element);

  const rowClass = String((row && row.className) || '').toLowerCase();
  if (/(^|\s|-)(is-out|outgoing|own|self|from-me|fromme)(\s|-|$)/.test(rowClass)) return true;
  if (/(^|\s|-)(incoming|from-them|fromthem)(\s|-|$)/.test(rowClass)) return false;

  const bubble = elementRect(element) || elementRect(row);
  const anchorRect = elementRect(row);
  const fallbackRoot = row === element
    ? (scrollableMessageRoot(row)
      || chatRootFor(row)
      || (row.closest ? row.closest('section, main') : null))
    : null;
  const reference = (anchorRect && anchorRect.width > 0) ? anchorRect : elementRect(fallbackRoot);
  if (!bubble || !reference || reference.width <= 0) return false;

  const center = bubble.left + bubble.width / 2;
  const referenceCenter = reference.left + reference.width / 2;
  const tolerance = Math.max(12, reference.width * 0.08);

  // Full-width bubbles cannot be judged by center alone; only treat them as
  // outgoing when they clearly favour the right side of the row.
  if (bubble.width >= reference.width * 0.82) {
    return center > referenceCenter + reference.width * 0.14;
  }
  return center > referenceCenter + tolerance;
}

function normalizeUsername(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/^@/, '')
    .replace(/^~/, '')
    .replace(/#\d{1,4}$/, '')
    .trim();
}

function usernamesMatch(a, b) {
  const x = normalizeUsername(a);
  const y = normalizeUsername(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.length >= 3 && y.length >= 3 && (x.includes(y) || y.includes(x))) return true;
  return false;
}

function getDiscordCurrentUserNames(force = false) {
  const now = Date.now();
  if (!force && discordNameCache.names.length && now - discordNameCache.at < 5000) {
    return discordNameCache.names;
  }

  const names = new Set();
  const selectors = [
    'section[aria-label="User area"] [class*="panelTitleContainer_"]',
    'section[aria-label="User area"] [class*="nameTag_"]',
    'section[aria-label="User area"] [class*="userTagUsername_"]',
    '[class*="nameTag_"] [class*="panelTitleContainer_"]',
    '[class*="panelTitleContainer_"]',
    '[class*="userTagUsername_"]',
  ];

  for (const selector of selectors) {
    try {
      document.querySelectorAll(selector).forEach((node) => {
        const text = cleanText(node.textContent || node.getAttribute('title') || '');
        if (text && text.length <= 80) names.add(text);
        const title = node.getAttribute && node.getAttribute('title');
        if (title) {
          const normalized = cleanText(title);
          if (normalized && normalized.length <= 80) names.add(normalized);
        }
      });
    } catch { /* ignore invalid selector */ }
  }

  discordNameCache = { names: [...names], at: now };
  return discordNameCache.names;
}

function discordAuthorName(item) {
  if (!item) return '';
  let node = item;
  for (let depth = 0; node && depth < 10; depth += 1, node = node.previousElementSibling) {
    if (node.nodeType !== 1) continue;
    const header = node.querySelector(
      'h3 [class*="username_"], [id^="message-username-"], [class*="username_"]'
    );
    if (header) {
      const text = cleanText(header.textContent || header.getAttribute('title') || '');
      if (text) return text;
    }
    if (node !== item) {
      const aria = node.getAttribute && node.getAttribute('aria-label');
      if (aria) {
        const candidate = cleanText(String(aria).split(',')[0]);
        if (candidate) return candidate;
      }
    }
  }

  const aria = item.getAttribute && item.getAttribute('aria-label');
  if (aria) {
    const candidate = cleanText(String(aria).split(',')[0]);
    if (candidate && !/^\d/.test(candidate)) return candidate;
  }
  return '';
}

function discordIsOutgoing(element) {
  const item = element && element.closest ? element.closest('li[id^="chat-messages-"]') : null;
  const author = discordAuthorName(item || element);
  if (!author) return false;
  const names = getDiscordCurrentUserNames();
  return names.some((name) => usernamesMatch(name, author));
}

function isFacebookPlatform(platform) {
  return platform === 'facebook' || platform === 'messenger';
}

function isIncomingTarget(element, platform) {
  if (isFacebookPlatform(platform)) return !facebookIsOutgoing(element);
  if (platform === 'discord') return !discordIsOutgoing(element);
  if (platform === 'instagram') return !instagramIsOutgoing(element);
  if (platform === 'tiktok') return !tiktokIsOutgoing(element);
  return true;
}

function isEligibleIncomingElement(element, platform) {
  if (!element || element.nodeType !== 1 || element.isConnected === false) return false;
  if (isTranslationNode(element)) return false;
  if (element.closest && element.closest('[contenteditable="true"]')) return false;
  if (element.closest && element.closest('.' + TRANSLATION_CLASS)) return false;

  if (isFacebookPlatform(platform) || platform === 'instagram' || platform === 'tiktok') {
    if (element.matches && element.matches('button, [role="button"], time')) return false;
    if (element.closest && element.closest('h1, h2, h3, h4, [role="heading"]')) return false;
  }

  const text = cleanText(element.textContent || '');
  if (!text || text.length > maxTextLengthFor(platform)) return false;
  if (isTimeOnly(text) || isUiNoiseText(text, platform)) return false;
  if (platform === 'tiktok' && isTikTokSystemPlaceholder(text)) return false;
  if (/^https?:\/\/\S+$/i.test(text)) return false;
  return true;
}

function tiktokTextNodeFrom(node) {
  if (!node || !node.querySelector) return node;
  const selectors = [
    '[data-e2e="chat-item-text"]',
    '[data-e2e="message-text"]',
    '[data-e2e="chat-message-text"]',
    '[class*="DivTextContainer"]',
    '[class*="PText"]',
    '[class*="MessageContent"]',
    '[class*="MessageText"]',
    'p',
  ];
  for (const selector of selectors) {
    try {
      const found = node.querySelector(selector);
      if (found && !found.closest('.' + TRANSLATION_CLASS)) return found;
    } catch { /* ignore invalid selector */ }
  }
  return node;
}

function contextTextFromNode(node, cfg) {
  if (!node) return '';
  const platform = currentPlatform();
  let textEl = node;

  if (platform === 'telegram') {
    textEl = node.querySelector('.message, .translatable-message, .text-content') || node;
  } else if (platform === 'whatsapp') {
    textEl = node.querySelector('span.selectable-text.copyable-text') || node;
  } else if (isFacebookPlatform(platform)) {
    let best = null;
    node.querySelectorAll('div[dir="auto"]').forEach((candidate) => {
      if (candidate.closest('.' + TRANSLATION_CLASS)) return;
      const value = cleanText(candidate.textContent || '');
      if (value && (!best || value.length > best.length)) best = { el: candidate, length: value.length };
    });
    textEl = best ? best.el : node;
  } else if (platform === 'discord') {
    textEl = node.querySelector('[id^="message-content-"]') || node;
  } else if (platform === 'instagram') {
    textEl = node.querySelector('div[dir="auto"]') || node;
  } else if (platform === 'tiktok') {
    textEl = tiktokTextNodeFrom(node) || node;
  } else if (platform === 'gmail') {
    textEl = node.querySelector('.a3s.aiL') || node;
  }

  const text = extractCleanText(textEl, cfg);
  if (!text || text.length > maxTextLengthFor(platform)) return '';
  return text.slice(0, 240);
}

function contextRoleForNode(node, platform) {
  if (!node) return 'them';
  if (platform === 'telegram') {
    if (node.classList && (node.classList.contains('is-out') || node.classList.contains('own'))) return 'me';
    return 'them';
  }
  if (platform === 'whatsapp') {
    if (node.classList && node.classList.contains('message-out')) return 'me';
    return 'them';
  }
  if (isFacebookPlatform(platform)) {
    const textEl = node.querySelector('div[dir="auto"]') || node;
    return facebookIsOutgoing(textEl) ? 'me' : 'them';
  }
  if (platform === 'discord') {
    const content = node.querySelector('[id^="message-content-"]') || node;
    return discordIsOutgoing(content) ? 'me' : 'them';
  }
  if (platform === 'instagram') {
    const content = node.querySelector('div[dir="auto"]') || node;
    return instagramIsOutgoing(content) ? 'me' : 'them';
  }
  if (platform === 'tiktok') {
    const content = tiktokTextNodeFrom(node) || node;
    return tiktokIsOutgoing(content) ? 'me' : 'them';
  }
  return 'them';
}

function contextAnchorFor(element, platform) {
  if (!element || !element.closest) return null;
  let selector = '.bubble, .Message';
  if (platform === 'whatsapp') selector = 'div.message-in, div.message-out';
  else if (isFacebookPlatform(platform)) selector = 'div[role="row"], div[role="gridcell"]';
  else if (platform === 'discord') selector = 'li[id^="chat-messages-"]';
  else if (platform === 'instagram') selector = 'div[role="row"], div[role="gridcell"]';
  else if (platform === 'tiktok') {
    selector = TIKTOK_ROW_SELECTOR;
  }
  else if (platform === 'gmail') selector = '.a3s.aiL, .adn.ads';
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
  if (isFacebookPlatform(platform) && anchor) {
    const root = chatRootFor(anchor);
    if (root) nodes = nodes.filter((node) => root.contains(node));
  }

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

// Gmail gets a collapsible card instead of the inline chat-style line so long
// email translations stay readable and do not disrupt the message layout.
function createGmailPanel(translated, targetLang, meta = {}) {
  const panel = document.createElement('div');
  panel.className = `${TRANSLATION_CLASS} ${TRANSLATION_CLASS}-gmail`;
  panel.setAttribute('data-mx-platform', 'gmail');
  panel.setAttribute('data-mx-state', 'translated');
  panel.setAttribute('data-multix-lang', targetLang);
  if (meta.hash) panel.setAttribute('data-mx-hash', meta.hash);
  panel.style.margin = '8px 0';
  panel.style.border = '1px solid rgba(128, 128, 128, 0.28)';
  panel.style.borderRadius = '8px';
  panel.style.background = 'rgba(128, 128, 128, 0.06)';
  panel.style.overflow = 'hidden';
  panel.style.fontSize = '0.92em';
  panel.style.lineHeight = '1.55';

  const header = document.createElement('button');
  header.type = 'button';
  header.className = 'multix-gmail-toggle';
  header.setAttribute('aria-expanded', 'true');
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.gap = '6px';
  header.style.width = '100%';
  header.style.padding = '6px 10px';
  header.style.border = 'none';
  header.style.borderBottom = '1px solid rgba(128, 128, 128, 0.2)';
  header.style.background = 'transparent';
  header.style.color = 'rgba(120, 120, 120, 0.98)';
  header.style.font = 'inherit';
  header.style.fontWeight = '600';
  header.style.cursor = 'pointer';
  header.style.textAlign = 'left';

  const chevron = document.createElement('span');
  chevron.textContent = '\u25BE';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.style.fontSize = '0.85em';
  chevron.style.transition = 'transform 120ms ease';

  const label = document.createElement('span');
  label.textContent = `MultiX translation (${String(targetLang || '').toUpperCase()})`;

  header.appendChild(chevron);
  header.appendChild(label);

  const body = document.createElement('div');
  body.className = 'multix-translation-text';
  body.textContent = translated;
  body.style.padding = '8px 10px';
  body.style.whiteSpace = 'pre-wrap';
  body.style.wordBreak = 'break-word';
  body.style.unicodeBidi = 'plaintext';
  if (targetLang === 'ar') {
    panel.setAttribute('dir', 'rtl');
    body.style.direction = 'rtl';
    body.style.textAlign = 'right';
  } else {
    panel.setAttribute('dir', 'auto');
    body.style.textAlign = 'left';
  }

  header.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const expanded = header.getAttribute('aria-expanded') !== 'false';
    const next = !expanded;
    header.setAttribute('aria-expanded', String(next));
    body.style.display = next ? '' : 'none';
    chevron.style.transform = next ? '' : 'rotate(-90deg)';
  });

  panel.appendChild(header);
  panel.appendChild(body);
  return panel;
}

function appendTranslation(element, translated, targetLang, meta = {}) {
  removeTranslationFor(element);
  const platform = currentPlatform();

  if (platform === 'gmail') {
    const panel = createGmailPanel(translated, targetLang, meta);
    const parent = element.parentNode;
    if (parent) parent.insertBefore(panel, element.nextSibling);
    else element.appendChild(panel);

    element.__multixTranslationEl = panel;
    element.__multixTranslationText = translated;
    element.setAttribute('data-multix-translated', targetLang);
    element.setAttribute('data-mx-state', 'translated');
    element.setAttribute('data-mx-lang', targetLang);
    if (meta.hash) element.setAttribute('data-mx-hash', meta.hash);
    if (meta.original) element.setAttribute('data-mx-source-hash', hashText(meta.original));
    return;
  }

  const line = document.createElement('div');
  line.className = `${TRANSLATION_CLASS} ${TRANSLATION_CLASS}-${platform || 'generic'}`;
  line.setAttribute('data-multix-lang', targetLang);
  line.setAttribute('data-mx-platform', platform || 'generic');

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

  if (platform === 'discord') {
    line.style.marginTop = '2px';
    line.style.paddingTop = '2px';
    line.style.borderTop = 'none';
    line.style.color = 'var(--text-muted, rgba(128, 128, 128, 0.95))';
    line.style.lineHeight = '1.375rem';
    line.style.fontSize = '0.875rem';
  } else if (isFacebookPlatform(platform)) {
    line.style.marginTop = '2px';
    line.style.paddingTop = '2px';
    line.style.borderTop = 'none';
    line.style.color = 'rgba(128, 128, 128, 0.95)';
    line.style.fontSize = '0.9em';
  } else if (platform === 'tiktok') {
    // TikTok's dark DM theme uses low-contrast grey text and its text wrappers
    // can clip overflow. Force a readable, self-contained block that survives
    // the app's own flex/overflow rules.
    line.style.setProperty('display', 'block', 'important');
    line.style.setProperty('visibility', 'visible', 'important');
    line.style.setProperty('overflow', 'visible', 'important');
    line.style.setProperty('clear', 'both');
    line.style.setProperty('width', 'auto');
    line.style.setProperty('max-width', '100%');
    line.style.setProperty('box-sizing', 'border-box');
    line.style.setProperty('margin-top', '6px');
    line.style.setProperty('padding', '5px 9px');
    line.style.setProperty('border-radius', '8px');
    line.style.setProperty('background', 'rgba(0, 0, 0, 0.55)');
    line.style.setProperty('border-top', '1px solid rgba(255, 255, 255, 0.28)');
    line.style.setProperty('color', '#ffffff', 'important');
    line.style.setProperty('text-shadow', '0 1px 1px rgba(0, 0, 0, 0.65)');
    line.style.setProperty('font-size', '0.95em');
    line.style.setProperty('line-height', '1.5');
    line.style.setProperty('z-index', '1');
  }

  if (targetLang === 'ar') {
    line.setAttribute('dir', 'rtl');
    line.style.direction = 'rtl';
    line.style.textAlign = 'right';
  } else {
    line.setAttribute('dir', 'auto');
    line.style.textAlign = 'left';
  }

  // On TikTok, inserting inside the text wrapper can be clipped by its
  // overflow/fixed height. Anchor the line after the whole message row so it
  // renders as a normal block inside the scrolling message list.
  const anchor = platform === 'tiktok' ? (tiktokMessageRow(element) || element) : element;
  const parent = anchor.parentNode;
  if (parent) parent.insertBefore(line, anchor.nextSibling);
  else anchor.appendChild(line);

  element.__multixTranslationEl = line;
  element.__multixTranslationText = translated;
  element.setAttribute('data-multix-translated', targetLang);
  element.setAttribute('data-mx-state', 'translated');
  element.setAttribute('data-mx-lang', targetLang);
  if (meta.hash) element.setAttribute('data-mx-hash', meta.hash);
  if (meta.original) element.setAttribute('data-mx-source-hash', hashText(meta.original));
}

function markSettledWithoutBubble(element, targetLang, hash) {
  element.setAttribute('data-mx-state', 'translated');
  element.setAttribute('data-mx-hash', hash);
  element.setAttribute('data-mx-lang', targetLang);
  element.setAttribute('data-multix-translated', targetLang);
}

async function translateIncoming(element, targetLang) {
  if (!config.enabled || !config.autoTranslate) return;
  if (!element || element.isConnected === false) return;
  if (isTranslationNode(element)) return;
  if (element.closest && element.closest('[contenteditable="true"]')) return;

  const platform = currentPlatform();
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return;
  if (!isIncomingTarget(element, platform)) return;

  const original = extractCleanText(element, cfg);
  if (!original || original.length > maxTextLengthFor(platform)) return;
  if (isTimeOnly(original) || isUiNoiseText(original, platform)) return;
  if (/^https?:\/\/\S+$/i.test(original)) return;

  const hash = translationHash(original, targetLang);
  const state = element.getAttribute && element.getAttribute('data-mx-state');
  const storedHash = element.getAttribute && element.getAttribute('data-mx-hash');

  // Guard against duplicate work on re-renders / scroll events.
  if (state === 'pending') return;

  if (state === 'translated' && storedHash === hash) {
    const existing = element.__multixTranslationEl;
    if (existing && existing.isConnected) return;
    if (element.__multixTranslationText) {
      appendTranslation(element, element.__multixTranslationText, targetLang, { hash, original });
      return;
    }
    return;
  }

  if (state === 'translated' && storedHash !== hash) {
    removeTranslationFor(element);
    element.__multixTranslationText = null;
    element.removeAttribute('data-mx-state');
    element.removeAttribute('data-mx-hash');
  }

  const marked = element.getAttribute && element.getAttribute('data-multix-translated');
  if (marked && marked !== targetLang) removeTranslationFor(element);

  if (element.dataset && element.dataset.multixTranslating === '1') return;

  const detectedSource = detectLanguage(original);
  if (detectedSource === targetLang) {
    // Already in the requested language; nothing to translate.
    markSettledWithoutBubble(element, targetLang, hash);
    return;
  }

  const key = failureKey(targetLang, original);
  if (shouldSkipFailed(key)) return;

  element.dataset.multixTranslating = '1';
  element.setAttribute('data-mx-state', 'pending');
  element.setAttribute('data-mx-hash', hash);
  activeTranslations += 1;

  try {
    const context = collectContext(element);
    // auto -> incomingLang: let the provider detect the source language.
    const translated = await callTranslate(original, targetLang, 'auto', context);
    if (!config.enabled) return;
    if (normalizeLang(config.incomingLang, 'my') !== targetLang) return;
    if (!element.isConnected) return;

    const currentOriginal = extractCleanText(element, cfg);
    if (translationHash(currentOriginal, targetLang) !== hash) return;

    const finalTranslation = removeMessageTime(cleanText(translated));
    if (!finalTranslation || finalTranslation.toLowerCase() === original.toLowerCase()) {
      markFailed(key);
      element.setAttribute('data-mx-state', 'failed');
      return;
    }

    element.__multixTranslationText = finalTranslation;
    appendTranslation(element, finalTranslation, targetLang, { hash, original });
    failedAttempts.delete(key);
    log(`incoming translated ${original.length} chars auto->${targetLang} (${platform})`);
  } catch (err) {
    markFailed(key);
    if (element.getAttribute && element.getAttribute('data-mx-state') === 'pending') {
      element.setAttribute('data-mx-state', 'failed');
    }
    if (config.enabled) {
      logError('incoming translation failed', `auto->${targetLang}:`, err && err.message ? err.message : err);
    }
  } finally {
    activeTranslations = Math.max(0, activeTranslations - 1);
    if (element.dataset) delete element.dataset.multixTranslating;
    if (element.getAttribute && element.getAttribute('data-mx-state') === 'pending') {
      const currentOriginal = extractCleanText(element, cfg);
      if (translationHash(currentOriginal, targetLang) !== hash) element.removeAttribute('data-mx-state');
    }
    drainQueue();
  }
}

function ensureIntersectionObserver() {
  if (intersectionObserver || typeof IntersectionObserver === 'undefined') return;
  intersectionObserver = new IntersectionObserver((entries) => {
    if (!config.enabled) return;
    const visible = [];
    for (const entry of entries) {
      const element = entry.target;
      if (!element || element.isConnected === false) {
        if (element && intersectionObserver) {
          try { intersectionObserver.unobserve(element); } catch { /* ignore */ }
        }
        observedElements.delete(element);
        continue;
      }
      if (!entry.isIntersecting) continue;
      const rect = elementRect(element);
      visible.push({
        element,
        bottom: rect ? rect.bottom : 0,
        top: rect ? rect.top : 0,
      });
    }
    // Newest messages sit at the bottom of the conversation; translate those
    // first so the open chat is readable immediately.
    visible.sort((a, b) => (b.bottom - a.bottom) || (b.top - a.top));
    visible.forEach(({ element }) => enqueueTranslation(element));
  }, { root: null, rootMargin: `${VIEWPORT_MARGIN_PX}px 0px`, threshold: 0.01 });
}

function isElementInViewport(element) {
  try {
    const rect = element.getBoundingClientRect();
    const height = window.innerHeight || document.documentElement.clientHeight || 0;
    const width = window.innerWidth || document.documentElement.clientWidth || 0;
    return rect.bottom >= -VIEWPORT_MARGIN_PX
      && rect.top <= height + VIEWPORT_MARGIN_PX
      && rect.right >= -VIEWPORT_MARGIN_PX
      && rect.left <= width + VIEWPORT_MARGIN_PX;
  } catch {
    return true;
  }
}

function orderTargetsForTranslation(targets) {
  if (!targets.length) return targets;
  const visible = [];
  const rest = [];
  targets.forEach((element) => {
    if (isElementInViewport(element)) {
      const rect = elementRect(element);
      visible.push({
        element,
        bottom: rect ? rect.bottom : 0,
        top: rect ? rect.top : 0,
      });
    } else {
      rest.push(element);
    }
  });
  visible.sort((a, b) => (b.bottom - a.bottom) || (b.top - a.top));
  return [...visible.map((item) => item.element), ...rest];
}

function enqueueTranslation(element) {
  if (!config.enabled || !config.autoTranslate || !element || element.isConnected === false) return;
  if (isTranslationNode(element)) return;
  if (element.dataset && element.dataset.multixTranslating === '1') return;
  // Already in-flight for this exact text/target-lang hash.
  if (element.getAttribute && element.getAttribute('data-mx-state') === 'pending') return;
  if (queuedElements.has(element)) return;
  queuedElements.add(element);
  translationQueue.push(element);
  drainQueue();
}

function drainQueue() {
  if (!config.enabled || !config.autoTranslate) {
    translationQueue.length = 0;
    queuedElements.clear();
    return;
  }
  while (activeTranslations < MAX_CONCURRENT_TRANSLATIONS && translationQueue.length) {
    const element = translationQueue.shift();
    queuedElements.delete(element);
    if (!element || element.isConnected === false) continue;
    const targetLang = normalizeLang(config.incomingLang, 'my');
    void translateIncoming(element, targetLang);
  }
}

function observeIncomingTarget(element) {
  ensureIntersectionObserver();
  if (!intersectionObserver) {
    enqueueTranslation(element);
    return;
  }
  if (!observedElements.has(element)) {
    observedElements.add(element);
    try { intersectionObserver.observe(element); } catch { observedElements.delete(element); }
  }
  // Queue every rendered incoming bubble (viewport-first order is applied by
  // the caller); IntersectionObserver still catches scrolled-in/older history.
  enqueueTranslation(element);
}

function pruneObservedTargets() {
  if (!intersectionObserver) return;
  for (const element of observedElements) {
    if (!element.isConnected) {
      try { intersectionObserver.unobserve(element); } catch { /* ignore */ }
      observedElements.delete(element);
    }
  }
}

function tiktokChatRoots() {
  const roots = new Set();
  const containerSelectors = [
    '[data-e2e="chat-list"]',
    '[data-e2e="message-list"]',
    '[data-e2e="chat-message-list"]',
    '[data-e2e="message-container"]',
    '[class*="ChatList"]',
    '[class*="MessageList"]',
    '[class*="ChatContainer"]',
    '[class*="MessageContainer"]',
    '[class*="ChatScroll"]',
  ];
  for (const selector of containerSelectors) {
    try {
      document.querySelectorAll(selector).forEach((node) => {
        if (isVisibleElement(node)) roots.add(node);
      });
    } catch { /* ignore invalid selector */ }
  }

  // Fall back to the scrollable list that actually owns message nodes.
  const anchors = document.querySelectorAll(
    `${TIKTOK_ROW_SELECTOR}, [class*="DivTextContainer"], [class*="PText"]`
  );
  for (const anchor of Array.from(anchors).slice(0, 40)) {
    const root = scrollableMessageRoot(anchor);
    if (root) roots.add(root);
  }

  if (!roots.size) {
    const main = document.querySelector('[role="main"], main');
    if (main) roots.add(main);
  }
  return [...roots];
}

function collectTikTokChatTargets() {
  const found = [];
  const selector = [
    '[data-e2e="chat-item"]',
    '[data-e2e="message-item"]',
    '[data-e2e="chat-message"]',
    '[class*="DivChatItem"]',
    '[class*="DivMessageItem"]',
    '[class*="ChatItem"]',
    '[class*="MessageItem"]',
    'p',
    '[class*="PText"]',
    '[class*="DivTextContainer"]',
    '[class*="MessageContent"]',
    '[class*="MessageText"]',
    '[data-e2e="chat-item-text"]',
    '[data-e2e="message-text"]',
    '[data-e2e="chat-message-text"]',
  ].join(', ');
  for (const root of tiktokChatRoots()) {
    try {
      root.querySelectorAll(selector).forEach((node) => found.push(node));
    } catch { /* ignore invalid selector */ }
  }
  return found;
}

function collectIncomingTargets() {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return [];
  const platform = currentPlatform();
  const candidates = [];

  for (const selector of cfg.incoming) {
    try {
      document.querySelectorAll(selector).forEach((el) => candidates.push(el));
    } catch { /* ignore invalid selector */ }
  }

  // TikTok rotates obfuscated class names frequently; additionally scan the
  // live chat scroll container for paragraphs/text nodes.
  if (platform === 'tiktok') {
    collectTikTokChatTargets().forEach((el) => candidates.push(el));
  }

  const unique = [...new Set(candidates)];
  const targets = unique.filter(
    (el) => !unique.some((other) => other !== el && el.contains(other))
  );
  return targets.filter((el) => isEligibleIncomingElement(el, platform));
}

function scanIncoming() {
  if (!config.enabled) return;
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return;

  const platform = currentPlatform();
  ensureObserver();
  ensureChatObserver(findActiveChatRoot(platform));

  // Gmail compose controls are manual, so keep them present even when the
  // automatic incoming translation toggle is off.
  if (platform === 'gmail') ensureGmailComposeButtons();
  if (!config.autoTranslate) return;

  const targetLang = normalizeLang(config.incomingLang, 'my');
  let targets = collectIncomingTargets();

  // Only translate bubbles rendered inside the open conversation. Other chats
  // may stay mounted (hidden) after a switch on both Telegram and WhatsApp.
  if (isLiveTranslationPlatform(platform) && targets.length) {
    const chatRoot = findActiveChatRoot(platform);
    if (chatRoot) {
      const scoped = targets.filter((el) => chatRoot.contains(el));
      if (scoped.length) targets = scoped;
    }
  }

  const isTikTok = platform === 'tiktok';

  if (!targets.length) {
    if (isTikTok && Date.now() - lastTikTokEmptyLogAt > 15000) {
      lastTikTokEmptyLogAt = Date.now();
      tiktokDebug('active on /messages, but no message nodes detected yet');
    }
    if (document.visibilityState === 'visible' && Date.now() - lastEmptyLogAt > 15000) {
      lastEmptyLogAt = Date.now();
      log('scan: no incoming candidates yet for', platform);
    }
    return;
  }

  if (isTikTok && Date.now() - lastTikTokDetectLogAt > 5000) {
    lastTikTokDetectLogAt = Date.now();
    const sample = cleanText(targets[0].textContent || '').slice(0, 60);
    tiktokDebug(`detected ${targets.length} message node(s)`, sample ? `sample="${sample}"` : '');
  }

  if (Date.now() - lastCandidateLogAt > 10000) {
    lastCandidateLogAt = Date.now();
    log(`scan: ${targets.length} incoming candidate(s), target=${targetLang}`);
  }

  pruneObservedTargets();
  // Bottom-most (newest) visible messages are enqueued first.
  orderTargetsForTranslation(targets).forEach((el) => {
    if (!config.enabled) return;
    observeIncomingTarget(el);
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

function findVisibleGmailComposers() {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return [];
  const found = [];
  const seen = new Set();
  for (const selector of cfg.composer) {
    try {
      document.querySelectorAll(selector).forEach((el) => {
        if (seen.has(el) || !isVisibleElement(el)) return;
        seen.add(el);
        found.push(el);
      });
    } catch { /* ignore invalid selector */ }
  }
  return found;
}

function ensureGmailTranslateButton(composer) {
  if (!composer || !composer.parentNode) return;
  const existing = composer.__multixGmailTranslateBtn;
  if (existing && existing.isConnected) return;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'multix-gmail-translate-btn';
  button.textContent = 'Translate';
  button.setAttribute('data-multix-control', 'gmail-translate');
  button.title = 'Translate draft into outgoing language (Ctrl+Shift+T)';
  button.style.display = 'inline-flex';
  button.style.alignItems = 'center';
  button.style.margin = '0 0 6px';
  button.style.padding = '2px 9px';
  button.style.border = '1px solid rgba(128, 128, 128, 0.35)';
  button.style.borderRadius = '12px';
  button.style.background = 'rgba(128, 128, 128, 0.1)';
  button.style.color = 'inherit';
  button.style.font = 'inherit';
  button.style.fontSize = '11px';
  button.style.fontWeight = '600';
  button.style.cursor = 'pointer';
  button.style.userSelect = 'none';

  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    void translateGmailDraft(composer);
  });

  try {
    composer.parentNode.insertBefore(button, composer);
  } catch {
    return;
  }
  composer.__multixGmailTranslateBtn = button;
}

function ensureGmailComposeButtons() {
  if (currentPlatform() !== 'gmail' || !config.enabled) return;
  findVisibleGmailComposers().forEach(ensureGmailTranslateButton);
}

async function translateGmailDraft(composer) {
  if (!config.enabled || !composer) return;
  const original = getComposerText(composer);
  if (!original) return;

  const targetLang = normalizeLang(config.outgoingLang, 'en');
  const sourceLang = detectLanguage(original);
  if (sourceLang === targetLang) return;

  const button = composer.__multixGmailTranslateBtn;
  if (button) {
    button.disabled = true;
    button.textContent = 'Translating…';
  }

  try {
    const context = collectContext(composer);
    const translated = await callTranslate(original, targetLang, sourceLang, context);
    const finalTranslation = removeMessageTime(cleanText(translated));
    if (finalTranslation && finalTranslation.toLowerCase() !== original.toLowerCase()) {
      await setComposerText(composer, finalTranslation);
      log(`gmail draft translated ${original.length} chars ${sourceLang}->${targetLang}`);
    }
    if (button) button.textContent = 'Translated';
  } catch (err) {
    logError('gmail draft translation failed', `${sourceLang}->${targetLang}:`, err && err.message ? err.message : err);
    if (button) button.textContent = 'Translate';
  } finally {
    setTimeout(() => {
      if (button && button.isConnected) {
        button.disabled = false;
        button.textContent = 'Translate';
      }
    }, 1200);
  }
}

function findComposerNearElement(element) {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg || !element || !element.closest) return null;
  const scope = element.closest(
    'form, [role="dialog"], [role="main"], [role="complementary"], [class*="chatContent"], [class*="channelTextArea"]'
  );
  if (!scope) return null;
  for (const selector of cfg.composer) {
    try {
      const found = scope.querySelector(selector);
      if (found && isVisibleElement(found)) return found;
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

function selectAllContents(element) {
  try {
    const selection = window.getSelection();
    if (!selection) return false;
    const range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  } catch {
    return false;
  }
}

function placeCaretAtEnd(element) {
  try {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    range.selectNodeContents(element);
    range.collapse(false);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch { /* ignore */ }
}

function composerTextMatches(composer, text) {
  return cleanText(composer.innerText || composer.textContent || '') === cleanText(text);
}

function dispatchSyntheticPaste(composer, text) {
  try {
    let data = null;
    if (typeof DataTransfer === 'function') {
      data = new DataTransfer();
      data.setData('text/plain', text);
      try { data.setData('text/richtext', text); } catch { /* ignore */ }
    }
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      ...(data ? { clipboardData: data } : {}),
    });
    return composer.dispatchEvent(event) === false;
  } catch {
    return false;
  }
}

function dispatchBeforeInput(composer, text, inputType = 'insertText') {
  try {
    composer.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true,
      cancelable: true,
      inputType,
      data: text,
    }));
  } catch { /* ignore */ }
}

function dispatchInput(composer, text, inputType = 'insertText') {
  try {
    composer.dispatchEvent(new InputEvent('input', {
      bubbles: true,
      cancelable: true,
      inputType,
      data: text,
    }));
  } catch { /* ignore */ }
}

async function waitForComposerMatch(composer, text, timeoutMs) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    if (composerTextMatches(composer, text)) return true;
    await sleep(16);
  }
  return composerTextMatches(composer, text);
}

async function setRichTextComposerText(composer, text) {
  composer.focus();
  selectAllContents(composer);
  const pastePrevented = dispatchSyntheticPaste(composer, text);

  if (await waitForComposerMatch(composer, text, pastePrevented ? 120 : 60)) {
    dispatchInput(composer, text);
    return;
  }

  selectAllContents(composer);
  dispatchBeforeInput(composer, text, 'insertText');
  let inserted = false;
  try {
    inserted = document.execCommand('insertText', false, text);
  } catch {
    inserted = false;
  }
  dispatchInput(composer, text);

  if (inserted && await waitForComposerMatch(composer, text, 80)) return;
  if (composerTextMatches(composer, text)) return;

  try {
    composer.textContent = text;
  } catch { /* ignore */ }
  dispatchInput(composer, text);
  placeCaretAtEnd(composer);
}

async function setComposerText(composer, text) {
  if (!composer) return;
  const platform = currentPlatform();
  try {
    composer.focus();
    if (composer.matches && composer.matches('textarea')) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      if (descriptor && descriptor.set) descriptor.set.call(composer, text);
      else composer.value = text;
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    if (
      isFacebookPlatform(platform)
      || platform === 'discord'
      || platform === 'instagram'
      || platform === 'tiktok'
      || platform === 'gmail'
    ) {
      await setRichTextComposerText(composer, text);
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
  let button = usablePreferred || findSendButton(composer);
  if (button && (button.disabled || button.getAttribute('aria-disabled') === 'true')) button = null;

  if (button && typeof button.click === 'function') {
    isSyntheticSend = true;
    try { button.click(); } catch { isSyntheticSend = false; }
    isSyntheticSend = false;
    return;
  }
  if (!composer) return;
  isSyntheticSend = true;
  try {
    const options = {
      key: 'Enter',
      code: 'Enter',
      keyCode: 13,
      which: 13,
      bubbles: true,
      cancelable: true,
    };
    composer.dispatchEvent(new KeyboardEvent('keydown', options));
    composer.dispatchEvent(new KeyboardEvent('keypress', options));
    composer.dispatchEvent(new KeyboardEvent('keyup', options));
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
        await setComposerText(composer, finalTranslation);
        log(`outgoing translated ${original.length} chars ${sourceLang}->${targetLang}`);
        const richEditor = isFacebookPlatform(currentPlatform())
          || ['discord', 'instagram', 'tiktok', 'gmail'].includes(currentPlatform());
        await sleep(richEditor ? 180 : 120);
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

  // Gmail uses Enter for newlines (Ctrl+Enter / the Send button send mail),
  // so never intercept Enter there. Instead offer an explicit shortcut for
  // translating the active draft in place.
  if (currentPlatform() === 'gmail') {
    const isShortcut = (event.ctrlKey || event.metaKey) && event.shiftKey
      && String(event.key || '').toLowerCase() === 't';
    if (!isShortcut) return;
    const composer = getComposerFromNode(event.target)
      || getComposerFromNode(document.activeElement)
      || findVisibleComposer();
    if (!composer) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    void translateGmailDraft(composer);
    return;
  }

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
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    return;
  }

  const composer = findComposerNearElement(clickedButton)
    || getComposerFromNode(document.activeElement)
    || findVisibleComposer();
  if (!composer) return;

  const original = getComposerText(composer);
  if (!original) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
  void translateAndSend(composer, original, clickedButton);
}

function onRouteChange() {
  if (!config.enabled) return;
  ensureObserver();
  // Telegram (K/A) and WhatsApp are SPAs; URL/hash changes mean a conversation
  // was opened or switched. Re-detect + immediately scan existing messages.
  checkConversationChange();
  scheduleScan(0);
}

function onVisibilityChange() {
  if (!config.enabled || document.visibilityState !== 'visible') return;
  ensureObserver();
  scheduleScan(120);
}

function attachListeners() {
  if (listenersAttached) return;
  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('click', onClick, true);
  window.addEventListener('popstate', onRouteChange, true);
  window.addEventListener('hashchange', onRouteChange, true);
  document.addEventListener('visibilitychange', onVisibilityChange, true);
  listenersAttached = true;
}

function detachListeners() {
  if (!listenersAttached) return;
  window.removeEventListener('keydown', onKeyDown, true);
  window.removeEventListener('click', onClick, true);
  window.removeEventListener('popstate', onRouteChange, true);
  window.removeEventListener('hashchange', onRouteChange, true);
  document.removeEventListener('visibilitychange', onVisibilityChange, true);
  listenersAttached = false;
}

function clearInitialScans() {
  initialTimers.forEach((timer) => clearTimeout(timer));
  initialTimers = [];
}

function startScanInterval() {
  if (scanInterval) return;
  scanInterval = setInterval(() => {
    if (!config.enabled) return;
    checkUrlChange();
    // Catch chat switches apps perform without touching the URL/hash.
    checkConversationChange();
    scanIncoming();
  }, RESCAN_INTERVAL_MS);
}

function stopScanInterval() {
  if (!scanInterval) return;
  clearInterval(scanInterval);
  scanInterval = null;
}

function ensureObserver() {
  const root = document.documentElement;
  if (root && !observer) {
    observer = new MutationObserver(onMutations);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
  }
  ensureIntersectionObserver();
}

function start() {
  if (!config.enabled) return;
  if (!isLiveTranslationPlatform(currentPlatform())) return;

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
    ensureObserver();
    startScanInterval();
    scheduleScan(0);
    return;
  }

  started = true;
  ensureObserver();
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
  clearConversationTimers();
  if (observer) {
    observer.disconnect();
    observer = null;
  }
  if (intersectionObserver) {
    intersectionObserver.disconnect();
    intersectionObserver = null;
  }
  if (chatObserver) {
    chatObserver.disconnect();
    chatObserver = null;
  }
  chatObserverRoot = null;
  observedElements.clear();
  translationQueue.length = 0;
  queuedElements.clear();
  discordNameCache = { names: [], at: 0 };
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
  document.querySelectorAll('[data-multix-control="gmail-translate"]').forEach((el) => {
    try { el.remove(); } catch { /* ignore */ }
  });
  document.querySelectorAll('[data-mx-state], [data-multix-translated]').forEach((el) => {
    try {
      ['data-mx-state', 'data-mx-hash', 'data-mx-lang', 'data-mx-source-hash', 'data-mx-platform', 'data-multix-translated']
        .forEach((attr) => el.removeAttribute(attr));
      el.__multixTranslationEl = null;
      el.__multixTranslationText = null;
    } catch { /* ignore */ }
  });
  document.querySelectorAll('[data-multix-translating]').forEach((el) => {
    try { delete el.dataset.multixTranslating; } catch { /* ignore */ }
  });
  translationQueue.length = 0;
  queuedElements.clear();
  failedAttempts.clear();
}

function applyConfig(next = {}) {
  const previousIncoming = config.incomingLang;
  const previousPlatform = config.platform;
  const hostPlatform = currentPlatform();

  config = {
    enabled: next.enabled === true,
    autoTranslate: next.autoTranslate === undefined ? true : next.autoTranslate === true,
    outgoingLang: normalizeLang(next.outgoingLang, 'en'),
    incomingLang: normalizeLang(next.incomingLang, 'my'),
    platform: hostPlatform,
  };

  // Never activate translation on unsupported hosts, even if a stale config
  // arrives from an older renderer build.
  if (!isLiveTranslationPlatform(hostPlatform) || !config.enabled) {
    config.enabled = false;
    stop();
    clearTranslations();
    return;
  }

  log(`config updated: enabled=${config.enabled} auto=${config.autoTranslate} out=${config.outgoingLang} in=${config.incomingLang}`);

  const incomingChanged = previousIncoming !== config.incomingLang;
  const platformChanged = Boolean(previousPlatform) && previousPlatform !== config.platform;
  if (incomingChanged || platformChanged) {
    clearTranslations();
  }

  start();
  scheduleScan(0);
}

function announceReady() {
  try { ipcRenderer.sendToHost('translator:ready'); } catch { /* ignore */ }
}

const hostPlatformForBoot = currentPlatform();

if (isLiveTranslationPlatform(hostPlatformForBoot)) {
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

  announceReady();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', announceReady, { once: true });
  }
  try {
    window.addEventListener('load', announceReady, { once: true });
  } catch { /* ignore */ }
}
