/* =============================================================
   renderer/components/NetworkSettings.jsx
   Settings → Network & VPN.

   STRICT MANUAL-ONLY UX:
   - Selecting a provider tab only changes local UI state.
   - Tor / Access Key / Custom Proxy connect only on an explicit
     Connect click, and disconnect only on an explicit Disconnect.
   - All errors are scoped to the tab that produced them.
   - Live updates via `network:status-changed` (useSystemStore).
============================================================= */

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle, Check, Globe2, KeyRound, Lock, Plug, Plus,
  RefreshCw, RotateCw, ShieldCheck, Trash2, X,
} from 'lucide-react';
import { useSystemStore } from '@renderer/store/useSystemStore';
import SectionCard from '@renderer/components/ui/SectionCard';
import Badge from '@renderer/components/ui/Badge';
import Button from '@renderer/components/ui/Button';
import StatusDot from '@renderer/components/ui/StatusDot';
import Spinner from '@renderer/components/ui/Spinner';
import { Input, Select } from '@renderer/components/ui/Field';
import { cn } from '@renderer/utils/cn';

const SINGBOX_GUIDE = 'sing-box binary not found. Add it under resources/sing-box/<platform>-<arch>/ or install `sing-box` in your PATH, then retry.';

const TABS = [
  { value: 'tor', label: 'Tor', icon: ShieldCheck },
  { value: 'key', label: 'Access Key', icon: KeyRound },
  { value: 'custom', label: 'Custom Proxy', icon: Lock },
  { value: 'system', label: 'OS VPN', icon: Globe2 },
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
  const setRoutingScope = useSystemStore((s) => s.setRoutingScope);
  const testConnection = useSystemStore((s) => s.testConnection);
  const loadNetworkState = useSystemStore((s) => s.loadNetworkState);
  const loadKeyProfiles = useSystemStore((s) => s.loadKeyProfiles);

  const [selectedTab, setSelectedTab] = useState('system');
  const [errors, setErrors] = useState({ tor: null, key: null, custom: null });
  const [keyInput, setKeyInput] = useState('');
  const [keyName, setKeyName] = useState('');
  const [showAddKey, setShowAddKey] = useState(false);
  const [keySaving, setKeySaving] = useState(false);
  const [profiles, setProfiles] = useState([]);
  const [custom, setCustom] = useState({ protocol: 'socks5', host: '', port: '', username: '', password: '' });
  const [customSaving, setCustomSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState(null);

  const activeMode = network.mode || 'system';
  const keyStatus = network.key?.singBoxStatus || 'stopped';
  const torConnected = activeMode === 'tor' && tor.status === 'running';
  const torConnecting = tor.status === 'starting';
  const keyConnected = activeMode === 'key' && keyStatus === 'running';
  const keyConnecting = keyStatus === 'starting';
  const customConnected = activeMode === 'custom';
  const anyBuiltInActive = torConnected || keyConnected || customConnected;
  const connecting = !anyBuiltInActive && (torConnecting || keyConnecting);
  const bootstrapped = Math.max(0, Math.min(100, Number(tor.bootstrapped) || 0));

  const connectedMode = torConnected ? 'tor' : keyConnected ? 'key' : customConnected ? 'custom' : null;
  const statusLabel = connectedMode === 'tor'
    ? 'Tor Active'
    : connectedMode === 'key'
      ? 'Key VPN Active'
      : connectedMode === 'custom'
        ? 'Proxy Active'
        : null;
  const routeLabel = connectedMode === 'tor'
    ? `Tor (127.0.0.1:${tor.torPort || 9050})`
    : connectedMode === 'key'
      ? 'Access Key'
      : connectedMode === 'custom'
        ? 'Custom Proxy'
        : 'Direct / OS VPN';

  const networkIp = network.exitIp && network.exitIp !== '—' ? network.exitIp : null;
  const torIp = tor.ip && tor.ip !== '—' ? tor.ip : null;
  const liveIp = connectedMode === 'tor' ? (networkIp || torIp) : networkIp;
  const displayedIp = liveIp || (checkResult?.success ? checkResult.exitIp : null) || '—';
  const singBoxMissing = keyStatus === 'binary_missing';

  useEffect(() => { void loadNetworkState(); }, [loadNetworkState]);

  const refreshProfiles = useCallback(async () => {
    const list = await loadKeyProfiles();
    setProfiles(list);
  }, [loadKeyProfiles]);
  useEffect(() => { void refreshProfiles(); }, [refreshProfiles]);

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

  const clearErrors = () => setErrors({ tor: null, key: null, custom: null });

  const selectTab = (value) => {
    // UI-only: never start/stop/connect anything when switching tabs.
    setSelectedTab(value);
    clearErrors();
    setCheckResult(null);
  };

  /* ---------------- Check IP ---------------- */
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

  /* ---------------- Disconnect (all built-in modes) ---------------- */
  const disconnect = async () => {
    clearErrors();
    setCheckResult(null);
    await setMode('system');
  };

  /* ---------------- Tor ---------------- */
  const connectTor = async () => {
    setErrors((prev) => ({ ...prev, tor: null }));
    setCheckResult(null);
    const result = await toggleTor(true);
    if (!result?.success) {
      setErrors((prev) => ({
        ...prev,
        tor: result?.reason === 'binary_missing'
          ? 'Tor binary is not available for this platform.'
          : (result?.error || 'Tor failed to start.'),
      }));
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

  /* ---------------- Access Key ---------------- */
  const saveKey = async () => {
    setErrors((prev) => ({ ...prev, key: null }));
    const uri = keyInput.trim();
    if (!uri) {
      setErrors((prev) => ({ ...prev, key: 'Paste an ss://, vless://, vmess://, or trojan:// key.' }));
      return;
    }
    const api = window.multix?.network;
    try {
      const parsed = await api?.keysParse?.(uri);
      if (parsed && !parsed.success) {
        setErrors((prev) => ({ ...prev, key: parsed.error || 'Invalid access key.' }));
        return;
      }
    } catch (err) {
      setErrors((prev) => ({ ...prev, key: err?.message || 'Invalid access key.' }));
      return;
    }

    setKeySaving(true);
    try {
      const res = await api?.keysSave?.(keyName.trim() || 'Access key', uri);
      if (res && !res.success) {
        setErrors((prev) => ({ ...prev, key: res.error || 'Could not save the key.' }));
        return;
      }
      if (res?.profile?.id) await api?.keysSetActive?.(res.profile.id);
      setKeyInput('');
      setKeyName('');
      setShowAddKey(false);
      await refreshProfiles();
    } catch (err) {
      setErrors((prev) => ({ ...prev, key: err?.message || 'Could not save the key.' }));
    } finally {
      setKeySaving(false);
    }
  };

  const removeKey = async (id) => {
    await window.multix?.network?.keysDelete?.(id);
    await refreshProfiles();
  };

  const selectKey = async (id) => {
    setErrors((prev) => ({ ...prev, key: null }));
    await window.multix?.network?.keysSetActive?.(id);
    await refreshProfiles();
  };

  const connectKey = async () => {
    setErrors((prev) => ({ ...prev, key: null }));
    setCheckResult(null);
    if (!profiles.length) {
      setErrors((prev) => ({ ...prev, key: 'Add an access key before connecting.' }));
      return;
    }
    const activeId = network.key?.activeKeyId;
    const chosen = profiles.find((profile) => profile.id === activeId) || profiles[0];
    if (chosen.id !== activeId) {
      await window.multix?.network?.keysSetActive?.(chosen.id);
    }
    const result = await setMode('key');
    if (!result?.success) {
      setErrors((prev) => ({ ...prev, key: result?.error || 'Key VPN failed to start.' }));
    }
    await refreshProfiles();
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
        setErrors((prev) => ({ ...prev, custom: saved.error || 'Could not save the proxy.' }));
        return;
      }
      const result = await setMode('custom');
      if (!result?.success) {
        setErrors((prev) => ({ ...prev, custom: result?.error || 'Custom proxy failed to start.' }));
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
      Connecting…
    </Badge>
  ) : statusLabel ? (
    <Badge variant="success">
      <StatusDot tone="success" />
      {statusLabel}
    </Badge>
  ) : (
    <Badge variant="neutral">
      <StatusDot tone="muted" />
      Off (Direct)
    </Badge>
  );

  return (
    <SectionCard
      title="Network & VPN"
      description="Manual privacy routing. Off by default until you connect."
      icon={ShieldCheck}
      actions={statusPill}
    >
      {/* ---------------- Compact live status bar ---------------- */}
      <div className="flex flex-col gap-3 rounded-xl border border-line bg-panel/60 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-2.5">
          <StatusDot tone={connectedMode ? 'success' : 'muted'} />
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
          {anyBuiltInActive ? (
            <Button
              variant="secondary"
              size="sm"
              onClick={disconnect}
              className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
            >
              Disconnect
            </Button>
          ) : null}
        </div>
      </div>
      {checkResult && !checkResult.success && checkResult.error ? (
        <p className="mt-2 text-[11px] leading-5 text-danger-strong">{checkResult.error}</p>
      ) : null}

      {/* ---------------- Provider tabs ---------------- */}
      <div
        role="tablist"
        aria-label="VPN provider"
        className="mt-4 flex w-full items-center gap-0.5 rounded-xl border border-line bg-subtle p-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = selectedTab === tab.value;
          const tabConnected = tab.value === 'tor' ? torConnected : tab.value === 'key' ? keyConnected : tab.value === 'custom' ? customConnected : false;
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
              {tabConnected ? <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-success" aria-label="Connected" /> : null}
            </button>
          );
        })}
      </div>

      {/* ---------------- Tor ---------------- */}
      {selectedTab === 'tor' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink">Tor anonymizer</p>
                <p className="mt-0.5 text-xs text-ink-muted">Local SOCKS5 · {tor.socks || '127.0.0.1:9050'}</p>
              </div>
            </div>
            <Badge variant={tor.available === false ? 'danger' : tor.available === true ? 'success' : 'neutral'}>
              <StatusDot tone={tor.available === false ? 'danger' : tor.available === true ? 'success' : 'muted'} />
              {tor.available === false ? 'Binary missing' : tor.available === true ? 'Engine ready' : 'Checking engine'}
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
                onClick={disconnect}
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
              <Button variant="primary" size="sm" icon={ShieldCheck} onClick={connectTor} disabled={tor.toggling}>
                Connect Tor
              </Button>
              {tor.available === false ? (
                <span className="text-[11px] text-ink-muted">Tor engine is unavailable on this device.</span>
              ) : null}
            </div>
          )}

          {errors.tor ? <div className="mt-3"><ErrorNote>{errors.tor}</ErrorNote></div> : null}
          {tor.available === false && !errors.tor ? (
            <p className="mt-3 text-[11px] leading-5 text-ink-muted">
              Add the Tor Expert Bundle under resources/tor/[platform]-[arch]/ to enable this provider.
            </p>
          ) : null}
        </div>
      ) : null}

      {/* ---------------- Access Key ---------------- */}
      {selectedTab === 'key' ? (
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
            <Badge variant={singBoxMissing ? 'danger' : keyStatus === 'running' ? 'success' : keyStatus === 'starting' ? 'warning' : 'neutral'}>
              <StatusDot
                tone={singBoxMissing ? 'danger' : keyStatus === 'running' ? 'success' : keyStatus === 'starting' ? 'warning' : 'muted'}
                pulse={keyStatus === 'starting'}
              />
              {singBoxMissing ? 'sing-box missing' : keyStatus === 'running' ? 'sing-box ready' : keyStatus === 'starting' ? 'sing-box starting' : 'sing-box idle'}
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
                  className="my-mm w-full resize-y rounded-lg border border-line bg-subtle px-3 py-2 font-mono text-[11px] text-ink placeholder:text-ink-muted focus:border-accent focus:bg-surface focus:outline-none focus:ring-2 focus:ring-accent/20"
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
                onClick={disconnect}
                className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
              >
                Disconnect
              </Button>
            ) : (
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
            )}
          </div>

          {errors.key ? <div className="mt-3"><ErrorNote>{errors.key}</ErrorNote></div> : null}
        </div>
      ) : null}

      {/* ---------------- Custom Proxy ---------------- */}
      {selectedTab === 'custom' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
              <Lock className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">Custom Proxy</p>
              <p className="mt-0.5 text-xs text-ink-muted">SOCKS5 or HTTP endpoint with optional authentication.</p>
            </div>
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
              </Select>
            </div>
            <div>
              <p className="mb-1.5 text-[11px] font-medium text-ink-secondary">Host</p>
              <Input
                value={custom.host}
                onChange={(event) => setCustom({ ...custom, host: event.target.value })}
                placeholder="127.0.0.1"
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
              <Button
                variant="secondary"
                size="sm"
                onClick={disconnect}
                className="border-danger/30 text-danger-strong hover:border-danger/40 hover:bg-danger/10"
              >
                Disconnect
              </Button>
            ) : (
              <Button variant="primary" size="sm" icon={Plug} onClick={connectCustom} loading={customSaving} disabled={customSaving}>
                Connect Proxy
              </Button>
            )}
            {customConnected ? (
              <Button variant="ghost" size="sm" icon={RefreshCw} onClick={connectCustom} loading={customSaving} disabled={customSaving}>
                Apply changes
              </Button>
            ) : null}
          </div>

          {errors.custom ? <div className="mt-3"><ErrorNote>{errors.custom}</ErrorNote></div> : null}
        </div>
      ) : null}

      {/* ---------------- OS VPN / Direct ---------------- */}
      {selectedTab === 'system' ? (
        <div className="mt-3 rounded-xl border border-line bg-panel/60 p-3.5">
          <div className="flex items-start gap-3">
            <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
              <Globe2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-ink">Direct / OS VPN</p>
              <p className="mt-0.5 text-xs text-ink-muted">Let your operating system handle the route.</p>
            </div>
          </div>

          <p className="mt-3 text-xs leading-6 text-ink-secondary">
            When MultiX&apos;s built-in proxy is OFF, all apps route directly through your OS network or active desktop VPN
            (<span className="font-medium text-ink">ExpressVPN, NordVPN, ProtonVPN, Outline App</span>).
          </p>

          <div className="mt-3 flex flex-col gap-3 rounded-lg border border-line bg-surface px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2">
              <StatusDot tone={anyBuiltInActive ? 'warning' : 'success'} />
              <span className="text-xs font-medium text-ink">
                {anyBuiltInActive ? `Built-in ${statusLabel || 'proxy'} is active` : 'Direct / OS network is active'}
              </span>
            </div>
            {anyBuiltInActive ? (
              <Button variant="secondary" size="sm" icon={Globe2} onClick={disconnect}>
                Switch to Direct / OS VPN
              </Button>
            ) : (
              <Badge variant="neutral" size="sm">Active</Badge>
            )}
          </div>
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
