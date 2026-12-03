/* =============================================================
   renderer/components/AccountCard.jsx
   Dense account card: active state, status, unread, translator,
   inline remark, and hover-revealed delete.
============================================================= */

import { useEffect, useRef, useState } from 'react';
import { Trash2, Languages, Lock, ArrowLeftRight } from 'lucide-react';
import { PLATFORMS } from '@renderer/config/platforms';
import { OUTGOING_LANGUAGES, INCOMING_LANGUAGES } from '@renderer/config/languages';
import { useUiStore } from '@renderer/store/useUiStore';
import { cn } from '@renderer/utils/cn';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import StatusDot from '@renderer/components/ui/StatusDot';
import LanguageDropdown from '@renderer/components/ui/LanguageDropdown';

export default function AccountCard({
  account,
  platform,
  isPro,
  active,
  status = 'idle',
  unread = 0,
  onSelect,
  onDelete,
  onNoteChange,
  onTranslatorChange,
  onOutgoingChange,
  onIncomingChange,
}) {
  const translatorDefaults = useUiStore((state) => state.translatorDefaults);
  const openModal = useUiStore((state) => state.openModal);
  const [note, setNote] = useState(account.note || '');
  const [noteFocused, setNoteFocused] = useState(false);
  const noteRef = useRef(null);

  const p = PLATFORMS[platform];
  const settings = account.translatorSettings || {
    enabled: platform === 'whatsapp',
    outgoingLanguage: translatorDefaults.outgoingLanguage,
    incomingLanguage: translatorDefaults.incomingLanguage,
  };
  const showsTranslator = Boolean(p && p.translatable);
  const isWhatsApp = platform === 'whatsapp';
  const translatorEnabled = isWhatsApp ? true : Boolean(settings.enabled && isPro);
  const statusTone = status === 'ready' ? 'success' : status === 'loading' ? 'warning' : status === 'error' ? 'danger' : 'muted';

  useEffect(() => {
    if (!noteFocused) setNote(account.note || '');
  }, [account.note, noteFocused]);

  const resizeNote = () => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  };

  useEffect(() => {
    if (noteFocused) resizeNote();
  }, [note, noteFocused]);

  const commitNote = () => {
    const next = note.trim();
    if (next !== (account.note || '').trim()) onNoteChange?.(next);
  };

  const select = () => onSelect?.(account.accountId);

  const openPro = (event) => {
    event.stopPropagation();
    openModal('proRequired');
  };

  return (
    <div
      role="group"
      aria-label={`${account.accountName} account`}
      onClick={select}
      className={cn(
        'group relative min-w-0 cursor-pointer overflow-hidden rounded-lg border transition-all duration-150 ease-standard',
        active
          ? 'border-accent/40 bg-accent-soft shadow-card'
          : 'border-line bg-surface hover:border-line-strong hover:bg-subtle/40'
      )}
    >
      {active ? <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-accent" aria-hidden="true" /> : null}

      <div className="flex items-start gap-2 px-2.5 pb-1.5 pt-2.5">
        <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-subtle">
          <PlatformIcon platform={platform} size={14} className="h-3.5 w-3.5" aria-hidden="true" />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <StatusDot tone={statusTone} pulse={status === 'loading'} label={status === 'ready' ? 'Ready' : status === 'loading' ? 'Loading' : status === 'error' ? 'Unavailable' : 'Idle'} />
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); select(); }}
              className="mx-focus-ring min-w-0 flex-1 truncate rounded text-left text-[12px] font-medium leading-5 text-ink"
              title={account.accountName}
            >
              {account.accountName}
            </button>
            {unread > 0 ? (
              <span className="inline-flex h-4 min-w-[16px] flex-shrink-0 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold leading-none tabular-nums text-white" aria-label={`${unread} unread`}>
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
          </div>
          {account.note && !noteFocused ? (
            <p className="mt-0.5 truncate pl-3.5 text-[10px] leading-4 text-ink-muted">{account.note}</p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={(event) => { event.stopPropagation(); onDelete?.(account); }}
          onMouseDown={(event) => event.stopPropagation()}
          aria-label={`Delete ${account.accountName}`}
          title="Delete account"
          className="mx-focus-ring -mr-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md text-ink-muted opacity-0 transition-all duration-150 ease-standard hover:bg-danger/10 hover:text-red-400 focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      {showsTranslator ? (
        <div className="mx-2.5 mb-2 min-w-0 rounded-md border border-line bg-panel/80 px-1.5 py-1.5" onClick={(event) => event.stopPropagation()}>
          {!isPro ? (
            <div className="flex min-w-0 items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5 text-[10px] font-medium text-ink-muted">
                <Languages className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                Translator{isWhatsApp ? ' · always on' : ''}
              </span>
              <button
                type="button"
                onClick={openPro}
                className="mx-focus-ring inline-flex h-5 items-center gap-1 rounded-full border border-pro/30 bg-pro/10 px-1.5 text-[9px] font-bold tracking-wide text-pro-strong transition-colors duration-150 ease-standard hover:bg-pro/20"
                aria-label="Upgrade to Pro to use the translator"
                title="Translator is a Pro feature"
              >
                <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                PRO
              </button>
            </div>
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              {isWhatsApp ? (
                <span className="inline-flex h-5 flex-shrink-0 items-center gap-1 rounded-full border border-success/25 bg-success/10 px-1.5 text-[9px] font-bold text-success-strong">
                  <span className="h-1 w-1 rounded-full bg-success" aria-hidden="true" />
                  ON
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onTranslatorChange?.(!settings.enabled)}
                  aria-pressed={translatorEnabled}
                  aria-label={translatorEnabled ? 'Turn translator off' : 'Turn translator on'}
                  className={cn(
                    'mx-focus-ring inline-flex h-5 flex-shrink-0 items-center gap-1 rounded-full border px-1.5 text-[9px] font-bold transition-colors duration-150 ease-standard',
                    translatorEnabled ? 'border-success/25 bg-success/10 text-success-strong' : 'border-line bg-subtle text-ink-muted hover:text-ink'
                  )}
                >
                  <span className={cn('h-1 w-1 rounded-full', translatorEnabled ? 'bg-success' : 'bg-ink-muted')} aria-hidden="true" />
                  {translatorEnabled ? 'ON' : 'OFF'}
                </button>
              )}
              <LanguageDropdown
                value={settings.outgoingLanguage}
                onChange={(value) => onOutgoingChange?.(value)}
                languages={OUTGOING_LANGUAGES}
                label="outgoing"
              />
              <ArrowLeftRight className="h-3 w-3 shrink-0 text-ink-muted" aria-hidden="true" />
              <LanguageDropdown
                value={settings.incomingLanguage}
                onChange={(value) => onIncomingChange?.(value)}
                languages={INCOMING_LANGUAGES}
                label="incoming"
              />
            </div>
          )}
        </div>
      ) : null}

      <div className="mt-2 px-2.5 pb-2.5" onClick={(event) => event.stopPropagation()}>
        <textarea
          ref={noteRef}
          value={note}
          rows={1}
          placeholder="Add a private remark…"
          aria-label={`Remark for ${account.accountName}`}
          onChange={(event) => { setNote(event.target.value); resizeNote(); }}
          onFocus={() => { setNoteFocused(true); window.requestAnimationFrame(resizeNote); }}
          onBlur={() => { setNoteFocused(false); commitNote(); }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setNote(account.note || '');
              event.currentTarget.blur();
            }
            if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
          className={cn(
            'my-mm block w-full resize-none rounded-md border bg-transparent px-1.5 py-1 text-[10px] leading-relaxed text-ink-secondary transition-all duration-150 ease-standard placeholder:text-ink-muted/70 focus:outline-none',
            noteFocused
              ? 'border-line-strong bg-subtle text-ink focus:border-accent focus:ring-2 focus:ring-accent/20'
              : 'border-transparent hover:border-line'
          )}
          style={{ maxHeight: '112px' }}
        />
      </div>
    </div>
  );
}
