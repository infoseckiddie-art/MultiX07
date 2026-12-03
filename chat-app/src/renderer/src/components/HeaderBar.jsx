/* =============================================================
   renderer/components/HeaderBar.jsx
   Slim workspace header: breadcrumb, plan, Tor, theme, AI drawer.
============================================================= */

import {
  PanelLeftClose, PanelLeftOpen, Sparkles, Settings as SettingsIcon,
  Sun, Moon, Monitor, Crown, WifiOff,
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

export default function HeaderBar({ view, setView, isPro, user }) {
  const { drawerOpen, toggleDrawer, subPanelCollapsed, setSubPanelCollapsed, theme, cycleTheme } = useUiStore();
  const offline = useAuthStore((state) => state.offline);
  const tor = useSystemStore((state) => state.tor);
  const network = useSystemStore((state) => state.network);
  const isPlatform = PLATFORM_VIEWS.includes(view);
  const platform = isPlatform ? PLATFORMS[view] : null;
  const expired = isExpiredUser(user);
  const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun;

  const titles = {
    dashboard: 'Dashboard',
    profile: 'Profile',
    settings: 'Settings',
  };

  const netMode = network?.mode || 'system';
  const keyStatus = network?.key?.singBoxStatus || 'stopped';
  const torRunning = netMode === 'tor' && (tor.connected || tor.status === 'running');
  const keyRunning = netMode === 'key' && keyStatus === 'running';
  const proxyRunning = netMode === 'custom';
  const connected = torRunning || keyRunning || proxyRunning;
  const connecting = !connected && (tor.status === 'starting' || keyStatus === 'starting');
  const netTone = connecting ? 'warning' : connected ? 'success' : 'muted';
  const netLabel = connecting
    ? 'Connecting…'
    : connected
      ? (netMode === 'tor' ? 'Tor Active' : netMode === 'key' ? 'Key VPN Active' : 'Proxy Active')
      : 'Direct';
  const netIp = netMode === 'tor' && tor.ip && tor.ip !== '—' ? tor.ip : network?.exitIp;
  const netTitle = connected
    ? `${netLabel}${netIp ? ` · ${netIp}` : ''}`
    : connecting
      ? 'Connecting…'
      : 'Off (Direct). Open network settings.';
  const openNetworkSettings = () => {
    setView('settings');
    window.setTimeout(() => {
      document.getElementById('network-vpn-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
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

        <Tooltip label={netTitle} side="bottom">
          <button
            type="button"
            onClick={openNetworkSettings}
            className="mx-focus-ring inline-flex h-7 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-secondary transition-colors duration-150 ease-standard hover:border-line-strong hover:text-ink"
            aria-label={`${netLabel}. Open network settings.`}
          >
            <StatusDot tone={netTone} pulse={connecting} />
            <span>{netLabel}</span>
            {connected && netIp ? <span className="hidden font-mono text-[10px] tabular-nums text-ink-muted sm:inline">{netIp}</span> : null}
          </button>
        </Tooltip>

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
