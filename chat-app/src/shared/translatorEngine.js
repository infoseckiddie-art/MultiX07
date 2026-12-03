/* =============================================================
   shared/translatorEngine.js
   Builds the DOM-safe translator engine injected into each
   translatable webview page. Constructs translation lines with
   createElement/textContent only - never innerHTML.
============================================================= */

function escapeJsString(value) {
  return JSON.stringify(String(value));
}

function buildTranslatorEngineScript(opts = {}) {
  const viewId = escapeJsString(opts.viewId || 'view');
  const platform = escapeJsString(opts.platform || '');
  const messageSelectors = escapeJsString(JSON.stringify(opts.messageSelectors || []));
  const textSelectors = escapeJsString(JSON.stringify(opts.textSelectors || []));
  const composerSelectors = escapeJsString(JSON.stringify(opts.composerSelectors || []));
  const defaultEnabled = opts.enabled === true;
  const defaultOutgoing = escapeJsString(opts.outgoingLanguage || 'en');
  const defaultIncoming = escapeJsString(opts.incomingLanguage || 'my');
  const translationClass = 'multix-translation-line';

  return `
(function() {
  const VIEW_ID = ${viewId};
  const PLATFORM = ${platform};
  const MESSAGE_SELECTORS = ${messageSelectors};
  const TEXT_SELECTORS = ${textSelectors};
  const COMPOSER_SELECTORS = ${composerSelectors};

  if (window['__MultiXTranslator_' + VIEW_ID] === true) return;
  window['__MultiXTranslator_' + VIEW_ID] = true;

  window['__MultiXTranslatorEnabled_' + VIEW_ID] = ${defaultEnabled ? 'true' : 'false'};
  window['__MultiXTranslatorOutgoing_' + VIEW_ID] = ${defaultOutgoing};
  window['__MultiXTranslatorIncoming_' + VIEW_ID] = ${defaultIncoming};

  const TRANSLATION_CLASS = '${translationClass}';

  function isDarkMode() {
    const html = document.documentElement;
    const body = document.body;
    if (html && (html.classList.contains('dark-theme') || html.classList.contains('theme-dark'))) return true;
    if (body && (body.classList.contains('dark-theme') || body.classList.contains('theme-dark'))) return true;
    if (body) {
      const bg = getComputedStyle(body).backgroundColor;
      if (bg) {
        const m = bg.match(/\\d+/g);
        if (m) {
          const brightness = (parseInt(m[0]) * 299 + parseInt(m[1]) * 587 + parseInt(m[2]) * 114) / 1000;
          if (brightness < 128) return true;
        }
      }
    }
    return false;
  }

  function applyTranslationColor(el) {
    if (!el) return;
    if (isDarkMode()) {
      el.style.color = '#FFD700';
      el.style.borderTopColor = 'rgba(255, 215, 0, 0.15)';
      el.classList.remove('light-mode');
    } else {
      el.style.color = '#8B5CF6';
      el.style.borderTopColor = 'rgba(139, 92, 246, 0.15)';
      el.classList.add('light-mode');
    }
  }

  function cleanText(text) {
    return String(text || '')
      .replace(/[\\u200B\\u200C\\u200D\\uFEFF]/g, '')
      .replace(/[\\uE000-\\uF8FF]/g, '')
      .replace(/\\r/g, '')
      .replace(/[ \\t]+/g, ' ')
      .trim();
  }

  function removeMessageTime(text) {
    let result = String(text || '');
    result = result.replace(/[\\uE000-\\uF8FF]/g, '');
    result = result.replace(/(^|\\s)\\d{1,2}:\\d{2}(?=\\s|$)/g, ' ');
    result = result.replace(/(^|\\s)\\d{1,2}:\\d{2}\\s?(?:AM|PM)(?=\\s|$)/gi, ' ');
    result = result.replace(/\\s+\\d{1,2}:\\d{2}\\s*$/g, '');
    return result.replace(/[ \\t]+/g, ' ').trim();
  }

  function isTimeOnly(text) {
    const v = cleanText(text);
    return /^\\d{1,2}:\\d{2}$/.test(v) || /^\\d{1,2}:\\d{2}\\s?(?:AM|PM)$/i.test(v);
  }

  function detectLanguage(text) {
    if (/[\\u1000-\\u109F]/.test(text)) return 'my';
    if (/[\\u4E00-\\u9FFF]/.test(text)) return 'zh';
    if (/[\\u3040-\\u309F\\u30A0-\\u30FF]/.test(text)) return 'ja';
    if (/[\\uAC00-\\uD7AF]/.test(text)) return 'ko';
    if (/[\\u0E00-\\u0E7F]/.test(text)) return 'th';
    if (/[\\u0600-\\u06FF]/.test(text)) return 'ar';
    if (/[\\u0400-\\u04FF]/.test(text)) return 'ru';
    if (/[\\u0980-\\u09FF]/.test(text)) return 'bn';
    if (/[\\u0900-\\u097F]/.test(text)) return 'hi';
    if (/[\\u0100-\\u017F]/.test(text)) return 'fr';
    if (/[\\u00C0-\\u00FF]/.test(text)) return 'es';
    if (/[\\u1E00-\\u1EFF]/.test(text)) return 'vi';
    if (/[\\u00C4-\\u00DC]/.test(text)) return 'de';
    return 'en';
  }

  function findMessageText(message) {
    if (!message) return null;
    for (const sel of TEXT_SELECTORS) {
      try {
        const els = message.querySelectorAll(sel);
        for (const el of els) {
          if (el.closest && el.closest('.' + TRANSLATION_CLASS)) continue;
          if (el.closest && el.closest('[contenteditable="true"]')) continue;
          const raw = el.innerText || el.textContent || '';
          let text = cleanText(raw);
          if (!text || isTimeOnly(text)) continue;
          text = removeMessageTime(text);
          if (!text) continue;
          return { element: el, text };
        }
      } catch { continue; }
    }
    const fallback = cleanText(message.innerText || message.textContent || '');
    if (fallback && !isTimeOnly(fallback)) {
      const cleaned = removeMessageTime(fallback);
      if (cleaned) return { element: message, text: cleaned };
    }
    return null;
  }

  function isRealMessage(el) {
    if (!el) return false;
    if (el.closest && el.closest('.' + TRANSLATION_CLASS)) return false;
    if (el.closest && el.closest('[contenteditable="true"]')) return false;
    if (el.closest && el.closest('textarea')) return false;
    for (const sel of MESSAGE_SELECTORS) {
      try { if (el.matches && el.matches(sel)) return true; } catch {}
    }
    if (el.className && /message|bubble/i.test(String(el.className))) return true;
    return false;
  }

  function hasExistingTranslation(message) {
    if (!message) return false;
    const candidates = [message];
    const parent = message.closest ? message.closest(MESSAGE_SELECTORS.join(', ')) : null;
    if (parent && parent !== message) candidates.push(parent);
    return candidates.some((c) => {
      if (!c) return false;
      if (c.closest && c.closest('.' + TRANSLATION_CLASS)) return true;
      if (c.querySelector && c.querySelector('.' + TRANSLATION_CLASS)) return true;
      return c.dataset && (c.dataset.multixTranslated === '1' || c.dataset.multixHasTranslation === '1' || c.dataset.multixTranslating === '1');
    });
  }

  function makeLine(text) {
    const line = document.createElement('div');
    line.className = TRANSLATION_CLASS + ' loading';
    line.textContent = 'Translating...';
    return line;
  }

  function setLineResult(line, translated, targetLang) {
    line.classList.remove('loading');
    line.classList.add('translated');
    const langDisplay = '[' + String(targetLang || '').toUpperCase() + ']';
    line.textContent = langDisplay + ' ' + translated;
    line.style.lineHeight = '1.55';
    if (targetLang === 'ar') {
      line.setAttribute('dir', 'rtl');
      line.style.direction = 'rtl';
      line.style.textAlign = 'right';
    } else {
      line.setAttribute('dir', 'auto');
      line.style.textAlign = 'left';
    }
    applyTranslationColor(line);
  }

  async function translateMessage(message) {
    if (window['__MultiXTranslatorEnabled_' + VIEW_ID] !== true) return;
    try {
      if (!isRealMessage(message)) return;
      if (hasExistingTranslation(message)) return;
      if (message.dataset && message.dataset.multixTranslating === '1') return;

      const result = findMessageText(message);
      if (!result) return;
      const textEl = result.element;
      let original = removeMessageTime(result.text);
      if (!original || isTimeOnly(original)) return;
      if (original.length > 1500) return;
      if (/^https?:\\/\\/\\S+$/i.test(original)) return;

      message.dataset.multixTranslating = '1';

      const line = makeLine(original);
      try {
        if (textEl.parentNode) textEl.parentNode.insertBefore(line, textEl.nextSibling);
        else message.appendChild(line);
      } catch {
        message.dataset.multixTranslating = '1';
        return;
      }

      textEl.dataset.multixHasTranslation = '1';

      const targetLang = window['__MultiXTranslatorIncoming_' + VIEW_ID] || 'my';
      const sourceLang = detectLanguage(original);
      if (sourceLang === targetLang) {
        try { line.remove(); } catch {}
        delete message.dataset.multixTranslating;
        delete textEl.dataset.multixHasTranslation;
        return;
      }

      let translated = '';
      try {
        if (window.electronAPI && typeof window.electronAPI.translateText === 'function') {
          translated = await window.electronAPI.translateText(sourceLang, targetLang, original);
        }
      } catch (err) {
        console.log('[MultiX/' + PLATFORM + '] translate error:', err && err.message);
      }

      if (!translated) {
        try { line.remove(); } catch {}
        delete message.dataset.multixTranslating;
        delete textEl.dataset.multixHasTranslation;
        return;
      }

      const finalTranslation = removeMessageTime(translated);
      if (!finalTranslation || finalTranslation.toLowerCase() === original.toLowerCase()) {
        try { line.remove(); } catch {}
        delete message.dataset.multixTranslating;
        delete textEl.dataset.multixHasTranslation;
        return;
      }

      setLineResult(line, finalTranslation, targetLang);
      message.dataset.multixTranslated = '1';
      message.dataset.multixHasTranslation = '1';
      textEl.dataset.multixHasTranslation = '1';
      delete message.dataset.multixTranslating;
    } catch (err) {
      console.error('[MultiX/' + PLATFORM + '] message translation error:', err);
      if (message) delete message.dataset.multixTranslating;
    }
  }

  function scanMessages() {
    if (window['__MultiXTranslatorEnabled_' + VIEW_ID] !== true) return;
    try {
      let candidates = [];
      for (const sel of MESSAGE_SELECTORS) {
        try {
          const found = Array.from(document.querySelectorAll(sel));
          if (found.length > 0) { candidates = found; break; }
        } catch { continue; }
      }
      const unique = [...new Set(candidates)];
      const topLevel = unique.filter((m) => !unique.some((o) => o !== m && o.contains(m)));
      topLevel.forEach((m) => { if (!hasExistingTranslation(m)) translateMessage(m); });
    } catch (err) {
      console.error('[MultiX/' + PLATFORM + '] scan error:', err);
    }
  }

  function getComposer() {
    for (const sel of COMPOSER_SELECTORS) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (el.offsetParent) return el;
        }
      } catch { continue; }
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
      if (composer.matches && composer.matches('textarea')) {
        const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
        if (descriptor && descriptor.set) descriptor.set.call(composer, text);
        else composer.value = text;
        composer.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      composer.focus();
      composer.innerHTML = '';
      composer.textContent = text;
      composer.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    } catch {}
  }

  let outgoingRunning = false;
  let scanTimer = null;
  let initialTimers = [];
  let scanInterval = null;
  let messageObserver = null;
  let themeObserver = null;
  let listenersAttached = false;

  function isTranslatorEnabled() {
    return window['__MultiXTranslatorEnabled_' + VIEW_ID] === true;
  }

  function getScanInterval() {
    return document.hidden ? 15000 : 5000;
  }

  function clearInitialScans() {
    initialTimers.forEach((timer) => clearTimeout(timer));
    initialTimers = [];
  }

  function stopScanInterval() {
    if (scanInterval) { clearInterval(scanInterval); scanInterval = null; }
    const tracked = window['__MultiXScan_' + VIEW_ID];
    if (tracked) { clearInterval(tracked); window['__MultiXScan_' + VIEW_ID] = null; }
  }

  function startScanInterval() {
    stopScanInterval();
    scanInterval = setInterval(scanMessages, getScanInterval());
    window['__MultiXScan_' + VIEW_ID] = scanInterval;
  }

  async function onKeyDown(event) {
    if (!isTranslatorEnabled()) return;
    try {
      if (event.key !== 'Enter' || event.shiftKey) return;
      const target = event.target;
      if (!target) return;
      const composer = target.closest ? target.closest(COMPOSER_SELECTORS.join(', ')) : null;
      if (!composer) return;
      const original = getComposerText(composer);
      if (!original) return;
      const outgoingLang = window['__MultiXTranslatorOutgoing_' + VIEW_ID] || 'en';
      const sourceLang = detectLanguage(original);
      if (sourceLang === outgoingLang) return;
      if (outgoingRunning) { event.preventDefault(); return; }
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      outgoingRunning = true;
      let translated = '';
      try {
        if (window.electronAPI && typeof window.electronAPI.translateText === 'function') {
          translated = await window.electronAPI.translateText(sourceLang, outgoingLang, original);
        }
      } catch {}
      if (!translated) { outgoingRunning = false; return; }
      setComposerText(composer, translated);
      await new Promise((resolve) => setTimeout(resolve, 200));
      try {
        composer.dispatchEvent(new KeyboardEvent('keydown', {
          key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true
        }));
      } catch {}
      setTimeout(() => { outgoingRunning = false; }, 500);
    } catch (err) {
      console.error('[MultiX/' + PLATFORM + '] outgoing translation error:', err);
      outgoingRunning = false;
    }
  }

  function onMutations(mutations) {
    let hasMessage = false;
    for (const mutation of mutations) {
      if (mutation.type !== 'childList') continue;
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== 1) continue;
        try {
          if (node.matches && node.matches(MESSAGE_SELECTORS.join(', '))) { hasMessage = true; break; }
          if (node.querySelector && node.querySelector(MESSAGE_SELECTORS.join(', '))) { hasMessage = true; break; }
        } catch {}
      }
      if (hasMessage) break;
    }
    if (!hasMessage) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(scanMessages, 400);
  }

  function onVisibilityChange() {
    if (!isTranslatorEnabled()) return;
    startScanInterval();
  }

  function startTranslator() {
    if (messageObserver) return;
    messageObserver = new MutationObserver(onMutations);
    const observeRoot = document.querySelector('#column-center, #main, #app, body') || document.body;
    if (observeRoot) messageObserver.observe(observeRoot, { childList: true, subtree: true });

    themeObserver = new MutationObserver(() => {
      document.querySelectorAll('.' + TRANSLATION_CLASS).forEach(applyTranslationColor);
    });
    if (document.documentElement) themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    if (document.body) themeObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });

    if (!listenersAttached) {
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('visibilitychange', onVisibilityChange);
      listenersAttached = true;
    }

    clearInitialScans();
    initialTimers.push(setTimeout(scanMessages, 1000));
    initialTimers.push(setTimeout(scanMessages, 2500));
    initialTimers.push(setTimeout(scanMessages, 5000));
    startScanInterval();
    scanMessages();
  }

  function stopTranslator() {
    clearTimeout(scanTimer);
    clearInitialScans();
    stopScanInterval();
    if (messageObserver) { messageObserver.disconnect(); messageObserver = null; }
    if (themeObserver) { themeObserver.disconnect(); themeObserver = null; }
    if (listenersAttached) {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      listenersAttached = false;
    }
  }

  function clearTranslations() {
    document.querySelectorAll('.' + TRANSLATION_CLASS).forEach((el) => { try { el.remove(); } catch {} });
    document.querySelectorAll('[data-multix-translated]').forEach((el) => { try { delete el.dataset.multixTranslated; } catch {} });
    document.querySelectorAll('[data-multix-has-translation]').forEach((el) => { try { delete el.dataset.multixHasTranslation; } catch {} });
    document.querySelectorAll('[data-multix-translating]').forEach((el) => { try { delete el.dataset.multixTranslating; } catch {} });
  }

  window['__MultiXPauseScan_' + VIEW_ID] = function () {
    clearTimeout(scanTimer);
    stopScanInterval();
  };

  window['__MultiXResumeScan_' + VIEW_ID] = function () {
    if (!isTranslatorEnabled()) return;
    startScanInterval();
    scanMessages();
  };

  window['__MultiXEnableTranslator_' + VIEW_ID] = function (enabled, outgoingLang, incomingLang) {
    window['__MultiXTranslatorEnabled_' + VIEW_ID] = !!enabled;
    if (outgoingLang) window['__MultiXTranslatorOutgoing_' + VIEW_ID] = outgoingLang;
    if (incomingLang) window['__MultiXTranslatorIncoming_' + VIEW_ID] = incomingLang;
    if (!enabled) {
      stopTranslator();
      clearTranslations();
    } else {
      startTranslator();
      setTimeout(() => { if (isTranslatorEnabled()) scanMessages(); }, 600);
    }
    console.log('[MultiX/' + PLATFORM + '] translator', VIEW_ID, ':', enabled ? 'ON' : 'OFF');
  };

  // When translator is OFF the engine stays completely idle: no DOM scan,
  // no MutationObserver, and no setInterval polling until explicitly enabled.
  if (isTranslatorEnabled()) startTranslator();

  console.log('[MultiX] translator ready for', PLATFORM, VIEW_ID);
})();
`;
}

export { buildTranslatorEngineScript };
