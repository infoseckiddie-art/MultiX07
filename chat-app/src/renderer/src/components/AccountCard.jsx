/* =============================================================
   renderer/components/AccountCard.jsx
   Dense account card: active state, status, unread, translator,
   inline remark, and hover-revealed delete.
============================================================= */

import { useEffect, useRef, useState } from 'react';
import { Trash2, ArrowLeftRight, Globe2, Crown, ChevronDown, Lock, ShieldCheck, KeyRound, X } from 'lucide-react';
import { PLATFORMS } from '@renderer/config/platforms';
import { OUTGOING_LANGUAGES, INCOMING_LANGUAGES } from '@renderer/config/languages';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { cn } from '@renderer/utils/cn';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import StatusDot from '@renderer/components/ui/StatusDot';
import LanguageDropdown from '@renderer/components/ui/LanguageDropdown';
import Badge from '@renderer/components/ui/Badge';

export default function AccountCard({
  account,
  platform,
  active,
  status = 'idle',
  unread = 0,
  onSelect,
  onDelete,
  onNoteChange,
  onTranslatorChange,
  onOutgoingChange,
  onIncomingChange,
  isPro = false,
  locked = false,
}) {
  const translatorDefaults = useUiStore((state) => state.translatorDefaults);
  const openModal = useUiStore((state) => state.openModal);
  const globalMode = useSystemStore((state) => state.network.mode);
  const globalCustom = useSystemStore((state) => state.network.custom);
  const activeKeyId = useSystemStore((state) => state.network.key?.activeKeyId);
  const keyStatus = useSystemStore((state) => state.network.key?.singBoxStatus);
  const warpStatus = useSystemStore((state) => state.network.warp?.status);
  const torState = useSystemStore((state) => state.tor);
  const accountOverrides = useSystemStore((state) => state.network.accountOverrides);
  const setAccountMode = useSystemStore((state) => state.setAccountMode);
  const clearAccountMode = useSystemStore((state) => state.clearAccountMode);
  const [netOpen, setNetOpen] = useState(false);
  const [netBusy, setNetBusy] = useState(null);
  const [netError, setNetError] = useState(null);
  const [note, setNote] = useState(account.note || '');
  const [noteFocused, setNoteFocused] = useState(false);
  const noteRef = useRef(null);

  const p = PLATFORMS[platform];
  const settings = account.translatorSettings || {
    enabled: platform === 'telegram' || platform === 'whatsapp',
    autoTranslate: true,
    outgoingLanguage: translatorDefaults.outgoingLanguage,
    incomingLanguage: translatorDefaults.incomingLanguage,
  };
  const showsTranslator = Boolean(p && p.translatable);
  const translatorEnabled = Boolean(settings.enabled);
  const statusTone = status === 'ready' ? 'success' : status === 'loading' ? 'warning' : status === 'error' ? 'danger' : 'muted';

  const override = accountOverrides?.[account.accountId] || account.network || null;
  const accountMode = override && override.mode ? override.mode : 'inherit';
  const effectiveMode = accountMode !== 'inherit' ? accountMode : (globalMode || 'direct');
  const routeLabel = accountMode === 'inherit'
    ? 'Global'
    : accountMode === 'multix_vpn'
      ? 'VPN'
      : accountMode === 'access_key'
        ? 'Access Key'
        : accountMode === 'tor'
          ? 'Tor'
          : accountMode === 'custom'
            ? 'Custom'
            : 'Direct';
  const routeEngineState = (() => {
    if (effectiveMode === 'direct') return 'direct';
    if (effectiveMode === 'multix_vpn') {
      if (warpStatus === 'connected') return 'ready';
      if (warpStatus === 'connecting' || warpStatus === 'installing') return 'connecting';
      return 'error';
    }
    if (effectiveMode === 'tor') {
      if (torState?.status === 'running') return 'ready';
      if (torState?.status === 'starting') return 'connecting';
      return 'error';
    }
    if (effectiveMode === 'access_key') {
      if (keyStatus === 'running') return 'ready';
      if (keyStatus === 'starting') return 'connecting';
      return 'error';
    }
    if (effectiveMode === 'custom') {
      return (override?.custom || globalCustom) ? 'ready' : 'error';
    }
    return 'error';
  })();
  const routeTone = routeEngineState === 'direct'
    ? 'neutral'
    : routeEngineState === 'ready'
      ? 'success'
      : routeEngineState === 'connecting'
        ? 'warning'
        : 'danger';
  const routeStateLabel = routeEngineState === 'error'
    ? ' (unavailable)'
    : routeEngineState === 'connecting'
      ? ' (connecting)'
      : '';

  const chooseAccountMode = async (mode) => {
    setNetError(null);
    if (mode === 'multix_vpn' && !isPro) {
      setNetOpen(false);
      openModal('vpnProRequired');
      return;
    }
    if (mode === 'custom' && !globalCustom && !override?.custom) {
      setNetError('Configure a global custom proxy first.');
      return;
    }
    if (mode === 'access_key' && !activeKeyId) {
      setNetError('Add an access key in Network settings first.');
      return;
    }
    setNetBusy(mode);
    try {
      const result = await setAccountMode(account.accountId, account.partitionName, mode);
      if (result?.code === 'PRO_REQUIRED') {
        setNetOpen(false);
        openModal('vpnProRequired');
        return;
      }
      if (result && result.success === false) {
        setNetError(result.error || result.message || 'Could not update route.');
        return;
      }
      setNetOpen(false);
    } catch (err) {
      setNetError(err?.message || 'Could not update route.');
    } finally {
      setNetBusy(null);
    }
  };

  const resetAccountRoute = async () => {
    setNetError(null);
    setNetBusy('inherit');
    try {
      await clearAccountMode(account.accountId, account.partitionName);
      setNetOpen(false);
    } finally {
      setNetBusy(null);
    }
  };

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

  return (
    <div
      role="group"
      aria-label={`${account.accountName} account${locked ? ' (Pro required)' : ''}`}
      onClick={select}
      className={cn(
        'group relative min-w-0 cursor-pointer overflow-hidden rounded-lg border transition-all duration-150 ease-standard',
        locked
          ? (active
            ? 'border-warning/50 bg-warning/10 shadow-card'
            : 'border-warning/30 bg-warning/[0.03] hover:border-warning/50 hover:bg-warning/[0.06]')
          : (active
            ? 'border-accent/40 bg-accent-soft shadow-card'
            : 'border-line bg-surface hover:border-line-strong hover:bg-subtle/40')
      )}
    >
      {active ? <span className={cn('absolute inset-y-2 left-0 w-[3px] rounded-r-full', locked ? 'bg-warning' : 'bg-accent')} aria-hidden="true" /> : null}

      <div className="flex items-start gap-2 px-2.5 pb-1.5 pt-2.5">
        <span className={cn('relative mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md', locked ? 'bg-warning/10' : 'bg-subtle')}>
          <PlatformIcon platform={platform} size={14} className={cn('h-3.5 w-3.5', locked && 'opacity-45')} aria-hidden="true" />
          {locked ? (
            <span className="absolute -bottom-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-warning/40 bg-surface text-warning-strong">
              <Crown className="h-2 w-2" aria-hidden="true" />
            </span>
          ) : null}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {locked ? (
              <Crown className="h-3 w-3 flex-shrink-0 text-warning-strong" aria-label="Pro required" />
            ) : (
              <StatusDot tone={statusTone} pulse={status === 'loading'} label={status === 'ready' ? 'Ready' : status === 'loading' ? 'Loading' : status === 'error' ? 'Unavailable' : 'Idle'} />
            )}
            <button
              type="button"
              onClick={(event) => { event.stopPropagation(); select(); }}
              className="mx-focus-ring min-w-0 flex-1 truncate rounded text-left text-[12px] font-medium leading-5 text-ink"
              title={account.accountName}
            >
              {account.accountName}
            </button>
            {!locked && unread > 0 ? (
              <span className="inline-flex h-4 min-w-[16px] flex-shrink-0 items-center justify-center rounded-full bg-accent px-1 text-[9px] font-bold leading-none tabular-nums text-white" aria-label={`${unread} unread`}>
                {unread > 99 ? '99+' : unread}
              </span>
            ) : null}
            {locked ? (
              <Badge variant="warning" size="xs" icon={Crown} className="flex-shrink-0">Pro Required</Badge>
            ) : (
              <button
                type="button"
                onClick={(event) => { event.stopPropagation(); setNetOpen((open) => !open); }}
                onMouseDown={(event) => event.stopPropagation()}
                title={`Per-account network route: ${routeLabel}${routeStateLabel}`}
                aria-label={`Network route: ${routeLabel}${routeStateLabel}. Click to change.`}
                aria-expanded={netOpen}
                className="mx-focus-ring inline-flex flex-shrink-0 items-center gap-0.5 rounded-md"
              >
                <Badge variant={routeTone} size="xs">
                  <Globe2 className="h-2.5 w-2.5" aria-hidden="true" />
                  {routeLabel}
                  <ChevronDown className="h-2.5 w-2.5" aria-hidden="true" />
                </Badge>
              </button>
            )}
          </div>
          {locked ? (
            <p className="mt-0.5 flex items-center gap-1 pl-3.5 text-[10px] font-medium leading-4 text-warning-strong">
              <Crown className="h-2.5 w-2.5 flex-shrink-0" aria-hidden="true" />
              Pro expired · Session saved
            </p>
          ) : null}
          {account.note && !noteFocused ? (
            <p className={cn('mt-0.5 truncate text-[10px] leading-4 text-ink-muted', !locked && 'pl-3.5')}>{account.note}</p>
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

      {netOpen ? (
        <div
          className="mx-2.5 mb-2 min-w-0 rounded-md border border-line bg-panel/90 p-1.5"
          onClick={(event) => event.stopPropagation()}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div className="mb-1 flex items-center justify-between gap-2 px-1">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted">Account route</span>
            <button
              type="button"
              onClick={() => setNetOpen(false)}
              aria-label="Close account route menu"
              className="mx-focus-ring rounded p-0.5 text-ink-muted hover:text-ink"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </div>
          <div className="space-y-0.5">
            {[
              { value: 'inherit', label: `Use global (${globalMode === 'multix_vpn' ? 'MultiX VPN' : globalMode === 'access_key' ? 'Access Key' : globalMode === 'direct' ? 'Direct' : globalMode === 'tor' ? 'Tor' : 'Custom'})`, icon: Globe2 },
              { value: 'direct', label: 'Direct', icon: Globe2 },
              { value: 'multix_vpn', label: 'MultiX VPN', icon: Crown, pro: true },
              { value: 'access_key', label: 'Access Key', icon: KeyRound },
              { value: 'tor', label: 'Tor', icon: ShieldCheck },
              { value: 'custom', label: 'Custom Proxy', icon: Lock },
            ].map((option) => {
              const Icon = option.icon;
              const selected = accountMode === option.value;
              const optionLocked = option.pro && !isPro;
              return (
                <button
                  key={option.value}
                  type="button"
                  disabled={Boolean(netBusy)}
                  onClick={() => (option.value === 'inherit' ? resetAccountRoute() : chooseAccountMode(option.value))}
                  className={cn(
                    'mx-focus-ring flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-[11px] transition-colors disabled:opacity-60',
                    selected ? 'bg-accent-soft font-medium text-ink' : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                  )}
                >
                  <Icon className="h-3 w-3 flex-shrink-0" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  {optionLocked ? <Lock className="h-2.5 w-2.5 flex-shrink-0 text-ink-muted" aria-hidden="true" /> : null}
                  {netBusy === option.value ? <span className="text-[9px] text-ink-muted">…</span> : null}
                </button>
              );
            })}
          </div>
          {netError ? <p className="mt-1 px-1 text-[10px] leading-4 text-danger-strong">{netError}</p> : null}
        </div>
      ) : null}

      {showsTranslator ? (
        <div className="mx-2.5 mb-2 min-w-0 rounded-md border border-line bg-panel/80 px-1.5 py-1.5" onClick={(event) => event.stopPropagation()}>
          <div className="flex min-w-0 items-center gap-1">
            <button
              type="button"
              onClick={() => onTranslatorChange?.(!translatorEnabled)}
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
