/* =============================================================
   renderer/config/translatorSelectors.js
   DOM selectors for Telegram Web K (/k/), Telegram Web A (/a/)
   and WhatsApp Web.

   NOTE: the live translator engine now runs inside
   src/preload/webview.js. This module is kept in sync for any
   renderer-side consumers that need the selector sets.
============================================================= */

export const TRANSLATOR_SELECTORS = {
  telegram: {
    message: [
      '.bubble:not(.is-out) .message',
      '.bubble:not(.is-out) .translatable-message',
      '.Message:not(.own) .text-content',
    ],
    text: [
      '.bubble:not(.is-out) .message',
      '.bubble:not(.is-out) .translatable-message',
      '.Message:not(.own) .text-content',
    ],
    composer: [
      '.input-message-input:not(.input-message-input-fake)[contenteditable="true"]',
      '#editable-message-text[contenteditable="true"]',
    ],
    exclude: [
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
    ],
    sendButton: ['button.btn-send', '.btn-send'],
  },
  whatsapp: {
    message: [
      '#main div.message-in',
      '#main div.message-out',
      '#main div[data-id^="true_"]',
      '#main div[data-id^="false_"]',
      '#main div[role="row"]',
      'span.selectable-text',
      'div.copyable-text span[dir="ltr"]',
      'div.copyable-text span[dir="auto"]',
      '.copyable-text span[dir="ltr"]',
      '.copyable-text span[dir="auto"]',
    ],
    text: [
      'span.selectable-text',
      'div.copyable-text span[dir="ltr"]',
      'div.copyable-text span[dir="auto"]',
      '.copyable-text span[dir="ltr"]',
      '.copyable-text span[dir="auto"]',
    ],
    composer: [
      'footer div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][data-tab="10"]',
      'div[contenteditable="true"][role="textbox"]',
      'footer [contenteditable="true"]',
      '#main footer [contenteditable="true"]',
    ],
    exclude: [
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
    ],
    sendButton: [
      'button[data-testid="send"]',
      'button[aria-label="Send"]',
      'span[data-icon="send"]',
      '[data-icon="send"]',
      'button[aria-label="Send message"]',
    ],
  },
  facebook: {
    message: [
      'div[role="main"] div[role="row"] div[dir="auto"]',
      'div[role="main"] div[role="gridcell"] div[dir="auto"]',
      'div[role="dialog"] div[role="row"] div[dir="auto"]',
      'div[role="dialog"] div[role="gridcell"] div[dir="auto"]',
      'div[role="complementary"] div[role="row"] div[dir="auto"]',
      'div[role="complementary"] div[role="gridcell"] div[dir="auto"]',
    ],
    text: [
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
    exclude: ['.multix-translation', 'button', 'svg', 'path', 'use', '[role="button"]', '[role="heading"]'],
    sendButton: [
      'div[aria-label="Send"][role="button"]',
      'div[aria-label="Press enter to send"]',
      'button[aria-label="Send"]',
      '[aria-label="Send"]',
    ],
  },
  discord: {
    message: [
      'li[id^="chat-messages-"] [id^="message-content-"]',
      '[id^="message-content-"]',
    ],
    text: [
      'li[id^="chat-messages-"] [id^="message-content-"]',
      '[id^="message-content-"]',
    ],
    composer: [
      'div[role="textbox"][data-slate-editor="true"]',
      '[data-slate-editor="true"][contenteditable="true"]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    exclude: [
      '.multix-translation',
      'button',
      'svg',
      'path',
      'use',
      '[class*="reactions"]',
      '[class*="timestamp"]',
      '[class*="edited"]',
      '[class*="messageEditor"]',
      '[class*="avatar"]',
    ],
    sendButton: [
      'button[aria-label="Send Message"]',
      '[aria-label="Send Message"]',
    ],
  },
  instagram: {
    message: [
      'div[role="row"] div[dir="auto"]',
      'div[role="gridcell"] div[dir="auto"]',
      '[role="grid"] div[dir="auto"]',
    ],
    text: [
      'div[role="row"] div[dir="auto"]',
      'div[role="gridcell"] div[dir="auto"]',
      '[role="grid"] div[dir="auto"]',
    ],
    composer: [
      'div[role="textbox"][contenteditable="true"]',
      'textarea[placeholder]',
    ],
    exclude: [
      '.multix-translation', 'button', 'svg', 'path', 'use', 'time',
      '[role="button"]', '[role="heading"]', '[aria-hidden="true"]',
    ],
    sendButton: [
      'div[role="button"][aria-label="Send"]',
      'button[aria-label="Send"]',
      '[aria-label="Send"]',
    ],
  },
  tiktok: {
    message: [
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
    text: [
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
    exclude: [
      '.multix-translation', 'button', 'svg', 'path', 'use', 'time',
      '[role="button"]', '[role="heading"]', '[aria-hidden="true"]',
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
  },
  gmail: {
    message: [
      'div[role="listitem"] .a3s.aiL',
      '.a3s.aiL',
      '.adn.ads',
    ],
    text: [
      'div[role="listitem"] .a3s.aiL',
      '.a3s.aiL',
      '.adn.ads',
    ],
    composer: [
      'div[role="textbox"][contenteditable="true"][aria-label]',
      'div[role="textbox"][contenteditable="true"]',
    ],
    exclude: [
      '.multix-translation', 'button', 'svg', 'path', 'use',
      '.gmail_quote', '.gmail_signature', '.gmail_attr', 'blockquote',
      '[style*="display: none"]', '[style*="display:none"]', '[hidden]',
      '[aria-hidden="true"]',
    ],
    sendButton: [],
  },
};

TRANSLATOR_SELECTORS.messenger = TRANSLATOR_SELECTORS.facebook;

export function selectorsFor(platform) {
  return TRANSLATOR_SELECTORS[platform] || null;
}

export function isTranslatablePlatform(platform) {
  return platform === 'telegram' || platform === 'whatsapp';
}
