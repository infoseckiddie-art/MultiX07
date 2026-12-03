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
      'div.message-in span.selectable-text.copyable-text',
    ],
    text: [
      'div.message-in span.selectable-text.copyable-text',
    ],
    composer: [
      'footer div[contenteditable="true"][role="textbox"]',
      'div[contenteditable="true"][role="textbox"]',
    ],
    exclude: ['.multix-translation', 'button', 'svg', 'path', 'use'],
    sendButton: [
      'button[data-testid="send"]',
      'button[aria-label="Send"]',
      'span[data-icon="send"]',
    ],
  },
};

export function selectorsFor(platform) {
  return TRANSLATOR_SELECTORS[platform] || null;
}

export function isTranslatablePlatform(platform) {
  return platform === 'telegram' || platform === 'whatsapp';
}
