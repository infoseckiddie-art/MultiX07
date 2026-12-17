/* =============================================================
   renderer/components/NetworkSettings.jsx
   Settings → Network & VPN.

   Five global routes: Direct, MultiX VPN (Pro), Access Key, Tor,
   Custom Proxy. Manual-only: selecting a tab never connects or
   disconnects anything. Per-account overrides are configured from
   the account cards.
   ============================================================= */

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Check, Crown, Globe2, KeyRound, Lock, Plug, Plus, RefreshCw,
  RotateCw, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { isProUser } from '@renderer/utils/plan';
import SectionCard from '@renderer/components/ui/SectionCard';
import Badge from '@renderer/components/ui/Badge';
import Button from '@renderer/components/ui/Button';
import StatusDot from '@renderer/components/ui/StatusDot';
import Spinner from '@renderer/components/ui/Spinner';
import { Input, Select } from '@renderer/components/ui/Field';
import { cn } from '@renderer/utils/cn';

const SINGBOX_GUIDE = 'sing-box could not be prepared. Check your internet connection and retry, or place the binary under resources/sing-box/<platform>-<arch>/ (or install `sing-box` in your PATH).';

const TABS = [
  { value: 'direct', label: 'Direct', icon: Globe2 },
  { value: 'multix_vpn', label: 'MultiX VPN', icon: Crown },
  { value: 'access_key', label: 'Access Key', icon: KeyRound },
  { value: 'tor', label: 'Tor', icon: ShieldCheck },
  { value: 'custom', label: 'Custom Proxy', icon: Lock },
];

const SCOPE_OPTIONS = [
  {
    value: 'proxy-platforms',
    title: 'Blocked Platforms Only',
    description: 'Facebook, Messenger, WhatsApp, Instagram',
  },
  {
    value: 'all',
    title: 'All Platforms',
    description: 'Routes all 8 workspace platforms',
  },
];

function ErrorNote({ children }) {
  if (!children) return null;
  return (
    <div className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2.5 text-[11px] leading-5 text-warning-strong">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </div>
  );
}

export default function NetworkSettings() {
  const tor = useSystemStore((s) => s.tor);
  const network = useSystemStore((s) => s.network);
  const toggleTor = useSystemStore((s) => s.toggleTor);
  const cancelTor = useSystemStore((s) => s.cancelTor);
  const restartTor = useSystemStore((s) => s.restartTor);
  const setMode = useSystemStore((s) => s.setMode);
  const cancelNetwork = useSystemStore((s) => s.cancelNetwork);
  const setRoutingScope = useSystemStore((s) => s.setRoutingScope);
  const reconnect = useSystemStore((s) => s.reconnect);
  const testConnection = useSystemStore((s) => s.testConnection);
  const loadNetworkState = useSystemStore((s) => s.loadNetworkState);
  const installMultiXVpn = useSystemStore((s) => s.installMultiXVpn);
  const loadKeyProfiles = useSystemStore((s) => s.loadKeyProfiles);
  const user = useAuthStore((s) => s.user);
  const openModal = useUiStore((s) => s.openModal);
  const isPro = isProUser(user) || Boolean(network.isPro);

  const [selectedTab, setSelectedTab] = useState('direct');
  const [errors, setErrors] = useState({ multix_vpn: null, access_key: null, tor: null, custom: null });
  const [custom, setCustom] = useState({ protocol: 'socks5', host: '', port: '', username: '', password: '' });
  const [customSaving, setCustomSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState(null);
  const [warpBusy, setWarpBusy] = useState(false);
  const [torBusy, setTorBusy] = useState(false);
  const [directBusy, setDirectBusy] = useState(false);
  const [keyInput, setKeyInput] = useState('');
  const [keyName, setKeyName] = useState('');
  const [showAddKey, setShowAddKey] = useState(false);
  const [keySaving, setKeySaving] = useState(false);
  const [keyBusy, setKeyBusy] = useState(false);
  const [profiles, setProfiles] = useState([]);

  const activeMode = network.mode || network.globalMode || 'direct';
  const warp = network.warp || {};
  const keyStatus = network.key?.singBoxStatus || 'stopped';
  const singBoxMissing = keyStatus === 'binary_missing';
  const warpConnected = warp.status === 'connected';
  const globalWarpConnected = activeMode === 'multix_vpn' && warp.status === 'connected';
  const warpConnecting = warp.status === 'connecting';
  const warpInstalling = warp.status === 'installing';
  const warpNotInstalled = warp.status === 'not_installed';
  const warpShowInstall = warpNotInstalled || warpInstalling || (warp.status === 'error' && warp.installed === false);
  const warpBusyState = warpInstalling || warpConnecting;
  const warpProgress = Math.max(0, Math.min(100, Number(warp.progress) || 0));
  const keyConnected = activeMode === 'access_key' && keyStatus === 'running';
  const keyConnecting = activeMode === 'access_key' && (keyStatus === 'starting' || keyBusy);
  const torConnected = activeMode === 'tor' && tor.status === 'running';
  const torConnecting = tor.status === 'starting';
  const torFailed = tor.status === 'failed' || tor.status === 'unavailable';
  const customConnected = activeMode === 'custom';
  const anyActive = activeMode !== 'direct';
  const connecting = (activeMode === 'multix_vpn' && warpBusyState) || keyConnecting || (activeMode === 'tor' && torConnecting);
  const bootstrapped = Math.max(0, Math.min(100, Number(tor.bootstrapped) || 0));

  const statusLabel = globalWarpConnected
    ? 'Connected'
    : keyConnected
      ? 'Connected'
      : torConnected
        ? 'Connected'
        : customConnected
          ? 'Connected'
          : null;
  const activeReady = Boolean(statusLabel);
  const activeLabel = activeMode === 'multix_vpn'
    ? 'MultiX VPN'
    : activeMode === 'access_key'
      ? 'Access Key'
      : activeMode === 'tor'
        ? 'Tor'
        : activeMode === 'custom'
          ? 'Custom Proxy'
          : 'Direct';
  const routeLabel = anyActive ? activeLabel : 'Direct';

  const liveIp = network.exitIp && network.exitIp !== '—' ? network.exitIp : null;
  const torIp = tor.ip && tor.ip !== '—' ? tor.ip : null;
  const displayedIp = liveIp || (torConnected ? torIp : null) || (checkResult?.success ? checkResult.exitIp : null) || '—';

  useEffect(() => { void loadNetworkState(); }, [loadNetworkState]);

  const refreshProfiles = useCallback(async () => {
    const list = await loadKeyProfiles();
    setProfiles(Array.isArray(list) ? list : []);
  }, [loadKeyProfiles]);

  useEffect(() => { void refreshProfiles(); }, [refreshProfiles]);

  useEffect(() => {
    setSelectedTab(activeMode);
  }, [activeMode]);

  useEffect(() => {
    if (!network.custom) return;
    setCustom((prev) => {
      if (prev.host) return prev;
      return {
        protocol: network.custom.protocol || 'socks5',
        host: network.custom.host || '',
        port: network.custom.port ? String(network.custom.port) : '',
        username: network.custom.username || '',
        password: '',
      };
    });
  }, [network.custom]);

  const clearErrors = () => setErrors({ multix_vpn: null, access_key: null, tor: null, custom: null });

  const selectTab = (value) => {
    setSelectedTab(value);
    clearErrors();
    setCheckResult(null);
  };

  const runCheck = async () => {
    if (checking) return;
    setChecking(true);
    setCheckResult(null);
    try {
      const result = await testConnection();
      setCheckResult(result);
    } catch (err) {
      setCheckResult({ success: false, error: err?.message || 'Check failed' });
    } finally {
      setChecking(false);
    }
  };

  const isCancelled = (result) =>
    Boolean(result && (result.cancelled || result.reason === 'cancelled' || result.code === 'CANCELLED'));

  const switchDirect = async () => {
    clearErrors();
    setCheckResult(null);
    setDirectBusy(true);
    void cancelNetwork();
    setWarpBusy(false);
    try {
      const result = await setMode('direct');
      if (result && result.success === false && !isCancelled(result)) {
        setErrors((prev) => ({ ...prev, custom: result.error || result.message || 'Could not switch to Direct.' }));
      }
    } finally {
      setDirectBusy(false);
    }
  };

  const installWarp = async () => {
    setErrors((prev) => ({ ...prev, multix_vpn: null }));
    setCheckResult(null);
    if (!isPro) {
      openModal('vpnProRequired');
      return;
    }
    setWarpBusy(true);
    try {
      const result = await installMultiXVpn();
      if (result?.code === 'PRO_REQUIRED') {
        openModal('vpnProRequired');
        return;
      }
      if (result?.success === false && !isCancelled(result)) {
        setErrors((prev) => ({
          ...prev,
          multix_vpn: result?.error || result?.message || 'Unable to set up MultiX VPN right now. Please check your internet connection and try again.',
        }));
      }
    } catch {
      setErrors((prev) => ({
        ...prev,
        multix_vpn: 'Unable to set up MultiX VPN right now. Please check your internet connection and try again.',
      }));
    } finally {
      setWarpBusy(false);
    }
  };

  const connectWarp = async () => {
    setErrors((prev) => ({ ...prev, multix_vpn: null }));
    setCheckResult(null);
    if (!isPro) {
      openModal('vpnProRequired');
      return;
    }
    setWarpBusy(true);
    try {
      const result = await setMode('multix_vpn');
      if (result?.code === 'PRO_REQUIRED') {
        openModal('vpnProRequired');
        return;
      }
      if (!result?.success && !isCancelled(result)) {
        setErrors((prev) => ({ ...prev, multix_vpn: result?.error || result?.message || 'Unable to set up MultiX VPN right now. Please check your connection and try again.' }));
      }
    } finally {
      setWarpBusy(false);
    }
  };

  const disconnectWarp = async () => {
    setErrors((prev) => ({ ...prev, multix_vpn: null }));
    await switchDirect();
  };

  const cancelWarp = async () => {
    setErrors((prev) => ({ ...prev, multix_vpn: null }));
    setCheckResult(null);
    setWarpBusy(false);
    void cancelNetwork();
    await setMode('direct');
  };

  const handleWarpReconnect = async () => {
    setErrors((prev) => ({ ...prev, multix_vpn: null }));
    setWarpBusy(true);
    try {
      const result = await reconnect('multix_vpn');
      if (result?.code === 'PRO_REQUIRED') {
        openModal('vpnProRequired');
        return;
      }
      if (!result?.success && !isCancelled(result)) {
        setErrors((prev) => ({ ...prev, multix_vpn: result?.error || result?.message || 'MultiX VPN could not reconnect.' }));
      }
    } finally {
      setWarpBusy(false);
    }
  };

  /* ---------------- Access Key ---------------- */
  const saveKey = async () => {
    setErrors((prev) => ({ ...prev, access_key: null }));
    const uri = keyInput.trim();
    if (!uri) {
      setErrors((prev) => ({ ...prev, access_key: 'Paste an ss://, vless://, vmess://, or trojan:// key.' }));
      return;
    }
    const api = window.multix?.network;
    try {
      const parsed = await api?.keysParse?.(uri);
      if (parsed && !parsed.success) {
        setErrors((prev) => ({ ...prev, access_key: parsed.error || 'Invalid access key.' }));
        return;
      }
    } catch (err) {
      setErrors((prev) => ({ ...prev, access_key: err?.message || 'Invalid access key.' }));
      return;
    }

    setKeySaving(true);
    try {
      const result = await api?.keysSave?.(keyName.trim() || 'Access key', uri);
      if (result && !result.success) {
        setErrors((prev) => ({ ...prev, access_key: result.error || 'Could not save the key.' }));
        return;
      }
      if (result?.profile?.id) await api?.keysSetActive?.(result.profile.id);
      setKeyInput('');
      setKeyName('');
      setShowAddKey(false);
      await refreshProfiles();
    } catch (err) {
      setErrors((prev) => ({ ...prev, access_key: err?.message || 'Could not save the key.' }));
    } finally {
      setKeySaving(false);
    }
  };

  const removeKey = async (id) => {
    await window.multix?.network?.keysDelete?.(id);
    await refreshProfiles();
  };

  const selectKey = async (id) => {
    setErrors((prev) => ({ ...prev, access_key: null }));
    const result = await window.multix?.network?.keysSetActive?.(id);
    if (result && result.success === false) {
      setErrors((prev) => ({ ...prev, access_key: result.error || 'Could not select the key.' }));
    }
    await refreshProfiles();
  };

  const connectKey = async () => {
    setErrors((prev) => ({ ...prev, access_key: null }));
    setCheckResult(null);
    if (!profiles.length) {
      setErrors((prev) => ({ ...prev, access_key: 'Add an access key before connecting.' }));
      return;
    }
    setKeyBusy(true);
    try {
      const activeId = network.key?.activeKeyId;
      const chosen = profiles.find((profile) => profile.id === activeId) || profiles[0];
      if (chosen && chosen.id !== activeId) {
        const selected = await window.multix?.network?.keysSetActive?.(chosen.id);
        if (selected && selected.success === false) {
          setErrors((prev) => ({ ...prev, access_key: selected.error || 'Could not select the key.' }));
          return;
        }
      }
      const result = await setMode('access_key');
      if (!result?.success && !isCancelled(result)) {
        setErrors((prev) => ({ ...prev, access_key: result?.error || result?.message || 'Access Key VPN failed to start.' }));
      }
      await refreshProfiles();
    } finally {
      setKeyBusy(false);
    }
  };

  /* ---------------- Tor ---------------- */
  const connectTor = async () => {
    setErrors((prev) => ({ ...prev, tor: null }));
    setCheckResult(null);
    setTorBusy(true);
    try {
      const result = await toggleTor(true);
      if (!result?.success && !isCancelled(result)) {
        setErrors((prev) => ({
          ...prev,
          tor: result?.error
            || (result?.reason === 'binary_missing'
              ? 'Tor binary is not available for this platform.'
              : 'Tor failed to start.'),
        }));
      }
    } finally {
      setTorBusy(false);
    }
  };

  const handleCancelTor = async () => {
    setErrors((prev) => ({ ...prev, tor: null }));
    await cancelTor();
  };

  const handleRestartTor = async () => {
    setErrors((prev) => ({ ...prev, tor: null }));
    const result = await restartTor();
    if (!result?.success) {
      setErrors((prev) => ({ ...prev, tor: result?.error || 'Tor restart failed.' }));
    }
  };

  /* ---------------- Custom proxy ---------------- */
  const connectCustom = async () => {
    setErrors((prev) => ({ ...prev, custom: null }));
    setCheckResult(null);
    const host = custom.host.trim();
    const port = Number(custom.port);
    if (!host || !Number.isFinite(port) || port < 1 || port > 65535) {
      setErrors((prev) => ({ ...prev, custom: 'Enter a valid host and a port between 1 and 65535.' }));
      return;
    }

    setCustomSaving(true);
    try {
      const payload = { protocol: custom.protocol, host, port };
      if (custom.username) payload.username = custom.username;
      if (custom.password) payload.password = custom.password;
      const saved = await window.multix?.network?.setCustomProxy?.(payload);
      if (saved && saved.success === false) {
        setErrors((prev) => ({ ...prev, custom: saved.error || saved.message || 'Could not save the proxy.' }));
        return;
      }
      const result = await setMode('custom');
      if (!result?.success && !isCancelled(result)) {
        setErrors((prev) => ({ ...prev, custom: result?.error || result?.message || 'Custom proxy failed to start.' }));
      }
    } catch (err) {
      setErrors((prev) => ({ ...prev, custom: err?.message || 'Custom proxy failed to start.' }));
    } finally {
      setCustomSaving(false);
    }
  };

  const statusPill = connecting ? (
    <Badge variant="warning">
      <Spinner size="xs" />
      {warpInstalling ? 'Setting up…' : 'Connecting…'}
    </Badge>
  ) : statusLabel ? (
    <Badge variant="success">
      <StatusDot tone="success" />
      {statusLabel}
    </Badge>
  ) : anyActive ? (
    <Badge variant="danger">
      <StatusDot tone="danger" />
      {activeLabel} unavailable
    </Badge>
  ) : (
    <Badge variant="neutral">
      <StatusDot tone="muted" />
      Disconnected
    </Badge>
  );

  return (
    <SectionCard
      title="Network & VPN"
      icon={ShieldCheck}
      actions={statusPill}
    >
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel/60 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusDot
            tone={!anyActive ? 'muted' : connecting ? 'warning' : activeReady ? 'success' : 'danger'}
            pulse={connecting}
          />
          <span className="truncate text-xs font-medium text-ink">{routeLabel}</span>
          <span className="h-4 w-px flex-shrink-0 bg-line" aria-hidden="true" />
          <button
            type="button"
            onClick={runCheck}
            disabled={checking}
            className="mx-focus-ring inline-flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 font-mono text-xs font-semibold tabular-nums text-ink transition-colors hover:bg-subtle disabled:pointer-events-none disabled:opacity-60"
            aria-label="Exit IP. Click to check or refresh."
            title="Click to check or refresh exit IP"
          >
            <span className="truncate">{displayedIp}</span>
            <RefreshCw className={cn('h-3 w-3 flex-shrink-0 text-ink-muted', checking && 'animate-spin')} aria-hidden="true" />
          </button>
          {checkResult?.success && checkResult.latencyMs != null ? (
            <span className="hidden text-[11px] tabular-nums text-ink-muted sm:inline">{checkResult.latencyMs} ms</span>
          ) : null}
        </div>

        <div className="flex flex-shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={runCheck} loading={checking} disabled={checking}>
            Check IP
          </Button>
          {anyActive ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={switchDirect}
              loading={directBusy}
              className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
            >
              Disconnect
            </Button>
          ) : null}
        </div>
      </div>
      {network.failClosed ? (
        <div className="mt-2">
          <ErrorNote>Routing is fail-closed while the selected engine is unavailable. Reconnect or choose another mode.</ErrorNote>
        </div>
      ) : null}
      {checkResult && !checkResult.success && checkResult.error ? (
        <p className="mt-2 text-[11px] leading-5 text-danger-strong">{checkResult.error}</p>
      ) : null}

      <div
        role="tablist"
        aria-label="Network mode"
        className="mt-4 flex w-full items-center gap-0.5 rounded-xl border border-line bg-subtle p-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = selectedTab === tab.value;
          const tabActive = activeMode === tab.value && tab.value !== 'direct';
          const tabTone = activeReady ? 'bg-success' : connecting ? 'bg-warning' : 'bg-danger';
          const locked = tab.value === 'multix_vpn' && !isPro;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectTab(tab.value)}
              className={cn(
                'mx-focus-ring relative flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[11px] font-medium transition-colors duration-150 ease-standard sm:text-xs',
                selected ? 'bg-surface text-ink shadow-card' : 'text-ink-muted hover:bg-surface/60 hover:text-ink'
              )}
            >
              <Icon className="hidden h-3.5 w-3.5 flex-shrink-0 sm:block" aria-hidden="true" />
              <span className="truncate">{tab.label}</span>
              {locked ? <Lock className="h-3 w-3 flex-shrink-0 text-ink-muted" aria-hidden="true" /> : null}
              {tabActive ? <span className={cn('h-1.5 w-1.5 flex-shrink-0 rounded-full', tabTone)} aria-label="Active" /> : null}
            </button>
          );
        })}
      </div>

      {/* ---------------- Direct ---------------- */}
      {selectedTab === 'direct' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <Globe2 className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-[13px] font-semibold text-ink">Direct</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={anyActive ? 'neutral' : 'success'}>
                <StatusDot tone={anyActive ? 'muted' : 'success'} />
                {anyActive ? 'Disconnected' : 'Connected'}
              </Badge>
              {anyActive ? (
                <Button variant="secondary" size="sm" icon={Globe2} onClick={switchDirect} loading={directBusy}>
                  Switch to Direct
                </Button>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {/* ---------------- MultiX VPN ---------------- */}
      {selectedTab === 'multix_vpn' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-pro/10 text-pro-strong">
                <Crown className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="flex items-center gap-1.5">
                <p className="text-[13px] font-semibold text-ink">MultiX VPN</p>
                <Badge variant="pro" size="xs">Pro</Badge>
              </div>
            </div>
            {!isPro ? (
              <Badge variant="neutral"><Lock className="h-3 w-3" />Pro only</Badge>
            ) : warpInstalling ? (
              <Badge variant="warning"><Spinner size="xs" />Setting up…</Badge>
            ) : warp.status === 'connected' ? (
              <Badge variant="success"><StatusDot tone="success" />Connected</Badge>
            ) : warp.status === 'connecting' ? (
              <Badge variant="warning"><Spinner size="xs" />Connecting…</Badge>
            ) : warp.status === 'error' ? (
              <Badge variant="danger"><StatusDot tone="danger" />Error</Badge>
            ) : (
              <Badge variant="neutral"><StatusDot tone="muted" />Disconnected</Badge>
            )}
          </div>

          {!isPro ? (
            <div className="mt-4 rounded-lg border border-pro/25 bg-pro/10 px-3 py-3">
              <p className="text-xs leading-5 text-pro-strong">
                MultiX VPN is available exclusively on the Pro plan. Basic accounts can use Direct, Access Key, Tor, or Custom Proxy.
              </p>
              <Button
                variant="pro"
                size="sm"
                icon={Crown}
                className="mt-2.5"
                onClick={() => openModal('vpnProRequired')}
              >
                View Pro plans
              </Button>
            </div>
          ) : warpConnected ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={disconnectWarp}
                className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
              >
                Disconnect
              </Button>
              <Button variant="ghost" size="sm" icon={RotateCw} onClick={handleWarpReconnect} disabled={warpBusy}>
                Reconnect
              </Button>
            </div>
          ) : (
            <>
              {warpBusyState ? (
                <div className="mt-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-medium text-ink-muted">
                    <span>
                      {warpInstalling
                        ? 'Setting up MultiX VPN...'
                        : 'Connecting MultiX VPN...'}
                    </span>
                    {warpInstalling ? <span className="tabular-nums">{warpProgress}%</span> : null}
                  </div>
                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-subtle"
                    role="progressbar"
                    aria-valuenow={warpInstalling ? warpProgress : undefined}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={cn(
                        'h-full rounded-full bg-accent transition-[width] duration-300 ease-standard',
                        !warpInstalling && 'animate-pulse'
                      )}
                      style={{ width: `${warpInstalling ? Math.max(4, warpProgress) : 100}%` }}
                    />
                  </div>
                </div>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {warpShowInstall ? (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Plug}
                    onClick={installWarp}
                    loading={warpBusy || warpInstalling}
                    disabled={warpBusy || warpBusyState}
                  >
                    {warpInstalling
                      ? `Setting up MultiX VPN...${warpProgress > 0 ? ` ${warpProgress}%` : ''}`
                      : 'Install Engine'}
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    size="sm"
                    icon={Plug}
                    onClick={connectWarp}
                    loading={warpBusy || warpBusyState}
                    disabled={warpBusy || warpBusyState}
                  >
                    {warpConnecting ? 'Connecting…' : 'Connect MultiX VPN'}
                  </Button>
                )}
                {warpBusyState ? (
                  <Button variant="secondary" size="sm" icon={X} onClick={cancelWarp}>
                    Cancel
                  </Button>
                ) : null}
              </div>
            </>
          )}

          {errors.multix_vpn ? <div className="mt-3"><ErrorNote>{errors.multix_vpn}</ErrorNote></div> : null}
          {(warp.error || (activeMode === 'multix_vpn' ? network.error : null)) && !errors.multix_vpn ? (
            <p className="mt-3 text-[11px] leading-5 text-danger-strong">
              {warp.error || network.error}
            </p>
          ) : null}
        </div>
      ) : null}

      {/* ---------------- Access Key ---------------- */}
      {selectedTab === 'access_key' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">Access Key VPN</p>
                <p className="mt-0.5 text-xs text-ink-muted">Outline ss:// · Simplify / V2Ray vless://, vmess://, trojan://</p>
              </div>
            </div>
            <Badge variant={singBoxMissing ? 'danger' : keyConnected ? 'success' : keyConnecting ? 'warning' : 'neutral'}>
              {keyConnecting ? <Spinner size="xs" /> : <StatusDot tone={singBoxMissing ? 'danger' : keyConnected ? 'success' : keyConnecting ? 'warning' : 'muted'} />}
              {singBoxMissing ? 'Engine unavailable' : keyConnecting ? 'Connecting…' : keyConnected ? 'Connected' : 'Disconnected'}
            </Badge>
          </div>

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Saved profiles</p>
              <Button variant="ghost" size="xs" icon={showAddKey ? X : Plus} onClick={() => setShowAddKey((value) => !value)}>
                {showAddKey ? 'Close' : 'Add Key'}
              </Button>
            </div>

            {showAddKey ? (
              <div className="mb-3 space-y-2 rounded-lg border border-line bg-surface p-3">
                <textarea
                  value={keyInput}
                  onChange={(event) => setKeyInput(event.target.value)}
                  placeholder="ss://…  or  vless://…  or  vmess://…  or  trojan://…"
                  rows={2}
                  spellCheck={false}
                  className="w-full resize-y rounded-lg border border-line bg-subtle px-3 py-2 font-mono text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
                  aria-label="Access key URI"
                />
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={keyName}
                    onChange={(event) => setKeyName(event.target.value)}
                    placeholder="Optional label"
                    className="h-8 flex-1 text-xs"
                    aria-label="Profile label"
                  />
                  <Button variant="primary" size="sm" icon={KeyRound} onClick={saveKey} loading={keySaving} disabled={keySaving}>
                    Save key
                  </Button>
                </div>
              </div>
            ) : null}

            {profiles.length ? (
              <ul className="space-y-1.5">
                {profiles.map((profile) => {
                  const active = profile.active || network.key?.activeKeyId === profile.id;
                  return (
                    <li
                      key={profile.id}
                      className={cn(
                        'flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors',
                        active ? 'border-accent/40 bg-accent-soft/50' : 'border-line bg-surface'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => selectKey(profile.id)}
                        className="mx-focus-ring flex min-w-0 flex-1 items-center gap-2 rounded-md text-left"
                      >
                        <span
                          className={cn(
                            'flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border',
                            active ? 'border-accent bg-accent text-white' : 'border-line-strong text-transparent'
                          )}
                        >
                          <Check className="h-2.5 w-2.5" aria-hidden="true" />
                        </span>
                        <span className="truncate text-xs font-medium text-ink">{profile.name}</span>
                        <Badge variant="neutral" size="xs">{profile.protocol}</Badge>
                        <span className="hidden truncate text-[11px] text-ink-muted sm:inline">
                          {profile.server}{profile.serverPort ? `:${profile.serverPort}` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => removeKey(profile.id)}
                        aria-label={`Delete ${profile.name}`}
                        title="Delete profile"
                        className="mx-focus-ring rounded-md p-1 text-ink-muted transition-colors hover:bg-danger/10 hover:text-danger-strong"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-lg border border-dashed border-line bg-surface/60 px-4 py-5 text-center">
                <KeyRound className="mx-auto h-5 w-5 text-ink-muted" aria-hidden="true" />
                <p className="mt-2 text-xs font-medium text-ink">No access keys saved yet</p>
                <p className="mt-0.5 text-[11px] leading-5 text-ink-muted">Add an ss://, vless://, vmess://, or trojan:// key to connect.</p>
                <Button variant="secondary" size="sm" icon={Plus} onClick={() => setShowAddKey(true)} className="mt-3">
                  Add Key
                </Button>
              </div>
            )}
          </div>

          {singBoxMissing ? <div className="mt-3"><ErrorNote>{SINGBOX_GUIDE}</ErrorNote></div> : null}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {keyConnected ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={switchDirect}
                className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
              >
                Disconnect
              </Button>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  icon={Plug}
                  onClick={connectKey}
                  loading={keyConnecting}
                  disabled={keyConnecting || !profiles.length}
                >
                  {keyConnecting ? 'Connecting…' : 'Connect'}
                </Button>
                {keyConnecting ? (
                  <Button variant="secondary" size="sm" icon={X} onClick={switchDirect}>
                    Cancel
                  </Button>
                ) : null}
              </>
            )}
          </div>

          {errors.access_key ? <div className="mt-3"><ErrorNote>{errors.access_key}</ErrorNote></div> : null}
        </div>
      ) : null}

      {/* ---------------- Tor ---------------- */}
      {selectedTab === 'tor' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-[13px] font-semibold text-ink">Tor</p>
            </div>
            <Badge variant={torConnecting ? 'warning' : torConnected ? 'success' : torFailed ? 'danger' : 'neutral'}>
              {torConnecting ? <Spinner size="xs" /> : <StatusDot tone={torConnected ? 'success' : torFailed ? 'danger' : 'muted'} />}
              {torConnecting ? 'Connecting…' : torConnected ? 'Connected' : torFailed ? (tor.status === 'unavailable' ? 'Unavailable' : 'Failed') : 'Disconnected'}
            </Badge>
          </div>

          {torConnecting ? (
            <div className="mt-4 space-y-3">
              <div className="flex items-center justify-between text-[11px] font-medium text-ink-muted">
                <span>Bootstrapping Tor circuit</span>
                <span className="tabular-nums">{bootstrapped}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-subtle" role="progressbar" aria-valuenow={bootstrapped} aria-valuemin={0} aria-valuemax={100}>
                <div
                  className="h-full rounded-full bg-accent transition-[width] duration-300 ease-standard"
                  style={{ width: `${Math.max(4, bootstrapped)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="primary" size="sm" loading disabled>
                  Connecting {bootstrapped}%…
                </Button>
                <Button variant="secondary" size="sm" icon={X} onClick={handleCancelTor}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : torConnected ? (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={switchDirect}
                className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
              >
                Disconnect
              </Button>
              <Button variant="ghost" size="sm" icon={RotateCw} onClick={handleRestartTor} disabled={tor.restarting}>
                Restart
              </Button>
            </div>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button variant="primary" size="sm" icon={ShieldCheck} onClick={connectTor} disabled={tor.toggling || torBusy}>
                Connect Tor
              </Button>
            </div>
          )}

          {errors.tor ? <div className="mt-3"><ErrorNote>{errors.tor}</ErrorNote></div> : null}
        </div>
      ) : null}

      {/* ---------------- Custom Proxy ---------------- */}
      {selectedTab === 'custom' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </span>
              <p className="text-[13px] font-semibold text-ink">Custom Proxy</p>
            </div>
            <Badge variant={customConnected ? 'success' : 'neutral'}>
              <StatusDot tone={customConnected ? 'success' : 'muted'} />
              {customConnected ? 'Connected' : 'Disconnected'}
            </Badge>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Protocol</p>
              <Select
                value={custom.protocol}
                onChange={(event) => setCustom({ ...custom, protocol: event.target.value })}
                className="h-9 text-xs"
                aria-label="Protocol"
              >
                <option value="socks5">SOCKS5</option>
                <option value="http">HTTP</option>
                <option value="https">HTTPS</option>
              </Select>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Host</p>
              <Input
                value={custom.host}
                onChange={(event) => setCustom({ ...custom, host: event.target.value })}
                placeholder="proxy.example.com"
                className="h-9 text-xs"
                aria-label="Host"
              />
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Port</p>
              <Input
                value={custom.port}
                onChange={(event) => setCustom({ ...custom, port: event.target.value })}
                placeholder="1080"
                inputMode="numeric"
                className="h-9 text-xs"
                aria-label="Port"
              />
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Username <span className="font-normal text-ink-muted">optional</span></p>
              <Input
                value={custom.username}
                onChange={(event) => setCustom({ ...custom, username: event.target.value })}
                placeholder="username"
                className="h-9 text-xs"
                autoComplete="off"
                aria-label="Username"
              />
            </div>
            <div className="sm:col-span-2">
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Password <span className="font-normal text-ink-muted">optional</span></p>
              <Input
                value={custom.password}
                onChange={(event) => setCustom({ ...custom, password: event.target.value })}
                placeholder={network.custom?.hasPassword ? 'Saved password — leave blank to keep it' : 'password'}
                type="password"
                className="h-9 text-xs"
                autoComplete="off"
                aria-label="Password"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {customConnected ? (
              <>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={switchDirect}
                  className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
                >
                  Disconnect
                </Button>
                <Button variant="ghost" size="sm" icon={RefreshCw} onClick={connectCustom} loading={customSaving} disabled={customSaving}>
                  Apply changes
                </Button>
              </>
            ) : (
              <Button variant="primary" size="sm" icon={Plug} onClick={connectCustom} loading={customSaving} disabled={customSaving}>
                Connect Proxy
              </Button>
            )}
          </div>

          {errors.custom ? <div className="mt-3"><ErrorNote>{errors.custom}</ErrorNote></div> : null}
        </div>
      ) : null}

      {/* ---------------- Routing scope ---------------- */}
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-ink-secondary">Routing scope</p>
          <span className="text-[11px] text-ink-muted">Account webviews</span>
        </div>
        <div role="radiogroup" aria-label="Routing scope" className="grid grid-cols-2 gap-3">
          {SCOPE_OPTIONS.map((option) => {
            const selected = (network.routingScope || 'proxy-platforms') === option.value;
            return (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => setRoutingScope(option.value)}
                className={cn(
                  'mx-focus-ring flex h-full flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-colors duration-150 ease-standard',
                  selected
                    ? 'border-accent/60 bg-accent-soft/60 ring-1 ring-accent/30'
                    : 'border-line bg-panel/50 hover:border-line-strong hover:bg-subtle/60'
                )}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="text-[13px] font-semibold leading-5 text-ink">{option.title}</span>
                  <span
                    className={cn(
                      'flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border',
                      selected ? 'border-accent bg-accent text-white' : 'border-line-strong text-transparent'
                    )}
                  >
                    <Check className="h-2.5 w-2.5" aria-hidden="true" />
                  </span>
                </span>
                <span className="text-[11px] leading-5 text-ink-muted">{option.description}</span>
              </button>
            );
          })}
        </div>
      </div>
    </SectionCard>
  );
}
