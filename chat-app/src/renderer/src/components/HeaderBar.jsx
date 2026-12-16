/* =============================================================
   renderer/components/HeaderBar.jsx
   Slim workspace header: breadcrumb, plan, route pill + 5-mode
   popover, theme, AI drawer.
 ============================================================= */

import { useEffect, useRef, useState } from 'react';
import {
  PanelLeftClose, PanelLeftOpen, Sparkles, Settings as SettingsIcon,
  Sun, Moon, Monitor, Crown, WifiOff, Globe2, ShieldCheck, Lock, Check, RotateCw, KeyRound,
} from 'lucide-react';
import { useUiStore } from '@renderer/store/useUiStore';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { PLATFORMS } from '@renderer/config/platforms';
import { isExpiredUser } from '@renderer/utils/plan';
import IconButton from '@renderer/components/ui/IconButton';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import Badge from '@renderer/components/ui/Badge';
import StatusDot from '@renderer/components/ui/StatusDot';
import Tooltip from '@renderer/components/ui/Tooltip';
import { cn } from '@renderer/utils/cn';

const PLATFORM_VIEWS = Object.keys(PLATFORMS);

const MODE_OPTIONS = [
  { value: 'direct', label: 'Direct', icon: Globe2 },
  { value: 'multix_vpn', label: 'MultiX VPN', icon: Crown, pro: true },
  { value: 'access_key', label: 'Access Key', icon: KeyRound },
  { value: 'tor', label: 'Tor', icon: ShieldCheck },
  { value: 'custom', label: 'Custom Proxy', icon: Lock },
];

export default function HeaderBar({ view, setView, isPro, user }) {
  const {
    drawerOpen, toggleDrawer, subPanelCollapsed, setSubPanelCollapsed,
    theme, cycleTheme, openModal,
  } = useUiStore();
  const offline = useAuthStore((state) => state.offline);
  const tor = useSystemStore((state) => state.tor);
  const network = useSystemStore((state) => state.network);
  const setMode = useSystemStore((state) => state.setMode);
  const reconnect = useSystemStore((state) => state.reconnect);
  const [menuOpen, setMenuOpen] = useState(false);
  const [busyMode, setBusyMode] = useState(null);
  const menuRef = useRef(null);

  const isPlatform = PLATFORM_VIEWS.includes(view);
  const platform = isPlatform ? PLATFORMS[view] : null;
  const expired = isExpiredUser(user);
  const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun;

  const titles = {
    dashboard: 'Dashboard',
    profile: 'Profile',
    settings: 'Settings',
  };

  const netMode = network?.mode || 'direct';
  const warp = network?.warp || {};
  const keyStatus = network?.key?.singBoxStatus || 'stopped';
  const warpConnected = netMode === 'multix_vpn' && warp.status === 'connected';
  const keyRunning = netMode === 'access_key' && keyStatus === 'running';
  const torRunning = netMode === 'tor' && (tor.connected || tor.status === 'running');
  const customRunning = netMode === 'custom';
  const connected = warpConnected || keyRunning || torRunning || customRunning;
  const connecting = (netMode === 'multix_vpn' && (warp.status === 'connecting' || warp.status === 'installing'))
    || (netMode === 'access_key' && keyStatus === 'starting')
    || (netMode === 'tor' && tor.status === 'starting');
  const netTone = connecting ? 'warning' : connected ? 'success' : netMode !== 'direct' ? 'danger' : 'muted';
  const netLabel = connecting
    ? 'Connecting…'
    : connected
      ? (netMode === 'multix_vpn' ? 'MultiX VPN' : netMode === 'access_key' ? 'Access Key' : netMode === 'tor' ? 'Tor' : 'Custom')
      : netMode !== 'direct'
        ? (netMode === 'access_key' ? 'Access Key' : netMode === 'multix_vpn' ? 'MultiX VPN' : netMode === 'tor' ? 'Tor' : 'Custom Proxy')
        : 'Direct';
  const netIp = network?.exitIp || (netMode === 'tor' && tor.ip && tor.ip !== '—' ? tor.ip : null);
  const netTitle = connected
    ? `${netLabel}${netIp ? ` · ${netIp}` : ''}`
    : connecting
      ? 'Connecting…'
      : netMode !== 'direct'
        ? `${netLabel} is not connected (fail-closed).`
        : 'Direct. Choose a route.';

  const openNetworkSettings = () => {
    setMenuOpen(false);
    setView('settings');
    window.setTimeout(() => {
      document.getElementById('network-vpn-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    };
    const onKey = (event) => { if (event.key === 'Escape') setMenuOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const chooseMode = async (mode) => {
    if (mode === 'multix_vpn' && !isPro) {
      setMenuOpen(false);
      openModal('vpnProRequired');
      return;
    }
    if (mode === 'custom' && !network?.custom) {
      openNetworkSettings();
      return;
    }
    if (mode === 'access_key' && !network?.key?.activeKeyId) {
      openNetworkSettings();
      return;
    }
    setBusyMode(mode);
    try {
      const result = await setMode(mode);
      if (result?.code === 'PRO_REQUIRED') {
        setMenuOpen(false);
        openModal('vpnProRequired');
      }
    } finally {
      setBusyMode(null);
    }
  };

  const handleReconnect = async (event) => {
    event.stopPropagation();
    if (!netMode || netMode === 'direct') return;
    setBusyMode(netMode);
    try {
      const result = await reconnect(netMode);
      if (result?.code === 'PRO_REQUIRED') openModal('vpnProRequired');
    } finally {
      setBusyMode(null);
    }
  };

  return (
    <header className="flex h-[52px] flex-shrink-0 items-center justify-between gap-3 border-b border-line bg-panel px-3">
      <div className="flex min-w-0 items-center gap-1.5">
        {isPlatform ? (
          <IconButton
            icon={subPanelCollapsed ? PanelLeftOpen : PanelLeftClose}
            label={subPanelCollapsed ? 'Expand account panel' : 'Collapse account panel'}
            onClick={() => setSubPanelCollapsed(!subPanelCollapsed)}
            tooltipSide="bottom"
            tooltip={false}
            title={subPanelCollapsed ? 'Expand account panel' : 'Collapse account panel'}
          />
        ) : null}
        <div className="flex min-w-0 items-center gap-2">
          {isPlatform ? (
            <>
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-subtle">
                <PlatformIcon platform={view} size={14} className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <span className="text-xs font-medium text-ink-muted">Workspace</span>
              <span className="text-xs text-ink-muted">/</span>
              <span className="truncate text-[13px] font-semibold text-ink">{platform.label}</span>
            </>
          ) : (
            <span className="truncate text-[13px] font-semibold text-ink">{titles[view] || 'MultiX'}</span>
          )}
        </div>
      </div>

      <div className="flex flex-shrink-0 items-center gap-1.5">
        {offline ? (
          <Badge variant="warning" size="sm" icon={WifiOff}>Offline</Badge>
        ) : null}

        <div className="relative" ref={menuRef}>
          <Tooltip label={netTitle} side="bottom">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              className="mx-focus-ring inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-secondary transition-colors duration-150 ease-standard hover:border-line-strong hover:text-ink"
              aria-label={`${netLabel}. Choose network mode.`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <StatusDot tone={netTone} pulse={connecting} />
              <span>{netLabel}</span>
              {connected && netIp ? <span className="hidden font-mono text-[10px] tabular-nums text-ink-muted sm:inline">{netIp}</span> : null}
            </button>
          </Tooltip>

          {menuOpen ? (
            <div
              role="menu"
              aria-label="Network mode"
              className="absolute right-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-lg"
            >
              {MODE_OPTIONS.map((option) => {
                const Icon = option.icon;
                const active = netMode === option.value;
                const locked = option.pro && !isPro;
                const busy = busyMode === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    disabled={Boolean(busyMode)}
                    onClick={() => chooseMode(option.value)}
                    className={cn(
                      'mx-focus-ring flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors disabled:opacity-60',
                      active ? 'bg-accent-soft text-ink' : 'text-ink-secondary hover:bg-subtle hover:text-ink'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1.5 text-xs font-medium">
                        {option.label}
                        {option.pro ? <Badge variant="pro" size="xs">Pro</Badge> : null}
                      </span>
                    </span>
                    {locked ? <Lock className="h-3.5 w-3.5 flex-shrink-0 text-ink-muted" aria-hidden="true" /> : null}
                    {active ? <Check className="h-3.5 w-3.5 flex-shrink-0 text-accent-strong" aria-hidden="true" /> : null}
                  </button>
                );
              })}
              {netMode !== 'direct' && !connected && !connecting ? (
                <button
                  type="button"
                  onClick={handleReconnect}
                  disabled={Boolean(busyMode)}
                  className="mx-focus-ring mt-1 flex w-full items-center gap-2 rounded-lg border border-line px-2.5 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-subtle hover:text-ink disabled:opacity-60"
                >
                  <RotateCw className={cn('h-3.5 w-3.5', busyMode === netMode && 'animate-spin')} aria-hidden="true" />
                  Reconnect {netLabel}
                </button>
              ) : null}
              <button
                type="button"
                onClick={openNetworkSettings}
                className="mx-focus-ring mt-1 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-[11px] font-medium text-ink-muted transition-colors hover:bg-subtle hover:text-ink"
              >
                Network settings
                <SettingsIcon className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          ) : null}
        </div>

        <Badge variant={expired ? 'danger' : isPro ? 'pro' : 'neutral'} size="sm" icon={isPro ? Crown : undefined}>
          {expired ? 'Expired' : isPro ? 'Pro' : 'Basic'}
        </Badge>

        <IconButton icon={ThemeIcon} label="Change theme" onClick={cycleTheme} tooltipSide="bottom" />

        {isPlatform ? (
          <IconButton
            icon={Sparkles}
            label={drawerOpen ? 'Close AI tools' : 'Open AI tools'}
            onClick={toggleDrawer}
            variant={drawerOpen ? 'accent' : 'ghost'}
            tooltipSide="bottom"
            className={cn(drawerOpen && 'text-accent-strong')}
          />
        ) : (
          <IconButton icon={SettingsIcon} label="Settings" onClick={() => setView('settings')} tooltipSide="bottom" />
        )}
      </div>
    </header>
  );
}
