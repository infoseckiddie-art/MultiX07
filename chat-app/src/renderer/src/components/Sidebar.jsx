/* =============================================================
   renderer/components/Sidebar.jsx
   Fixed platform rail: active pill, unread dots, bottom actions.
============================================================= */

import { useMemo } from 'react';
import {
  Download, LayoutDashboard, Settings, Sun, Moon, Monitor,
} from 'lucide-react';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { PLATFORMS, PLATFORM_IDS } from '@renderer/config/platforms';
import { cn } from '@renderer/utils/cn';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import Tooltip from '@renderer/components/ui/Tooltip';
import Avatar from '@renderer/components/ui/Avatar';
import Logo from '@renderer/components/Logo';

export default function Sidebar({ isPro, user }) {
  const { accounts, unreadByAccount } = useAccountsStore();
  const { view, setView, theme, resolvedTheme, cycleTheme } = useUiStore();
  const updateInfo = useSystemStore((state) => state.updateInfo);
  const updateBanner = useSystemStore((state) => state.updateBanner);
  const updatePending = updateInfo.hasUpdate && !updateBanner.show;

  const openUpdateSettings = () => {
    setView('settings');
    window.setTimeout(() => {
      document.getElementById('app-updates-settings')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const platformStats = useMemo(() => {
    const stats = {};
    accounts.forEach((account) => {
      const current = stats[account.platform] || { count: 0, unread: 0 };
      current.count += 1;
      current.unread += unreadByAccount[account.accountId] || 0;
      stats[account.platform] = current;
    });
    return stats;
  }, [accounts, unreadByAccount]);

  const themeLabel = theme === 'system' ? `System (${resolvedTheme})` : theme === 'dark' ? 'Dark' : 'Light';
  const ThemeIcon = theme === 'system' ? Monitor : theme === 'dark' ? Moon : Sun;

  const railButton = 'relative mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted transition-colors duration-150 ease-standard hover:bg-subtle hover:text-ink mx-focus-ring';

  return (
    <aside className="relative z-30 flex w-[60px] flex-shrink-0 flex-col border-r border-line bg-app">
      <div className="flex h-[52px] items-center justify-center border-b border-line">
        <Tooltip label="MultiX workspace" side="right">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            className="mx-focus-ring rounded-xl transition-transform duration-150 ease-standard hover:scale-[1.03] active:scale-95"
            aria-label="Go to dashboard"
          >
            <Logo size="sm" showText={false} />
          </button>
        </Tooltip>
      </div>

      <nav className="no-scrollbar flex flex-1 flex-col items-center gap-1 overflow-visible px-2 py-2" aria-label="Platforms">
        <Tooltip label="Dashboard" side="right">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            aria-current={view === 'dashboard' ? 'page' : undefined}
            className={cn(railButton, view === 'dashboard' && 'bg-accent-soft text-accent-strong')}
          >
            {view === 'dashboard' ? <span className="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" /> : null}
            <LayoutDashboard className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        </Tooltip>

        <div className="my-1 h-px w-7 bg-line" aria-hidden="true" />

        {PLATFORM_IDS.map((platformId) => {
          const platform = PLATFORMS[platformId];
          const stats = platformStats[platformId] || { count: 0, unread: 0 };
          const active = view === platformId;
          const label = `${platform.label} · ${stats.count} ${stats.count === 1 ? 'account' : 'accounts'}${stats.unread ? ` · ${stats.unread} unread` : ''}`;
          return (
            <Tooltip key={platformId} label={label} side="right">
              <button
                type="button"
                onClick={() => setView(platformId)}
                aria-current={active ? 'page' : undefined}
                aria-label={label}
                className={cn(railButton, active && 'bg-accent-soft text-accent-strong')}
              >
                {active ? <span className="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" /> : null}
                <PlatformIcon platform={platformId} size={17} className={cn(active ? 'opacity-100' : 'opacity-70')} aria-hidden="true" />
                {stats.unread > 0 ? (
                  <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-danger ring-2 ring-app" aria-hidden="true" />
                ) : null}
                {stats.count > 0 ? (
                  <span className={cn('absolute bottom-1 right-1 flex h-3 min-w-[12px] items-center justify-center rounded-full px-0.5 text-[8px] font-bold tabular-nums', active ? 'bg-accent text-white' : 'bg-subtle text-ink-muted')}>
                    {stats.count}
                  </span>
                ) : null}
              </button>
            </Tooltip>
          );
        })}
      </nav>

      <div className="flex flex-col items-center gap-1 border-t border-line px-2 py-2">
        {updatePending ? (
          <Tooltip label={`Update v${updateInfo.latestVersion} available`} side="right">
            <button
              type="button"
              onClick={openUpdateSettings}
              className={cn(railButton, 'text-accent-strong')}
              aria-label={`Update v${updateInfo.latestVersion} available. Open App Updates settings.`}
            >
              <Download className="h-[17px] w-[17px]" aria-hidden="true" />
              <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-app" aria-hidden="true" />
            </button>
          </Tooltip>
        ) : null}
        <Tooltip label={`Theme: ${themeLabel}`} side="right">
          <button type="button" onClick={cycleTheme} className={railButton} aria-label={`Change theme. Current: ${themeLabel}`}>
            <ThemeIcon className="h-[17px] w-[17px]" aria-hidden="true" />
          </button>
        </Tooltip>
        <Tooltip label="Settings" side="right">
          <button
            type="button"
            onClick={() => setView('settings')}
            aria-current={view === 'settings' ? 'page' : undefined}
            className={cn(railButton, view === 'settings' && 'bg-accent-soft text-accent-strong')}
            aria-label="Settings"
          >
            {view === 'settings' ? <span className="absolute -left-2 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-accent" /> : null}
            <Settings className="h-[17px] w-[17px]" aria-hidden="true" />
            {updatePending ? (
              <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-accent ring-2 ring-app" aria-hidden="true" />
            ) : null}
          </button>
        </Tooltip>
        <Tooltip label={`${user?.username || 'Profile'}${isPro ? ' · Pro' : ''}`} side="right">
          <button
            type="button"
            onClick={() => setView('profile')}
            aria-current={view === 'profile' ? 'page' : undefined}
            aria-label="Open profile"
            className={cn('relative mt-0.5 rounded-full transition-transform duration-150 ease-standard hover:scale-105 active:scale-95 mx-focus-ring', view === 'profile' && 'ring-2 ring-accent ring-offset-2 ring-offset-app')}
          >
            <Avatar name={user?.username || 'MultiX'} size="md" ring={isPro} />
            {isPro ? <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-app bg-pro" aria-hidden="true" /> : null}
          </button>
        </Tooltip>
      </div>
    </aside>
  );
}
