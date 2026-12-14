/* =============================================================
   renderer/pages/SettingsView.jsx
   Categorized settings: appearance, Tor, translator defaults,
   session and system information.
============================================================= */

import { useEffect, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Clock, Download, Globe2, Info, Languages, LogOut, Monitor, Moon,
  RefreshCw, Sparkles, Sun, UserRound, WifiOff, Zap,
} from 'lucide-react';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { OUTGOING_LANGUAGES, INCOMING_LANGUAGES } from '@renderer/config/languages';
import SectionCard from '@renderer/components/ui/SectionCard';
import Badge from '@renderer/components/ui/Badge';
import Button from '@renderer/components/ui/Button';
import StatusDot from '@renderer/components/ui/StatusDot';
import SegmentedControl from '@renderer/components/ui/SegmentedControl';
import { Input, Label, Select } from '@renderer/components/ui/Field';
import NetworkSettings from '@renderer/components/NetworkSettings';

const THEME_OPTIONS = [
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
  { value: 'system', label: 'System', icon: Monitor },
];

const ENGINE_OPTIONS = [
  { value: 'cloud', label: 'MultiX Cloud', icon: Sparkles },
  { value: 'standard', label: 'Local Free', icon: Globe2 },
  { value: 'byok', label: 'Personal Key', icon: Zap },
];

const TONE_OPTIONS = [
  { value: 'auto', label: 'Auto (Match Mood)' },
  { value: 'business', label: 'Polite / Business' },
  { value: 'casual', label: 'Casual / Friendly' },
];

const DEFAULT_ENGINE_SETTINGS = {
  mode: 'cloud',
  tone: 'auto',
  byokBaseUrl: 'https://api.openai.com/v1',
  byokModel: 'gpt-4o-mini',
  hasApiKey: false,
  apiKeyMasked: '',
};

export default function SettingsView() {
  const { theme, setTheme, translatorDefaults, setTranslatorDefaults, openModal } = useUiStore();
  const user = useAuthStore((state) => state.user);
  const deviceId = useAuthStore((state) => state.deviceId);
  const offline = useAuthStore((state) => state.offline);
  const appInfo = useSystemStore((state) => state.appInfo);
  const loadAppInfo = useSystemStore((state) => state.loadAppInfo);
  const updateInfo = useSystemStore((state) => state.updateInfo);
  const checkForUpdates = useSystemStore((state) => state.checkForUpdates);
  const [engine, setEngine] = useState(DEFAULT_ENGINE_SETTINGS);
  const [cloudStatus, setCloudStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [savingEngine, setSavingEngine] = useState(false);
  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [testState, setTestState] = useState({ running: false, result: null, error: '' });
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState(null);

  useEffect(() => {
    void loadAppInfo();
  }, [loadAppInfo]);

  const translateBridge = () => (typeof window !== 'undefined' ? window.multix?.translate : null);

  async function refreshCloudStatus() {
    const api = translateBridge();
    if (!api || typeof api.status !== 'function') {
      setStatusError('Translation bridge unavailable');
      return;
    }
    setStatusLoading(true);
    setStatusError('');
    try {
      const res = await api.status();
      if (res && res.success && res.data && res.data.status) {
        setCloudStatus(res.data.status);
      } else {
        setCloudStatus(null);
        setStatusError((res && res.error) || 'Cloud status unavailable');
      }
    } catch (err) {
      setCloudStatus(null);
      setStatusError(err && err.message ? err.message : 'Cloud status unavailable');
    } finally {
      setStatusLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const api = translateBridge();
    if (api && typeof api.getSettings === 'function') {
      api.getSettings()
        .then((res) => {
          if (cancelled) return;
          if (res && res.success && res.data && res.data.settings) {
            setEngine({ ...DEFAULT_ENGINE_SETTINGS, ...res.data.settings });
          }
        })
        .catch(() => {});
    }
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (engine.mode === 'cloud') void refreshCloudStatus();
  }, [engine.mode]);

  async function persistEngine(patch) {
    const api = translateBridge();
    const { apiKey, ...rest } = patch;
    const next = { ...engine, ...rest };
    setEngine(next);
    if (!api || typeof api.setSettings !== 'function') return next;

    setSavingEngine(true);
    try {
      const payload = { ...rest };
      if (apiKey !== undefined) payload.apiKey = apiKey;
      const res = await api.setSettings(payload);
      if (res && res.success && res.data && res.data.settings) {
        setEngine({ ...DEFAULT_ENGINE_SETTINGS, ...res.data.settings });
        setSaveError('');
      } else if (res && !res.success) {
        setSaveError((res && res.error) || 'Failed to save translator settings');
      }
    } catch (err) {
      setSaveError(err && err.message ? err.message : 'Failed to save translator settings');
    } finally {
      setSavingEngine(false);
    }
    return next;
  }

  async function handleModeChange(mode) {
    setSaveError('');
    await persistEngine({ mode });
    if (mode === 'cloud') void refreshCloudStatus();
  }

  async function handleApiKeyCommit() {
    const key = apiKeyDraft.trim();
    if (!key) return;
    await persistEngine({ apiKey: key });
    setApiKeyDraft('');
  }

  async function handleTestTranslation() {
    const api = translateBridge();
    if (!api || typeof api.test !== 'function') {
      setTestState({ running: false, result: null, error: 'Translation bridge unavailable' });
      return;
    }
    const draftKey = apiKeyDraft.trim();
    await persistEngine({
      mode: engine.mode,
      tone: engine.tone,
      byokBaseUrl: engine.byokBaseUrl,
      byokModel: engine.byokModel,
      ...(draftKey ? { apiKey: draftKey } : {}),
    });
    if (draftKey) setApiKeyDraft('');
    setTestState({ running: true, result: null, error: '' });
    try {
      const res = await api.test({ mode: engine.mode, tone: engine.tone });
      if (res && res.success && res.data) {
        setTestState({ running: false, result: res.data, error: '' });
      } else {
        setTestState({ running: false, result: null, error: (res && res.error) || 'Translation failed' });
      }
    } catch (err) {
      setTestState({
        running: false,
        result: null,
        error: err && err.message ? err.message : 'Translation failed',
      });
    }
  }

  async function handleCheckForUpdates() {
    setUpdateChecking(true);
    setUpdateFeedback(null);
    try {
      const res = await checkForUpdates();
      if (res && res.error) {
        setUpdateFeedback({ tone: 'danger', message: res.error });
        return;
      }
      const next = useSystemStore.getState().updateInfo;
      if (next.hasUpdate) {
        setUpdateFeedback({ tone: 'accent', message: `Update v${next.latestVersion} available` });
      } else {
        setUpdateFeedback({ tone: 'success', message: "You're up to date" });
      }
    } catch (err) {
      setUpdateFeedback({ tone: 'danger', message: err && err.message ? err.message : 'Update check failed' });
    } finally {
      setUpdateChecking(false);
    }
  }

  function openUpdateDownload() {
    const url = updateInfo.downloadUrl;
    if (!url) return;
    try {
      window.multix?.system?.openExternal(url);
    } catch (err) {
      console.error('[renderer] update download failed:', err);
    }
  }

  const cloudBadge = cloudStatus
    ? (cloudStatus.mode === 'ai'
      ? { label: 'AI Native Active', variant: 'success' }
      : { label: 'Standard Free', variant: 'accent' })
    : (statusError
      ? { label: 'Offline', variant: 'warning' }
      : { label: 'Checking…', variant: 'neutral' });

  const quota = cloudStatus && cloudStatus.quota ? cloudStatus.quota : null;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-5 p-5 lg:p-6">
        <div>
          <p className="text-xs font-medium text-ink-muted">Preferences</p>
          <h1 className="mt-0.5 text-xl font-bold tracking-tight text-ink">Settings</h1>
        </div>

        <SectionCard title="Appearance" description="Theme applies instantly and persists across launches." icon={Sun}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[13px] font-medium text-ink">Theme</p>
              <p className="mt-0.5 text-xs text-ink-muted">Choose a light, dark, or system-matched workspace.</p>
            </div>
            <SegmentedControl options={THEME_OPTIONS} value={theme} onChange={setTheme} label="Theme" />
          </div>
          <div className="mt-4 rounded-lg border border-line bg-subtle/60 px-3 py-2 text-[11px] leading-5 text-ink-muted">
            Myanmar input, remarks, and labels use a safe 1.6 line-height so stacked glyphs never clip.
          </div>
        </SectionCard>

        <div id="network-vpn-settings" className="scroll-mt-4">
          <NetworkSettings />
        </div>

        <SectionCard
          title="Live Translator Defaults"
          description="Global engine, tone, and defaults for new Telegram and WhatsApp accounts."
          icon={Languages}
          actions={<Badge variant="success">Available</Badge>}
        >
          <div className="space-y-5">
            <div>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[13px] font-medium text-ink">Translation engine mode</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    MultiX Cloud inherits Free or Paid AI upgrades from the server with zero app updates.
                  </p>
                </div>
                {savingEngine ? <span className="text-[11px] font-medium text-ink-muted">Saving…</span> : null}
              </div>
              <div className="mt-2.5 overflow-x-auto pb-0.5">
                <SegmentedControl
                  options={ENGINE_OPTIONS}
                  value={engine.mode}
                  onChange={handleModeChange}
                  label="Translation engine mode"
                  className="min-w-max"
                />
              </div>

              {engine.mode === 'cloud' ? (
                <div className="mt-3 rounded-lg border border-line bg-subtle/60 p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={cloudBadge.variant}
                      icon={cloudBadge.variant === 'success' ? Sparkles : cloudBadge.variant === 'warning' ? WifiOff : Globe2}
                    >
                      {cloudBadge.label}
                    </Badge>
                    {quota ? (
                      <Badge variant="neutral" size="xs" className="tnum">
                        Used {quota.used} / {quota.limit}
                      </Badge>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="xs"
                      icon={RefreshCw}
                      loading={statusLoading}
                      onClick={() => void refreshCloudStatus()}
                      className="ml-auto"
                    >
                      Refresh
                    </Button>
                  </div>
                  <p className="mt-2 text-[11px] leading-5 text-ink-muted">
                    {statusError || (cloudStatus
                      ? `Model: ${cloudStatus.modelLabel}${cloudStatus.fallbackEnabled ? ' · Google fallback ready' : ''}`
                      : 'Checking your MultiX translation plan…')}
                  </p>
                </div>
              ) : null}

              {engine.mode === 'standard' ? (
                <p className="mt-3 rounded-lg border border-line bg-subtle/60 px-3 py-2 text-[11px] leading-5 text-ink-muted">
                  Direct Google Translate from this device. Works even when the MultiX backend is offline.
                </p>
              ) : null}

              {engine.mode === 'byok' ? (
                <div className="mt-3 space-y-3 rounded-lg border border-line bg-subtle/60 p-3">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <Label htmlFor="byok-base-url">Base URL</Label>
                      <Input
                        id="byok-base-url"
                        compact
                        value={engine.byokBaseUrl}
                        onChange={(event) => setEngine((prev) => ({ ...prev, byokBaseUrl: event.target.value }))}
                        onBlur={() => void persistEngine({ byokBaseUrl: engine.byokBaseUrl })}
                        placeholder="https://api.openai.com/v1"
                        spellCheck={false}
                      />
                    </div>
                    <div>
                      <Label htmlFor="byok-model">Model</Label>
                      <Input
                        id="byok-model"
                        compact
                        value={engine.byokModel}
                        onChange={(event) => setEngine((prev) => ({ ...prev, byokModel: event.target.value }))}
                        onBlur={() => void persistEngine({ byokModel: engine.byokModel })}
                        placeholder="gpt-4o-mini"
                        spellCheck={false}
                      />
                    </div>
                  </div>
                  <div>
                    <Label htmlFor="byok-api-key" hint={engine.hasApiKey ? 'Stored securely' : 'Optional'}>
                      API key
                    </Label>
                    <Input
                      id="byok-api-key"
                      compact
                      type="password"
                      value={apiKeyDraft}
                      onChange={(event) => setApiKeyDraft(event.target.value)}
                      onBlur={() => void handleApiKeyCommit()}
                      placeholder={engine.apiKeyMasked || 'sk-...'}
                      autoComplete="off"
                      spellCheck={false}
                    />
                    <p className="mt-1.5 text-[11px] leading-5 text-ink-muted">
                      The key is encrypted with the OS keyring and never exposed to chat webviews.
                    </p>
                  </div>
                </div>
              ) : null}

              {saveError ? (
                <p className="mt-2 text-[11px] leading-5 text-danger-strong">{saveError}</p>
              ) : null}
            </div>

            <div className="border-t border-line pt-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[13px] font-medium text-ink">Tone &amp; nuance</p>
                  <p className="mt-0.5 text-xs text-ink-muted">Shape how natural and formal each translation sounds.</p>
                </div>
                <SegmentedControl
                  options={TONE_OPTIONS}
                  value={engine.tone}
                  onChange={(tone) => void persistEngine({ tone })}
                  label="Tone and nuance"
                  size="xs"
                />
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  icon={Sparkles}
                  loading={testState.running}
                  onClick={handleTestTranslation}
                >
                  Test Translation
                </Button>
                <span className="text-[11px] text-ink-muted">Colloquial Burmese sample → target language</span>
              </div>
              {testState.error ? (
                <p className="mt-2 rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-[11px] leading-5 text-danger-strong">
                  {testState.error}
                </p>
              ) : null}
              {testState.result ? (
                <div className="mt-3 rounded-lg border border-line bg-panel/60 p-3">
                  <p className="text-[11px] font-semibold leading-5 text-ink">{testState.result.translatedText}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant={testState.result.engine === 'ai' ? 'success' : testState.result.engine === 'google-fallback' ? 'warning' : 'accent'}
                      size="xs"
                    >
                      {testState.result.engine}
                    </Badge>
                    <Badge variant="neutral" size="xs" icon={Clock} className="tnum">
                      {testState.result.ms} ms
                    </Badge>
                    {testState.result.cached ? <Badge variant="neutral" size="xs">Cached</Badge> : null}
                    {testState.result.quota ? (
                      <Badge variant="neutral" size="xs" className="tnum">
                        Used {testState.result.quota.used} / {testState.result.quota.limit}
                      </Badge>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="border-t border-line pt-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-xs font-medium text-ink-secondary">Default outgoing language</p>
                  <Select
                    value={translatorDefaults.outgoingLanguage}
                    onChange={(event) => setTranslatorDefaults({ outgoingLanguage: event.target.value })}
                    aria-label="Default outgoing language"
                  >
                    {OUTGOING_LANGUAGES.map((language) => (
                      <option key={language.code} value={language.code}>{language.label}</option>
                    ))}
                  </Select>
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-ink-secondary">Default incoming language</p>
                  <Select
                    value={translatorDefaults.incomingLanguage}
                    onChange={(event) => setTranslatorDefaults({ incomingLanguage: event.target.value })}
                    aria-label="Default incoming language"
                  >
                    {INCOMING_LANGUAGES.map((language) => (
                      <option key={language.code} value={language.code}>{language.label}</option>
                    ))}
                  </Select>
                </div>
              </div>
              <p className="mt-3 text-[11px] leading-5 text-ink-muted">
                Per-account controls in the account panel always override these defaults. Live translation is available for Telegram and WhatsApp accounts only.
              </p>
            </div>
          </div>
        </SectionCard>

        <SectionCard title="Account & Session" description="Desktop identity and device binding." icon={UserRound}>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-4 border-b border-line py-2.5">
              <span className="text-xs font-medium text-ink-muted">Account</span>
              <span className="text-xs font-medium text-ink">{user?.username || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-line py-2.5">
              <span className="text-xs font-medium text-ink-muted">Email</span>
              <span className="max-w-[60%] truncate text-xs font-medium text-ink">{user?.email || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-4 border-b border-line py-2.5">
              <span className="text-xs font-medium text-ink-muted">Device ID</span>
              <span className="max-w-[60%] truncate font-mono text-xs tabular-nums text-ink">{deviceId || '—'}</span>
            </div>
            <div className="flex items-center justify-between gap-4 py-2.5">
              <span className="text-xs font-medium text-ink-muted">Connection</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                <StatusDot tone={offline ? 'warning' : 'success'} />
                {offline ? 'Offline · cached' : 'Online'}
              </span>
            </div>
          </div>
        </SectionCard>

        <div id="app-updates-settings" className="scroll-mt-4">
          <SectionCard
            title="App Updates"
            description="Check for the latest MultiX release and download it when available."
            icon={Download}
            actions={updateInfo.hasUpdate ? <Badge variant="accent" size="sm">Update available</Badge> : null}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-ink-muted">Current version</span>
                <Badge variant="neutral" size="sm" className="font-mono tabular-nums">v{appInfo.version || '2.0.0'}</Badge>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={RefreshCw}
                loading={updateChecking}
                onClick={() => void handleCheckForUpdates()}
              >
                Check for Updates
              </Button>
            </div>

            {updateFeedback ? (
              <p
                className={`mt-2 inline-flex items-center gap-1.5 text-[11px] leading-5 ${
                  updateFeedback.tone === 'success'
                    ? 'text-success-strong'
                    : updateFeedback.tone === 'danger'
                      ? 'text-danger-strong'
                      : 'text-accent-strong'
                }`}
              >
                {updateFeedback.tone === 'success' ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" /> : null}
                {updateFeedback.message}
              </p>
            ) : null}

            {updateInfo.hasUpdate ? (
              <div className="mt-3 rounded-lg border border-accent/30 bg-accent-soft/50 p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink">Update available</span>
                  <Badge variant="accent" size="sm" className="font-mono tabular-nums">v{updateInfo.latestVersion}</Badge>
                  {updateInfo.mandatory ? <Badge variant="warning" size="xs">Required</Badge> : null}
                </div>
                {updateInfo.releaseNotes ? (
                  <p className="mt-2 max-h-40 overflow-y-auto whitespace-pre-line text-[11px] leading-5 text-ink-secondary">
                    {updateInfo.releaseNotes}
                  </p>
                ) : null}
                <Button variant="primary" size="sm" icon={Download} onClick={openUpdateDownload} className="mt-3">
                  Download Update
                </Button>
              </div>
            ) : null}
          </SectionCard>
        </div>

        <SectionCard
          title="Danger zone"
          description="Sign out of this desktop and clear its local session."
          icon={AlertTriangle}
          className="border-danger/30"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs leading-5 text-ink-secondary">
              Your connected accounts and partition data stay on this device. Signing out only clears the encrypted desktop session.
            </p>
            <Button variant="danger" size="sm" icon={LogOut} onClick={() => openModal('logoutConfirm')} className="shrink-0">
              Sign out of MultiX
            </Button>
          </div>
        </SectionCard>

        <SectionCard title="System information" description="Build and runtime details." icon={Info}>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-panel/60 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">Version</p>
              <p className="mt-1 font-mono text-xs font-semibold tabular-nums text-ink">v{appInfo.version || '2.0.0'}</p>
            </div>
            <div className="rounded-lg border border-line bg-panel/60 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">Platform</p>
              <p className="mt-1 truncate text-xs font-semibold text-ink">{appInfo.platform || '—'}</p>
            </div>
            <div className="rounded-lg border border-line bg-panel/60 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">Architecture</p>
              <p className="mt-1 truncate text-xs font-semibold text-ink">{appInfo.arch || '—'}</p>
            </div>
            <div className="rounded-lg border border-line bg-panel/60 px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-ink-muted">Developer</p>
              <p className="mt-1 text-xs font-semibold text-ink">MultiX07</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[11px] text-ink-muted">
            <Globe2 className="h-3.5 w-3.5" aria-hidden="true" />
            MultiX Social Media Session Manager
            {offline ? <Badge variant="warning" size="xs" icon={WifiOff}>Offline</Badge> : null}
          </div>
        </SectionCard>
      </div>
    </div>
  );
}
