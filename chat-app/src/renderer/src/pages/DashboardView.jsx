/* =============================================================
   renderer/pages/DashboardView.jsx
   Scannable workspace overview: plan, usage, Tor, quick add,
   announcements, channels and release notes.
============================================================= */

import { useEffect, useRef, useState } from 'react';
import {
  Activity, ArrowUpRight, CalendarDays, Code2, Crown, Globe2, Layers,
  Lock, Megaphone, Plus, Radio, RefreshCw, ShieldCheck, Sparkles, Store,
} from 'lucide-react';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { PLATFORMS, PLATFORM_IDS } from '@renderer/config/platforms';
import PlatformIcon from '@renderer/components/ui/PlatformIcon';
import {
  accountLimit, canAddAccount, daysRemaining, isExpiredUser, platformAccountCount,
} from '@renderer/utils/plan';
import SectionCard from '@renderer/components/ui/SectionCard';
import Badge from '@renderer/components/ui/Badge';
import Button from '@renderer/components/ui/Button';
import Progress from '@renderer/components/ui/Progress';
import StatusDot from '@renderer/components/ui/StatusDot';
import Spinner from '@renderer/components/ui/Spinner';
import { cn } from '@renderer/utils/cn';

const CHANNELS = [
  { title: 'Official Channel', description: 'Trading, shopping platforms and software updates.', href: 'https://t.me/cmdevzone' },
  { title: 'PIC & Resource', description: 'Daily activity and reference media.', href: 'https://t.me/chat4topic' },
];

const RELEASE_NOTES = [
  'Electron + React + Tailwind rebuild, cross-platform',
  'Invitation-code activation with Bearer JWT sessions',
  '8 isolated platforms with per-partition sessions',
  'Live 14-language translator for every account',
  'Tor proxy routing for proxy platforms',
  'Dashboard promotions and platform-aware updates',
];

function openExternal(url) {
  if (!url) return;
  try {
    window.multix?.system?.openExternal(url);
  } catch (err) {
    console.error('[renderer] openExternal failed:', err);
  }
}

export default function DashboardView({ user, accounts, onQuickAdd, isPro }) {
  const setUpdateBanner = useUiStore((state) => state.setUpdateBanner);
  const appInfo = useSystemStore((state) => state.appInfo);
  const loadAppInfo = useSystemStore((state) => state.loadAppInfo);
  const tor = useSystemStore((state) => state.tor);
  const checkTor = useSystemStore((state) => state.checkTor);
  const [ads, setAds] = useState([]);
  const [adsLoading, setAdsLoading] = useState(true);
  const updateChecked = useRef(false);

  const max = accountLimit(user);
  const total = accounts.length;
  const remaining = daysRemaining(user?.subscriptionExpiresAt);
  const expired = isExpiredUser(user);
  const planName = user?.planTitle || user?.subscriptionPlan || 'Basic';
  const peakPerPlatform = PLATFORM_IDS.reduce(
    (peak, platformId) => Math.max(peak, platformAccountCount(accounts, platformId)),
    0
  );
  const anyPlatformFull = max !== 0 && PLATFORM_IDS.some(
    (platformId) => platformAccountCount(accounts, platformId) >= max
  );
  const usage = max === 0 ? 100 : Math.min(100, Math.round((peakPerPlatform / max) * 100));
  const torTone = tor.connected ? 'success' : tor.checking ? 'warning' : tor.available === false ? 'danger' : 'muted';
  const torLabel = tor.connected ? 'Connected' : tor.checking ? 'Checking…' : tor.available === false ? 'Unavailable' : 'Disconnected';

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setAdsLoading(true);
      try {
        const res = await window.multix?.system?.getActiveAds();
        if (!cancelled && res && res.success) setAds(res.data.ads || []);
      } catch {
        if (!cancelled) setAds([]);
      } finally {
        if (!cancelled) setAdsLoading(false);
      }
    };
    load();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (updateChecked.current) return undefined;
    let cancelled = false;
    const check = async () => {
      const info = await loadAppInfo();
      if (cancelled || updateChecked.current) return;
      updateChecked.current = true;
      const platformMap = { win32: 'windows', darwin: 'macos', linux: 'linux' };
      try {
        const res = await window.multix?.system?.checkUpdates({
          platform: platformMap[info?.platform] || 'windows',
          currentVersion: info?.version || '2.0.0',
        });
        if (!cancelled && res && res.success && res.data && res.data.updateAvailable) {
          const update = res.data;
          setUpdateBanner({
            show: true,
            version: update.latestVersion || '',
            url: update.downloadUrl || 'https://multix07.com',
            notes: update.changelog || 'A new MultiX update is available.',
            mandatory: Boolean(update.isMandatory),
          });
        }
      } catch {
        // Update checks are best-effort and must never block the dashboard.
      }
    };
    check();
    return () => { cancelled = true; };
  }, [loadAppInfo, setUpdateBanner]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl space-y-5 p-5 lg:p-6">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-ink-muted">Workspace overview</p>
            <h1 className="mt-0.5 text-xl font-bold tracking-tight text-ink">
              Welcome back{user?.username ? `, ${user.username}` : ''}
            </h1>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-medium text-ink-muted">
            <span className="font-mono tabular-nums">v{appInfo.version || '2.0.0'}</span>
            <span className="h-1 w-1 rounded-full bg-line-strong" aria-hidden="true" />
            <span>{total} connected · {max === 0 ? 'Unlimited per platform' : `${max} per platform`}</span>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <SectionCard bodyClassName="p-4" title="Active plan" icon={Crown}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold leading-7 text-ink">{planName}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted">
                  <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                  {expired
                    ? 'Subscription expired'
                    : remaining === null
                      ? 'No expiry date'
                      : `${remaining} day${remaining === 1 ? '' : 's'} remaining`}
                </p>
              </div>
              <Badge variant={expired ? 'danger' : isPro ? 'pro' : 'neutral'} icon={isPro ? Crown : undefined}>
                {expired ? 'Expired' : isPro ? 'Pro' : 'Basic'}
              </Badge>
            </div>
          </SectionCard>

          <SectionCard bodyClassName="p-4" title="Connected accounts" icon={Layers}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold leading-7 tabular-nums text-ink">
                  {total} <span className="text-sm font-medium text-ink-muted">total</span>
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {max === 0 ? 'Unlimited on Pro' : `Up to ${max} accounts per platform`}
                </p>
              </div>
              <Badge variant={anyPlatformFull ? 'warning' : 'accent'} size="xs" className="shrink-0">
                {anyPlatformFull ? 'Platform full' : 'Slots open'}
              </Badge>
            </div>
            <Progress value={usage} tone={usage >= 100 ? 'warning' : 'accent'} className="mt-3" />
          </SectionCard>

          <SectionCard bodyClassName="p-4" title="Tor proxy" icon={ShieldCheck}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold leading-6 text-ink">
                  <StatusDot tone={torTone} pulse={tor.checking} />
                  {torLabel}
                </p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-muted">{tor.ip === '--' ? 'Exit IP unavailable' : tor.ip}</p>
              </div>
              <Button
                variant="ghost"
                size="xs"
                icon={tor.checking ? undefined : RefreshCw}
                onClick={checkTor}
                disabled={tor.checking}
                aria-label="Recheck Tor connection"
                className="shrink-0"
              >
                {tor.checking ? <Spinner size="xs" /> : 'Recheck'}
              </Button>
            </div>
          </SectionCard>
        </div>

        <SectionCard
          title="Quick add"
          description="Create a new isolated session in one click."
          icon={Sparkles}
          bodyClassName="p-3"
        >
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PLATFORM_IDS.map((platformId) => {
              const platform = PLATFORMS[platformId];
              const count = platformAccountCount(accounts, platformId);
              const canAddPlatform = canAddAccount(user, accounts, platformId);
              return (
                <button
                  key={platformId}
                  type="button"
                  onClick={() => onQuickAdd?.(platformId)}
                  className="mx-focus-ring group flex items-center gap-2 rounded-lg border border-line bg-panel/60 px-2.5 py-2 text-left transition-colors duration-150 ease-standard hover:border-line-strong hover:bg-subtle"
                  aria-label={`Add ${platform.label} account`}
                >
                  <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md bg-subtle">
                    <PlatformIcon platform={platformId} size={14} className="h-3.5 w-3.5" aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11px] font-semibold text-ink">{platform.label}</span>
                    <span className="block text-[10px] tabular-nums text-ink-muted">
                      {count} / {max === 0 ? '∞' : max} connected
                    </span>
                  </span>
                  {canAddPlatform ? <Plus className="h-3.5 w-3.5 flex-shrink-0 text-ink-muted group-hover:text-accent-strong" aria-hidden="true" /> : <Lock className="h-3 w-3 flex-shrink-0 text-ink-muted" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </SectionCard>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Announcements & promotions" description="Official updates from the MultiX team." icon={Store}>
            {adsLoading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-xs text-ink-muted"><Spinner size="sm" /> Loading announcements…</div>
            ) : ads.length > 0 ? (
              <div className="max-h-[300px] space-y-2.5 overflow-y-auto pr-1">
                {ads.map((ad, index) => (
                  <article key={`${ad.title || 'promotion'}-${index}`} className="rounded-lg border border-line bg-panel/60 p-3">
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent-strong">
                        <Megaphone className="h-3 w-3" aria-hidden="true" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[12px] font-semibold leading-5 text-ink">{ad.title || 'Promotion'}</h3>
                        {ad.description ? <p className="mt-1 whitespace-pre-line text-xs leading-5 text-ink-secondary">{ad.description}</p> : null}
                        {ad.contactLink ? (
                          <button
                            type="button"
                            onClick={() => openExternal(ad.contactLink)}
                            className="mx-focus-ring mt-2 inline-flex items-center gap-1 rounded text-[11px] font-semibold text-accent-strong hover:text-accent-hover"
                          >
                            Contact <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <Megaphone className="mb-2 h-5 w-5 text-ink-muted" aria-hidden="true" />
                <p className="text-xs font-medium text-ink-secondary">No active promotions</p>
                <p className="mt-0.5 text-[11px] text-ink-muted">New announcements will appear here.</p>
              </div>
            )}
          </SectionCard>

          <SectionCard title="Channel lists" description="Follow official MultiX channels." icon={Radio}>
            <div className="space-y-2.5">
              {CHANNELS.map((channel) => (
                <div key={channel.title} className="flex items-center justify-between gap-3 rounded-lg border border-line bg-panel/60 p-3">
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold text-ink">{channel.title}</p>
                    <p className="mt-0.5 text-[11px] leading-5 text-ink-muted">{channel.description}</p>
                  </div>
                  <Button variant="ghost" size="xs" iconRight={ArrowUpRight} onClick={() => openExternal(channel.href)} className="shrink-0">
                    Join
                  </Button>
                </div>
              ))}
            </div>
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-line bg-subtle/60 px-3 py-2 text-[11px] text-ink-muted">
              <Activity className="h-3.5 w-3.5 text-success-strong" aria-hidden="true" />
              Live translator and Tor routing stay active in the background.
            </div>
          </SectionCard>
        </div>

        <SectionCard title="What's new in MultiX" description={`Release notes for v${appInfo.version || '2.0.0'}`} icon={Code2}>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {RELEASE_NOTES.map((note) => (
              <div key={note} className="flex items-start gap-2 rounded-lg border border-line bg-panel/50 px-3 py-2">
                <span className="mt-1.5 h-1 w-1 flex-shrink-0 rounded-full bg-accent" aria-hidden="true" />
                <span className="text-[11px] leading-5 text-ink-secondary">{note}</span>
              </div>
            ))}
          </div>
        </SectionCard>

        <div className="flex items-center justify-between px-1 pb-1 text-[10px] font-medium text-ink-muted">
          <span>MultiX · Manage all your accounts in one place</span>
          <span className="inline-flex items-center gap-1.5">
            <Globe2 className="h-3 w-3" aria-hidden="true" />
            <span className="font-mono tabular-nums">v{appInfo.version || '2.0.0'}</span>
          </span>
        </div>
      </div>
    </div>
  );
}
