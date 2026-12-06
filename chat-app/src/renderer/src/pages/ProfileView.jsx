/* =============================================================
   renderer/pages/ProfileView.jsx
   Profile, subscription and session details.
============================================================= */

import { useState } from 'react';
import {
  CalendarDays, Check, Copy, Crown, HardDrive, KeyRound, Layers,
  LogOut, Mail, ShieldCheck, UserRound, WifiOff,
} from 'lucide-react';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { daysRemaining, isProUser, isExpiredUser, accountLimit, platformAccountCount } from '@renderer/utils/plan';
import { PLATFORM_IDS } from '@renderer/config/platforms';
import SectionCard from '@renderer/components/ui/SectionCard';
import Badge from '@renderer/components/ui/Badge';
import Button from '@renderer/components/ui/Button';
import Progress from '@renderer/components/ui/Progress';
import Avatar from '@renderer/components/ui/Avatar';
import StatusDot from '@renderer/components/ui/StatusDot';

function formatDate(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return '—';
  }
}

function DetailRow({ icon: Icon, label, children, mono = false }) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-line py-2.5 last:border-b-0">
      <span className="flex items-center gap-2 text-xs font-medium text-ink-muted">
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
        {label}
      </span>
      <span className={`min-w-0 truncate text-right text-xs font-medium text-ink ${mono ? 'font-mono tabular-nums' : ''}`}>{children}</span>
    </div>
  );
}

export default function ProfileView({ user }) {
  const { user: storeUser, deviceId, offline } = useAuthStore();
  const openModal = useUiStore((state) => state.openModal);
  const [copied, setCopied] = useState('');
  const accounts = useAccountsStore((state) => state.accounts);

  const profile = user || storeUser || {};
  const pro = isProUser(profile);
  const expired = isExpiredUser(profile);
  const max = accountLimit(profile);
  const remaining = daysRemaining(profile.subscriptionExpiresAt);
  const peakPerPlatform = PLATFORM_IDS.reduce(
    (peak, platformId) => Math.max(peak, platformAccountCount(accounts, platformId)),
    0
  );
  const usage = max === 0 ? 100 : Math.min(100, Math.round((peakPerPlatform / max) * 100));

  const copy = async (key, value) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      window.setTimeout(() => setCopied(''), 1600);
    } catch (err) {
      console.error('[profile] clipboard failed:', err);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 p-5 lg:p-6">
        <div className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-card sm:flex-row sm:items-center">
          <Avatar name={profile.username || 'MultiX'} size="xl" ring={pro} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold tracking-tight text-ink">{profile.username || 'MultiX user'}</h1>
              <Badge variant={expired ? 'danger' : pro ? 'pro' : 'neutral'} icon={pro ? Crown : undefined}>
                {expired ? 'Expired' : pro ? 'Pro' : 'Basic'}
              </Badge>
              {offline ? <Badge variant="warning" icon={WifiOff}>Offline</Badge> : null}
            </div>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted">
              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
              {profile.email || 'No email on file'}
            </p>
          </div>
          <Button variant="secondary" size="sm" icon={LogOut} onClick={() => openModal('logoutConfirm')} className="sm:ml-auto">
            Sign out
          </Button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <SectionCard title="Subscription" description="Plan state synced with your MultiX web account." icon={Crown}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-lg font-semibold leading-7 text-ink">{profile.planTitle || profile.subscriptionPlan || 'Basic'}</p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {expired
                    ? 'Your plan has expired'
                    : remaining === null
                      ? 'No expiry date'
                      : `${remaining} day${remaining === 1 ? '' : 's'} remaining`}
                </p>
              </div>
              <StatusDot tone={expired ? 'danger' : pro ? 'success' : 'accent'} pulse={false} />
            </div>
            <div className="mt-4">
              <div className="mb-1.5 flex items-center justify-between text-[10px] font-medium text-ink-muted">
                <span>Account usage (per platform)</span>
                <span className="tabular-nums">{accounts.length} total{max === 0 ? ' / ∞' : ` · ${max} per platform`}</span>
              </div>
              <Progress value={usage} tone={expired ? 'danger' : usage >= 100 ? 'warning' : 'accent'} />
            </div>
            <div className="mt-4">
              <DetailRow icon={CalendarDays} label="Expires">{formatDate(profile.subscriptionExpiresAt)}</DetailRow>
              <DetailRow icon={Layers} label="Account limit" mono>{max === 0 ? 'Unlimited (Pro)' : `${max} per platform`}</DetailRow>
              <DetailRow icon={ShieldCheck} label="Device slots" mono>1</DetailRow>
            </div>
          </SectionCard>

          <SectionCard title="Identity" description="Invitation and device identifiers." icon={UserRound}>
            <DetailRow icon={UserRound} label="Username">{profile.username || '—'}</DetailRow>
            <DetailRow icon={Mail} label="Email">{profile.email || '—'}</DetailRow>
            <DetailRow icon={KeyRound} label="Invitation code" mono>
              <span className="inline-flex items-center gap-1.5">
                {profile.inviteCode || '—'}
                {profile.inviteCode ? (
                  <button
                    type="button"
                    onClick={() => copy('invite', profile.inviteCode)}
                    className="mx-focus-ring rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                    aria-label="Copy invitation code"
                  >
                    {copied === 'invite' ? <Check className="h-3 w-3 text-success-strong" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                  </button>
                ) : null}
              </span>
            </DetailRow>
            <DetailRow icon={HardDrive} label="Device ID" mono>
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className="max-w-[170px] truncate">{deviceId || '—'}</span>
                {deviceId ? (
                  <button
                    type="button"
                    onClick={() => copy('device', deviceId)}
                    className="mx-focus-ring rounded p-1 text-ink-muted hover:bg-subtle hover:text-ink"
                    aria-label="Copy device ID"
                  >
                    {copied === 'device' ? <Check className="h-3 w-3 text-success-strong" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
                  </button>
                ) : null}
              </span>
            </DetailRow>
          </SectionCard>
        </div>

        <SectionCard title="Session" description="This desktop is bound to a single device slot." icon={ShieldCheck}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-ink-secondary">
              {offline
                ? 'Showing cached profile data. The server is currently unreachable; the app will retry automatically.'
                : 'Live profile from the MultiX desktop API. Signing out clears the encrypted local session.'}
            </p>
            <Button variant="danger" size="sm" icon={LogOut} onClick={() => openModal('logoutConfirm')} className="shrink-0">
              Sign out
            </Button>
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
