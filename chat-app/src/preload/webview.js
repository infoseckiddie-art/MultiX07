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
  '.quoted-mention',
  '[data-testid="quoted-message"]',
  '[data-testid="quoted-message-preview"]',
  '[data-testid="msg-meta"]',
  '[data-testid="msg-time"]',
  '.message-time',
  'time',
];

// WhatsApp Web rotates/removes its semantic bubble classes and wraps the text
// in different copyable-text structures depending on the build. Resolve both
// the row and the text node from a resilient set instead of a single class.
const WHATSAPP_MESSAGE_ROW_SELECTORS = [
  '#main div.message-in',
  '#main div.message-out',
  '#main div[data-id^="true_"]',
  '#main div[data-id^="false_"]',
  '#main div[role="row"]',
];
const WHATSAPP_MESSAGE_ROW_SELECTOR = WHATSAPP_MESSAGE_ROW_SELECTORS.join(', ');
// Row-level (no #main prefix) variant used by closest()/context helpers.
const WHATSAPP_MESSAGE_ROW_CLOSEST_SELECTOR = [
  'div.message-in',
  'div.message-out',
  'div[data-id^="true_"]',
  'div[data-id^="false_"]',
  'div[role="row"]',
].join(', ');
const WHATSAPP_TEXT_SELECTORS = [
  'span.selectable-text',
  'div.copyable-text span[dir="ltr"]',
  'div.copyable-text span[dir="auto"]',
  '.copyable-text span[dir="ltr"]',
  '.copyable-text span[dir="auto"]',
];
const WHATSAPP_TEXT_SELECTOR = WHATSAPP_TEXT_SELECTORS.join(', ');
const WHATSAPP_QUOTE_SELECTOR = [
  'blockquote',
  '.quoted-mention',
  '[data-testid="quoted-message"]',
  '[data-testid="quoted-message-preview"]',
  '[data-testid="quoted-message-preview-container"]',
].join(', ');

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
      '.bubble .message',
      '.bubble .translatable-message',
      '.Message .text-content',
    ],
    // Telegram Web K + Web A active composer. Ordered most-specific first;
    // a generic active contenteditable fallback is applied in
    // getComposerFromNode/findVisibleComposer.
    composer: [
      '.input-message-input[contenteditable="true"]',
      '.input-message-input:not(.input-message-input-fake)[contenteditable="true"]',
      '.input-message-input[contenteditable="plaintext-only"]',
      '#editable-message-text[contenteditable="true"]',
      '#editable-message-text',
      'div[contenteditable="true"][data-peer-id]',
      '.input-message-input-container [contenteditable="true"]',
      '.chat-input [contenteditable="true"]',
      '.input-message-container [contenteditable="true"]',
    ],
    sendButton: [
      'button.btn-send',
      '.btn-send',
      'button[aria-label="Send message"]',
      'button[aria-label="Send"]',
      '[data-testid="send"]',
    ],
    exclude: TELEGRAM_EXCLUDE,
  },
  whatsapp: {
    incoming: [
      ...WHATSAPP_MESSAGE_ROW_SELECTORS,
      ...WHATSAPP_TEXT_SELECTORS,
    ],
    // WhatsApp Web Lexical composer. `data-tab="10"` is WhatsApp's stable
    // hook for the active message input.
    composer: [
      'footer div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][data-tab="10"]',
      'div[contenteditable="true"][role="textbox"]',
      'footer [contenteditable="true"]',
      '#main footer [contenteditable="true"]',
    ],
    sendButton: [
      'button[data-testid="send"]',
      'button[aria-label="Send"]',
      'span[data-icon="send"]',
      '[data-icon="send"]',
      'button[aria-label="Send message"]',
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
  whatsapp: [
    'div.message-in',
    'div.message-out',
    'div[data-id^="true_"]',
    'div[data-id^="false_"]',
    'div[role="row"]',
  ],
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
let whatsappMainObserver = null;
let whatsappMainElement = null;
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

function currentWhatsAppMain() {
  try { return document.querySelector('#main'); } catch { return null; }
}

// WhatsApp Web tears down and re-creates #main on every chat switch. Watch the
// app shell (#app/body) so the new conversation is scanned immediately instead
// of waiting for the next interval tick.
function onWhatsAppShellMutations() {
  if (!config.enabled || currentPlatform() !== 'whatsapp') return;
  const main = currentWhatsAppMain();
  if (main === whatsappMainElement) return;
  whatsappMainElement = main;
  ensureChatObserver(main);
  if (!main) return;
  log('whatsapp #main mounted/replaced; rescanning visible messages');
  checkConversationChange();
  scheduleScan(0);
  scheduleConversationScan();
}

function ensureWhatsAppMainObserver() {
  if (whatsappMainObserver) return;
  if (currentPlatform() !== 'whatsapp') return;
  if (!config.enabled) return;
  const root = document.body || document.querySelector('#app') || document.documentElement;
  if (!root) return;
  try {
    whatsappMainObserver = new MutationObserver(onWhatsAppShellMutations);
    whatsappMainObserver.observe(root, { childList: true, subtree: true });
    whatsappMainElement = currentWhatsAppMain();
  } catch {
    whatsappMainObserver = null;
    whatsappMainElement = null;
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
    textEl = whatsappTextElementFrom(node) || node;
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
    if (node.closest && node.closest('.message-out, div[data-id^="true_"]')) return 'me';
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

function isOutgoingMessageElement(element, platform) {
  if (!element || !element.closest) return false;
  try {
    if (platform === 'telegram') {
      return Boolean(element.closest('.bubble.is-out, .bubble.own, .Message.own, .Message.is-out'));
    }
    if (platform === 'whatsapp') {
      return Boolean(element.closest('.message-out, div[data-id^="true_"]'));
    }
  } catch { /* ignore */ }
  return false;
}

function contextAnchorFor(element, platform) {
  if (!element || !element.closest) return null;
  let selector = '.bubble, .Message';
  if (platform === 'whatsapp') selector = WHATSAPP_MESSAGE_ROW_CLOSEST_SELECTOR;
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

function parseRgbColor(value) {
  const match = String(value || '').match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/i);
  if (!match) return null;
  return {
    r: Number(match[1]),
    g: Number(match[2]),
    b: Number(match[3]),
    a: match[4] === undefined ? 1 : Number(match[4]),
  };
}

// WhatsApp Web uses both a `.dark` class and dark CSS variables depending on
// the build. Check the class first, then fall back to the opaque shell
// background. Transparent ancestors are ignored so a light theme is not
// misclassified as dark.
function whatsappDarkTheme() {
  try {
    const root = document.documentElement;
    const body = document.body;
    if ((root && root.classList.contains('dark')) || (body && body.classList.contains('dark'))) {
      return true;
    }
    const backgroundOf = (el) => {
      if (!el) return null;
      const rgb = parseRgbColor(getComputedStyle(el).backgroundColor);
      return rgb && rgb.a >= 0.1 ? rgb : null;
    };
    const rgb = backgroundOf(document.querySelector('#app'))
      || backgroundOf(body)
      || backgroundOf(root);
    if (rgb) {
      const luminance = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
      return luminance < 0.5;
    }
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  } catch { /* ignore */ }
  return false;
}

// Insert the translation below the message text block inside the bubble, not
// between the nested selectable-text spans.
function whatsappTranslationAnchor(element) {
  if (!element || !element.closest) return element;
  try {
    const copyable = element.closest('.copyable-text');
    if (copyable && copyable !== element) return copyable;
  } catch { /* ignore */ }
  return element;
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
  } else if (platform === 'whatsapp') {
    // WhatsApp light/dark bubbles have different backgrounds; use an explicit
    // readable secondary colour and a soft divider that survives both themes.
    const dark = whatsappDarkTheme();
    line.style.setProperty('display', 'block', 'important');
    line.style.setProperty('clear', 'both', 'important');
    line.style.setProperty('width', 'auto');
    line.style.setProperty('max-width', '100%');
    line.style.setProperty('box-sizing', 'border-box');
    line.style.setProperty('margin-top', '4px');
    line.style.setProperty('padding', '4px 4px 0');
    line.style.setProperty('border-top', `1px solid ${dark ? 'rgba(233, 237, 239, 0.22)' : 'rgba(17, 27, 33, 0.14)'}`);
    line.style.setProperty('color', dark ? '#e9edef' : '#54656f', 'important');
    line.style.setProperty('font-size', '0.92em');
    line.style.setProperty('line-height', '1.45');
    line.style.setProperty('text-shadow', 'none');
    line.style.setProperty('white-space', 'pre-wrap');
    line.style.setProperty('word-break', 'break-word');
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

  if (isOutgoingMessageElement(element, platform)) {
    line.classList.add(`${TRANSLATION_CLASS}-outgoing`);
    line.setAttribute('data-mx-direction', 'out');
    line.style.setProperty('display', 'block', 'important');
    line.style.setProperty('clear', 'both', 'important');
    line.style.setProperty('width', 'auto');
    line.style.setProperty('max-width', '100%');
    line.style.setProperty('box-sizing', 'border-box');
    line.style.setProperty('position', 'relative');
    line.style.setProperty('z-index', '1');
    line.style.setProperty('color', 'inherit', 'important');
    line.style.setProperty('border-top-color', 'currentColor', 'important');
    line.style.setProperty('padding-bottom', '1.05em', 'important');
    line.style.setProperty('text-shadow', 'none');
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
  const anchor = platform === 'tiktok'
    ? (tiktokMessageRow(element) || element)
    : (platform === 'whatsapp' ? whatsappTranslationAnchor(element) : element);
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
    if (!finalTranslation) {
      markFailed(key);
      element.setAttribute('data-mx-state', 'failed');
      return;
    }
    if (finalTranslation.toLowerCase().trim() === original.toLowerCase().trim()) {
      markSettledWithoutBubble(element, targetLang, hash);
      failedAttempts.delete(key);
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

function isWhatsAppQuotedNode(node) {
  if (!node || !node.closest) return false;
  try {
    return Boolean(node.closest(WHATSAPP_QUOTE_SELECTOR));
  } catch {
    return false;
  }
}

// Canonical text element: prefer the selectable-text block, then the dir span,
// then the copyable-text wrapper. Keeping this stable prevents the same message
// from being queued once per nested selector.
function canonicalWhatsAppTextElement(node) {
  if (!node || !node.closest) return node;
  try {
    const selectable = node.closest('span.selectable-text');
    if (selectable) return selectable;
  } catch { /* ignore */ }
  return node;
}

function whatsappTextElementFrom(row) {
  if (!row || !row.querySelectorAll) return null;

  const isUsable = (node) => {
    if (!node || node.closest('.' + TRANSLATION_CLASS)) return false;
    if (node.closest('[contenteditable="true"]')) return false;
    if (isWhatsAppQuotedNode(node)) return false;
    return true;
  };

  const selectors = [
    'span.selectable-text',
    '.copyable-text span[dir="ltr"]',
    '.copyable-text span[dir="auto"]',
    '.copyable-text',
  ];

  for (const selector of selectors) {
    let nodes;
    try { nodes = row.querySelectorAll(selector); } catch { continue; }
    for (const node of nodes) {
      if (!isUsable(node)) continue;
      const text = cleanText(node.textContent || '');
      if (!text || isTimeOnly(text)) continue;
      return node;
    }
  }

  // The row itself can be the text container (e.g. span.selectable-text).
  for (const selector of selectors) {
    try {
      if (!row.matches || !row.matches(selector) || !isUsable(row)) continue;
      const text = cleanText(row.textContent || '');
      if (text && !isTimeOnly(text)) return row;
    } catch { /* ignore */ }
  }

  return null;
}

// Collect both incoming (false_/.message-in) and outgoing (true_/.message-out)
// WhatsApp messages. Returns text elements rather than rows so timestamps,
// metadata and quoted previews never leak into the translation.
function collectWhatsAppTargets() {
  const rows = new Set();
  try {
    document.querySelectorAll(WHATSAPP_MESSAGE_ROW_SELECTOR).forEach((el) => rows.add(el));
  } catch { /* ignore invalid selector */ }

  const targets = new Set();
  for (const row of rows) {
    const textEl = whatsappTextElementFrom(row);
    if (textEl) targets.add(canonicalWhatsAppTextElement(textEl));
  }

  // Defensive pass: text nodes whose row no longer exposes one of the stable
  // row hooks above. Only accept nodes under #main and inside message context.
  let nodes = [];
  try { nodes = document.querySelectorAll(WHATSAPP_TEXT_SELECTOR); } catch { /* ignore */ }
  for (const node of nodes) {
    try {
      if (!node.closest('#main')) continue;
      if (isWhatsAppQuotedNode(node)) continue;
      if (node.closest('.' + TRANSLATION_CLASS)) continue;
      if (node.closest('[contenteditable="true"]')) continue;
      if (!node.closest(WHATSAPP_MESSAGE_ROW_CLOSEST_SELECTOR + ', .copyable-text')) continue;
      if (node.closest(WHATSAPP_MESSAGE_ROW_CLOSEST_SELECTOR)) continue; // already handled above
      const text = cleanText(node.textContent || '');
      if (!text || isTimeOnly(text)) continue;
      targets.add(canonicalWhatsAppTextElement(node));
    } catch { /* ignore */ }
  }

  return [...targets];
}

function collectIncomingTargets() {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return [];
  const platform = currentPlatform();

  // WhatsApp needs row + text resolution so both directions are found even when
  // semantic bubble classes disappear after an SPA re-render.
  if (platform === 'whatsapp') {
    return collectWhatsAppTargets().filter((el) => isEligibleIncomingElement(el, platform));
  }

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
    log(`scan: ${targets.length} candidate(s) for ${platform} (target=${targetLang})`);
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

// Is this element inside a rendered message bubble (not a composer)? Used to
// avoid treating read-only/message contenteditables as the outgoing editor.
function isInsideMessageBubble(element) {
  if (!element || !element.closest) return false;
  try {
    return Boolean(element.closest(
      '.bubble, .Message, .message-in, .message-out, [role="article"], [data-mx-state], .multix-translation'
    ));
  } catch {
    return false;
  }
}

function isEditableComposer(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  const ce = (el.getAttribute && el.getAttribute('contenteditable')) || '';
  if (ce === 'true' || ce === 'plaintext-only' || ce === '') {
    // `contenteditable=""` means true per spec.
    return ce !== 'false';
  }
  return false;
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
  // Fallback: nearest active-composer contenteditable that is not inside a
  // message bubble. Keeps outgoing translation working on Telegram K/A and
  // WhatsApp even when class names rotate in SPA re-renders.
  try {
    let candidate = element.closest('[contenteditable="true"], [contenteditable="plaintext-only"]');
    while (candidate) {
      if (!isInsideMessageBubble(candidate) && !isTranslationNode(candidate)) return candidate;
      candidate = candidate.parentElement
        ? candidate.parentElement.closest('[contenteditable="true"], [contenteditable="plaintext-only"]')
        : null;
    }
  } catch { /* ignore */ }
  return null;
}

function findVisibleComposer() {
  const cfg = selectorsForCurrentPlatform();
  if (!cfg) return null;
  for (const selector of cfg.composer) {
    try {
      const elements = document.querySelectorAll(selector);
      for (const el of elements) {
        if (isVisibleElement(el) && !isInsideMessageBubble(el)) return el;
      }
    } catch { /* ignore */ }
  }
  // Fallback active composer contenteditable.
  try {
    const editables = document.querySelectorAll('[contenteditable="true"], [contenteditable="plaintext-only"]');
    for (const el of editables) {
      if (!isVisibleElement(el)) continue;
      if (isInsideMessageBubble(el) || isTranslationNode(el)) continue;
      if (isEditableComposer(el)) return el;
    }
  } catch { /* ignore */ }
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
    'form, footer, [role="dialog"], [role="main"], [role="complementary"], '
    + '[class*="chatContent"], [class*="channelTextArea"], [class*="input-message"], '
    + '.chat-input, .chat-input-container, .input-message-container, #main, #column-center, .chat'
  );
  const scopes = [];
  if (scope) scopes.push(scope);
  scopes.push(document);
  for (const scopeNode of scopes) {
    for (const selector of cfg.composer) {
      try {
        const found = scopeNode.querySelector(selector);
        if (found && isVisibleElement(found) && !isInsideMessageBubble(found)) return found;
      } catch { /* ignore */ }
    }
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

function clearComposerContent(composer) {
  try {
    // Prefer removing current contents through the editor's own editing
    // pipeline so app-internal state follows, then clear the DOM as a fallback.
    selectAllContents(composer);
    let cleared = false;
    try { cleared = document.execCommand('delete', false, null); } catch { cleared = false; }
    if (!cleared && cleanText(composer.innerText || composer.textContent || '')) {
      composer.innerHTML = '';
    }
  } catch { /* ignore */ }
}

// Replace the full contents of a rich (contenteditable) composer with `text`,
// keeping the app's own editor state (Telegram K/A, WhatsApp Lexical, …) in
// sync. Strategies are tried in order and verified against the live DOM:
//   1. select-all + synthetic ClipboardEvent('paste')   (Lexical/Telegram read paste)
//   2. select-all + synthetic beforeinput + input       (Lexical insert path)
//   3. select-all + document.execCommand('insertText')  (native editing pipeline)
//   4. last resort: clear + DOM insert + synthetic beforeinput/input
// Never relies on innerHTML for inserting text.
async function setRichTextComposerText(composer, text) {
  if (!composer) return false;
  const value = String(text == null ? '' : text);
  try { composer.focus(); } catch { /* ignore */ }

  // --- Strategy 1: synthetic paste ---------------------------------------
  selectAllContents(composer);
  const pastePrevented = dispatchSyntheticPaste(composer, value);
  if (await waitForComposerMatch(composer, value, pastePrevented ? 180 : 100)) {
    dispatchInput(composer, value, 'insertReplacementText');
    placeCaretAtEnd(composer);
    return true;
  }

  // --- Strategy 2: synthetic beforeinput + input --------------------------
  selectAllContents(composer);
  dispatchBeforeInput(composer, value, 'insertText');
  if (await waitForComposerMatch(composer, value, 120)) {
    dispatchInput(composer, value, 'insertText');
    placeCaretAtEnd(composer);
    return true;
  }

  // --- Strategy 3: execCommand insertText ---------------------------------
  selectAllContents(composer);
  let inserted = false;
  try { inserted = document.execCommand('insertText', false, value); } catch { inserted = false; }
  if (await waitForComposerMatch(composer, value, inserted ? 150 : 120)) {
    dispatchInput(composer, value, 'insertText');
    placeCaretAtEnd(composer);
    return true;
  }

  // --- Strategy 4: clear + DOM insert + synthetic events (last resort) ----
  try {
    clearComposerContent(composer);
    if (value) {
      const textNode = document.createTextNode(value);
      composer.appendChild(textNode);
    }
  } catch { /* ignore */ }
  selectAllContents(composer);
  // Re-apply through editing pipeline if the raw DOM insert did not stick.
  if (!composerTextMatches(composer, value)) {
    try { document.execCommand('insertText', false, value); } catch { /* ignore */ }
  }
  dispatchBeforeInput(composer, value, 'insertText');
  dispatchInput(composer, value, 'insertText');
  placeCaretAtEnd(composer);
  return composerTextMatches(composer, value);
}

async function setComposerText(composer, text) {
  if (!composer) return false;
  try {
    try { composer.focus(); } catch { /* ignore */ }
    if (composer.matches && composer.matches('textarea')) {
      const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
      if (descriptor && descriptor.set) descriptor.set.call(composer, text);
      else composer.value = text;
      composer.dispatchEvent(new Event('input', { bubbles: true }));
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, cancelable: true, inputType: 'insertText', data: text }));
      return true;
    }
    // Every contenteditable platform (Telegram K/A, WhatsApp Lexical,
    // Facebook, Discord, Instagram, TikTok, Gmail) uses the robust pipeline.
    return await setRichTextComposerText(composer, text);
  } catch (err) {
    logError('setComposerText error', err && err.message);
    return false;
  }
}

// Outgoing auto-translation runs whenever the translator is enabled, the
// outgoing auto-translate toggle is on, and an outgoing target language is
// set. It is never skipped in that case (source language is auto-detected).
function outgoingTranslationEnabled() {
  if (!config.enabled) return false;
  if (config.autoTranslate === false) return false;
  return Boolean(normalizeLang(config.outgoingLang, ''));
}

// Trigger the real send exactly once. `isSyntheticSend` re-entry flag swallows
// our own re-dispatched events so this can never loop. Prefers clicking the
// app's real Send button; otherwise dispatches a single synthetic Enter.
function sendNow(composer, preferredButton) {
  if (isSyntheticSend) return;
  hidePreview();
  const usablePreferred = preferredButton && preferredButton.isConnected !== false ? preferredButton : null;
  let button = usablePreferred || findSendButton(composer);
  if (button && (button.disabled || button.getAttribute('aria-disabled') === 'true')) button = null;

  isSyntheticSend = true;
  try {
    if (button && typeof button.click === 'function') {
      button.click();
      return;
    }
    if (!composer) return;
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
  if (!composer) return;
  if (isSendingTranslated) return; // re-entry guard: never loop on our own send
  const targetLang = normalizeLang(config.outgoingLang, 'en');
  const originalText = original && original.length ? original : getComposerText(composer);
  if (!originalText) return;

  isSendingTranslated = true;
  let textToSend = originalText;
  const platform = currentPlatform();
  try {
    log(`outgoing: ${originalText.length} chars auto->${targetLang} (${platform})`);

    if (outgoingTranslationEnabled()) {
      let translated = false;
      try {
        const context = collectContext(null);
        // auto -> outgoingLang: let the provider detect the typed language.
        const result = await callTranslate(originalText, targetLang, 'auto', context);
        const finalTranslation = cleanText(result);
        if (finalTranslation) {
          textToSend = finalTranslation;
          translated = true;
          log(`outgoing translated ${originalText.length} chars auto->${targetLang} (${platform})`);
        } else {
          log(`outgoing translation returned no change auto->${targetLang} (${platform})`);
        }
      } catch (err) {
        // Never block sending on a translation failure; send what was typed.
        logError('outgoing translation failed', `auto->${targetLang}:`, err && err.message ? err.message : err);
        textToSend = originalText;
        translated = false;
      }

      // Replace the editor content cleanly so the app's internal editor state
      // matches what we will send. Only rewrite when we actually have a
      // translation; on failure/no-change we send what was typed untouched.
      if (translated && cleanText(textToSend)) {
        await setComposerText(composer, textToSend);
        // Let the app's own editor state settle before triggering send.
        await sleep(platform === 'whatsapp' ? 200 : 140);
      }
    }

    sendNow(composer, preferredButton); // exactly once
  } catch (err) {
    logError('outgoing translation failed', `auto->${targetLang}:`, err && err.message ? err.message : err);
    try { sendNow(composer, preferredButton); } catch { /* ignore */ }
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

  // Re-entry guard: swallow events we re-dispatched for the actual send.
  if (isSyntheticSend) return;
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
  // Re-entry guard: swallow events we re-dispatched for the actual send.
  if (isSyntheticSend) return;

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
  // was opened or switched. Listeners are document/window-level (not per-node)
  // so they survive re-renders, but re-assert + re-attach defensively and
  // re-resolve the active composer lazily at event time. Never breaks outgoing.
  reattachListeners();
  checkConversationChange();
  scheduleScan(0);
}

function onVisibilityChange() {
  if (!config.enabled || document.visibilityState !== 'visible') return;
  ensureObserver();
  scheduleScan(120);
}

// ---- Live outgoing translation preview (optional UX) ----------------------
// While typing in the composer, debounced ~400ms, show a lightweight,
// non-intrusive floating bar above the input displaying the live translation
// into `outgoingLang`. Purely informational; never blocks sending and never
// mutates the composer. Built with createElement/textContent only.
const PREVIEW_ID = 'multix-outgoing-preview';
const PREVIEW_DEBOUNCE_MS = 400;
let previewEl = null;
let previewTimer = null;
let previewSeq = 0;

function hidePreview() {
  if (previewTimer) { clearTimeout(previewTimer); previewTimer = null; }
  previewSeq += 1;
  if (previewEl) {
    try { previewEl.remove(); } catch { /* ignore */ }
    previewEl = null;
  }
}

function positionPreview(composer) {
  if (!previewEl || !composer) return;
  let rect = null;
  try { rect = composer.getBoundingClientRect(); } catch { rect = null; }
  if (!rect) return;
  const margin = 8;
  const width = Math.max(180, Math.min(rect.width, (window.innerWidth || 360) - 16));
  previewEl.style.left = `${Math.max(8, rect.left)}px`;
  previewEl.style.width = `${width}px`;
  // Float just above the composer.
  const height = previewEl.offsetHeight || 0;
  previewEl.style.top = `${Math.max(8, rect.top - height - margin)}px`;
}

function showPreview(composer, translated, targetLang) {
  if (!document.body) return;
  if (!previewEl) {
    previewEl = document.createElement('div');
    previewEl.id = PREVIEW_ID;
    previewEl.className = 'multix-outgoing-preview';
    previewEl.setAttribute('aria-hidden', 'true');
    previewEl.style.position = 'fixed';
    previewEl.style.zIndex = '2147483000';
    previewEl.style.pointerEvents = 'none';
    previewEl.style.boxSizing = 'border-box';
    previewEl.style.padding = '6px 10px';
    previewEl.style.borderRadius = '10px';
    previewEl.style.background = 'rgba(20, 20, 24, 0.92)';
    previewEl.style.color = '#fff';
    previewEl.style.fontSize = '12px';
    previewEl.style.lineHeight = '1.45';
    previewEl.style.boxShadow = '0 4px 18px rgba(0,0,0,0.28)';
    previewEl.style.border = '1px solid rgba(255,255,255,0.12)';
    previewEl.style.whiteSpace = 'pre-wrap';
    previewEl.style.wordBreak = 'break-word';
    previewEl.style.maxHeight = '120px';
    previewEl.style.overflow = 'hidden';

    const label = document.createElement('div');
    label.setAttribute('data-role', 'label');
    label.style.fontSize = '10px';
    label.style.fontWeight = '600';
    label.style.opacity = '0.7';
    label.style.marginBottom = '3px';
    label.style.letterSpacing = '0.02em';

    const bodyEl = document.createElement('div');
    bodyEl.setAttribute('data-role', 'text');

    previewEl.appendChild(label);
    previewEl.appendChild(bodyEl);
    document.body.appendChild(previewEl);
  }

  const langLabel = `-> ${String(targetLang || '').toUpperCase()}`;
  const labelNode = previewEl.querySelector('[data-role="label"]');
  const textNode = previewEl.querySelector('[data-role="text"]');
  if (labelNode) labelNode.textContent = `MultiX ${langLabel}`;
  if (textNode) textNode.textContent = translated;
  positionPreview(composer);
}

function schedulePreview(composer) {
  if (previewTimer) clearTimeout(previewTimer);
  previewTimer = setTimeout(() => { void updatePreview(composer); }, PREVIEW_DEBOUNCE_MS);
}

async function updatePreview(composer) {
  if (!composer || composer.isConnected === false) { hidePreview(); return; }
  if (!outgoingTranslationEnabled()) { hidePreview(); return; }
  if (isSendingTranslated || isSyntheticSend) { hidePreview(); return; } // not while we're sending
  const text = getComposerText(composer);
  if (!text) { hidePreview(); return; }

  const seq = ++previewSeq;
  const targetLang = normalizeLang(config.outgoingLang, 'en');
  try {
    // Skip preview when the typed text already matches the target language.
    const translated = await callTranslate(text, targetLang, 'auto', []);
    if (seq !== previewSeq) return; // a newer keystroke superseded this one
    const cleaned = cleanText(translated);
    if (!cleaned) { hidePreview(); return; }
    showPreview(composer, cleaned, targetLang);
  } catch {
    hidePreview();
  }
}

function onPreviewInput(event) {
  if (!outgoingTranslationEnabled()) { hidePreview(); return; }
  if (isSendingTranslated || isSyntheticSend) return; // don't react to our own edits
  let element = event.target;
  if (element && element.nodeType === 3) element = element.parentElement;
  const composer = getComposerFromNode(element);
  if (!composer) { hidePreview(); return; }
  const text = getComposerText(composer);
  if (!text) { hidePreview(); return; }
  schedulePreview(composer);
}

function attachListeners() {
  if (listenersAttached) return;
  // Document-level event DELEGATION in the CAPTURE phase. We never bind to
  // individual composer/send nodes, so SPA chat switches, re-renders and
  // replaced editors on Telegram/WhatsApp can't break outgoing translation.
  document.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('input', onPreviewInput, true);
  window.addEventListener('popstate', onRouteChange, true);
  window.addEventListener('hashchange', onRouteChange, true);
  document.addEventListener('visibilitychange', onVisibilityChange, true);
  listenersAttached = true;
}

function detachListeners() {
  if (!listenersAttached) return;
  document.removeEventListener('keydown', onKeyDown, true);
  document.removeEventListener('click', onClick, true);
  document.removeEventListener('input', onPreviewInput, true);
  window.removeEventListener('popstate', onRouteChange, true);
  window.removeEventListener('hashchange', onRouteChange, true);
  document.removeEventListener('visibilitychange', onVisibilityChange, true);
  listenersAttached = false;
  hidePreview();
}

function reattachListeners() {
  detachListeners();
  attachListeners();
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
  ensureWhatsAppMainObserver();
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
  hidePreview();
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
  if (whatsappMainObserver) {
    whatsappMainObserver.disconnect();
    whatsappMainObserver = null;
  }
  whatsappMainElement = null;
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

  // `autoTranslate` controls outgoing auto-translation too; only an explicit
  // `false` disables it. `outgoingLang` (a.k.a. `outgoingLanguage`) must be a
  // non-empty target; `autoTranslate`/`outgoingAutoTranslate` are both honoured.
  const autoTranslateRaw = next.autoTranslate !== undefined
    ? next.autoTranslate
    : (next.outgoingAutoTranslate !== undefined ? next.outgoingAutoTranslate : true);
  config = {
    enabled: next.enabled === true,
    autoTranslate: autoTranslateRaw === undefined ? true : autoTranslateRaw === true,
    outgoingLang: normalizeLang(next.outgoingLang !== undefined ? next.outgoingLang : next.outgoingLanguage, 'en'),
    incomingLang: normalizeLang(next.incomingLang !== undefined ? next.incomingLang : next.incomingLanguage, 'my'),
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
