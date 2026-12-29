/* =============================================================
   renderer/components/SubPanel.jsx
   Per-platform account list, add action, and collapse control.
============================================================= */

import { ChevronLeft, Plus, Lock, ShieldCheck, KeyRound } from 'lucide-react';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { PLATFORMS } from '@renderer/config/platforms';
import { cn } from '@renderer/utils/cn';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import AccountCard from './AccountCard';
import Button from '@renderer/components/ui/Button';
import Badge from '@renderer/components/ui/Badge';
import EmptyState from '@renderer/components/ui/EmptyState';
import IconButton from '@renderer/components/ui/IconButton';

export default function SubPanel({
  platform,
  accounts,
  activeAccountId,
  onAdd,
  onSelectAccount,
  canAdd,
  isPro,
  limit = 0,
  lockedAccountIds = null,
  collapsed = false,
}) {
  const {
    setNote, setTranslatorSettings, statusByAccount, unreadByAccount,
  } = useAccountsStore();
  const { setSubPanelCollapsed, openModal, translatorDefaults } = useUiStore();
  const p = PLATFORMS[platform];
  const networkMode = useSystemStore((state) => state.network.mode);
  const accountOverrides = useSystemStore((state) => state.network.accountOverrides);
  const globalCustom = useSystemStore((state) => state.network.custom);
  const warpStatus = useSystemStore((state) => state.network.warp?.status);
  const keyStatus = useSystemStore((state) => state.network.key?.singBoxStatus);
  const torState = useSystemStore((state) => state.tor);
  const count = accounts.length;
  const limitLabel = limit === 0 ? `${count} / ∞` : `${count} / ${limit}`;
  const lockedIds = lockedAccountIds instanceof Set
    ? lockedAccountIds
    : new Set(lockedAccountIds || []);
  const sortedAccounts = [...accounts].sort((a, b) => {
    const aLocked = lockedIds.has(a.accountId) ? 1 : 0;
    const bLocked = lockedIds.has(b.accountId) ? 1 : 0;
    return aLocked - bLocked;
  });

  const accountRoutes = accounts.map((account) => {
    const override = accountOverrides?.[account.accountId] || account.network || null;
    const mode = override && override.mode && override.mode !== 'inherit' ? override.mode : networkMode;
    return { mode, custom: override?.custom || override?.customProxy || globalCustom };
  });
  const routesToCheck = accountRoutes.length
    ? accountRoutes
    : [{ mode: networkMode, custom: globalCustom }];
  const routed = routesToCheck.some((route) => route.mode && route.mode !== 'direct');
  const routePending = routesToCheck.some((route) => (
    (route.mode === 'multix_vpn' && (warpStatus === 'connecting' || warpStatus === 'installing'))
    || (route.mode === 'access_key' && keyStatus === 'starting')
    || (route.mode === 'tor' && torState?.status === 'starting')
  ));
  const routesReady = routesToCheck.every((route) => {
    if (!route.mode || route.mode === 'direct') return true;
    if (route.mode === 'multix_vpn') return warpStatus === 'connected';
    if (route.mode === 'access_key') return keyStatus === 'running';
    if (route.mode === 'tor') return torState?.status === 'running';
    if (route.mode === 'custom') return Boolean(route.custom);
    return false;
  });
  const routeUnavailable = routed && !routesReady && !routePending;
  const baseRouteLabel = networkMode === 'multix_vpn'
    ? 'MultiX VPN'
    : networkMode === 'access_key'
      ? 'Access Key routed'
      : networkMode === 'tor'
        ? 'Tor routed'
        : networkMode === 'custom'
          ? 'Proxy routed'
          : accounts.some((account) => {
            const mode = accountOverrides?.[account.accountId]?.mode;
            return mode && mode !== 'inherit' && mode !== 'direct';
          })
            ? 'Per-account routes'
            : 'Direct';
  const routeFooterLabel = routeUnavailable
    ? `${baseRouteLabel} unavailable`
    : routePending
      ? `${baseRouteLabel} connecting…`
      : baseRouteLabel;

  const fallbackTranslator = (account) => account.translatorSettings || {
    enabled: platform === 'telegram' || platform === 'whatsapp',
    autoTranslate: true,
    outgoingLanguage: translatorDefaults.outgoingLanguage,
    incomingLanguage: translatorDefaults.incomingLanguage,
  };

  const persistTranslator = (account, next) => {
    setTranslatorSettings(account.accountId, next);
    try {
      window.multix?.accounts?.translatorSet(account.accountId, next);
    } catch (err) {
      console.error('[renderer] translator update failed:', err);
    }
  };

  const handleNote = (account, note) => {
    setNote(account.accountId, note);
    try {
      window.multix?.accounts?.note(account.accountId, note);
    } catch (err) {
      console.error('[renderer] note save failed:', err);
    }
  };

  return (
    <div
      className={cn(
        'relative z-20 flex-shrink-0 overflow-hidden border-r border-line bg-panel transition-[width] duration-150 ease-standard',
        collapsed ? 'w-0' : 'w-[272px]'
      )}
    >
      <div className="flex h-full w-[272px] flex-col">
        <div className="border-b border-line px-3 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-subtle">
              <PlatformIcon platform={platform} size={16} className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-[13px] font-semibold leading-5 text-ink">{p?.label || platform}</h2>
              <p className="text-[10px] font-medium leading-4 text-ink-muted">Isolated accounts</p>
            </div>
            <Badge variant={isPro ? 'pro' : 'neutral'} size="xs" className="tnum">{limitLabel}</Badge>
            <IconButton
              icon={ChevronLeft}
              label="Collapse account panel"
              size="sm"
              onClick={() => setSubPanelCollapsed(true)}
              tooltip={false}
              title="Collapse panel"
            />
          </div>

          <div className="mt-3 flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              icon={canAdd ? Plus : Lock}
              className="flex-1"
              onClick={onAdd}
            >
              Add account
            </Button>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-muted"
              title={canAdd ? 'Add a new isolated account' : 'Platform account limit reached — upgrade to Pro'}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {accounts.length === 0 ? (
            <EmptyState
              icon={(props) => <PlatformIcon platform={platform} size={20} {...props} />}
              title={`No ${p?.label || platform} accounts yet`}
              description="Each account runs in its own isolated session partition."
              action={(
                <Button variant="primary" size="sm" icon={Plus} onClick={onAdd}>
                  Add {p?.label || platform} account
                </Button>
              )}
            />
          ) : (
            <div className="space-y-1.5">
              {sortedAccounts.map((account) => (
                <AccountCard
                  key={account.accountId}
                  account={account}
                  isPro={isPro}
                  locked={lockedIds.has(account.accountId)}
                  platform={platform}
                  active={activeAccountId === account.accountId}
                  status={statusByAccount[account.accountId] || 'idle'}
                  unread={unreadByAccount[account.accountId] || 0}
                  onSelect={onSelectAccount}
                  onDelete={(target) => openModal('deleteConfirm', {
                    accountId: target.accountId,
                    accountName: target.accountName,
                    platform: target.platform,
                    partitionName: target.partitionName,
                  })}
                  onNoteChange={(note) => handleNote(account, note)}
                  onTranslatorChange={(enabled) => persistTranslator(account, { ...fallbackTranslator(account), enabled })}
                  onOutgoingChange={(value) => persistTranslator(account, { ...fallbackTranslator(account), outgoingLanguage: value })}
                  onIncomingChange={(value) => persistTranslator(account, { ...fallbackTranslator(account), incomingLanguage: value })}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 border-t border-line px-3 py-2 text-[10px] font-medium text-ink-muted">
          {networkMode === 'access_key'
            ? <KeyRound className="h-3 w-3 text-success-strong" aria-hidden="true" />
            : <ShieldCheck className="h-3 w-3 text-success-strong" aria-hidden="true" />}
          Isolated sessions
          <span className="ml-auto inline-flex items-center gap-1 text-ink-muted">
            <span
              className={cn(
                'h-1 w-1 rounded-full',
                !routed
                  ? 'bg-ink-muted'
                  : routePending
                    ? 'bg-warning'
                    : routeUnavailable
                      ? 'bg-danger'
                      : 'bg-success'
              )}
              aria-hidden="true"
            />
            {routeFooterLabel}
          </span>
        </div>
      </div>
    </div>
  );
}
