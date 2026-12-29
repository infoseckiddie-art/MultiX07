/* =============================================================
   renderer/App.jsx
   Application shell. View-based routing via Zustand ui store.
============================================================= */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import {
  isProUser, isExpiredUser, canAddAccount, accountLimit, getLockedAccountIds,
} from '@renderer/utils/plan';
import { PLATFORM_IDS, PLATFORMS, platformUrl } from '@renderer/config/platforms';
import Sidebar from '@renderer/components/Sidebar';
import SubPanel from './components/SubPanel';
import HeaderBar from './components/HeaderBar';
import DashboardView from '@renderer/pages/DashboardView';
import ActivationView from '@renderer/pages/ActivationView';
import ProfileView from '@renderer/pages/ProfileView';
import SettingsView from '@renderer/pages/SettingsView';
import WebviewHost from './components/WebviewHost';
import ToolDrawer from './components/ToolDrawer';
import UpdateBanner from './components/UpdateBanner';
import Modals from './components/Modals';
import Spinner from '@renderer/components/ui/Spinner';

const UPDATE_CHECK_INTERVAL_MS = 60 * 1000;
const UPDATE_FOCUS_DEBOUNCE_MS = 30 * 1000;
const PLAN_FOCUS_THROTTLE_MS = 15 * 1000;

export default function App() {
  const {
    activated, user, checkStatus, refreshSubscription, startPolling, stopPolling, logout,
  } = useAuthStore();
  const {
    accounts,
    activeAccountId,
    setActive: setActiveAccountId,
    addAccount: storeAddAccount,
    loadAccounts,
    clearAccounts,
  } = useAccountsStore();
  const {
    view,
    setView,
    theme,
    syncResolvedTheme,
    drawerOpen,
    setDrawerOpen,
    setModal,
    subPanelCollapsed,
    translatorDefaults,
  } = useUiStore();

  const updateBanner = useSystemStore((state) => state.updateBanner);
  const dismissUpdateBanner = useSystemStore((state) => state.dismissUpdateBanner);
  const checkForUpdates = useSystemStore((state) => state.checkForUpdates);
  const appInfo = useSystemStore((state) => state.appInfo);

  const [mounted, setMounted] = useState(false);
  const lastFocusCheckRef = useRef(0);
  const lastPlanCheckRef = useRef(0);

  const viewAccounts = useMemo(
    () => (PLATFORM_IDS.includes(view) ? accounts.filter((account) => account.platform === view) : []),
    [accounts, view]
  );
  const viewActiveAccountId = useMemo(
    () => (viewAccounts.some((account) => account.accountId === activeAccountId) ? activeAccountId : null),
    [viewAccounts, activeAccountId]
  );
  const lockedAccountIds = useMemo(
    () => getLockedAccountIds(user, accounts),
    [user, accounts]
  );

  useEffect(() => {
    setMounted(true);
    checkStatus();
    void useSystemStore.getState().loadAppInfo();
    // no auto Tor; just read status + apply live network updates
    void useSystemStore.getState().refreshTorStatus();
    void useSystemStore.getState().loadNetworkState();

    const network = typeof window !== 'undefined' ? window.multix?.network : null;
    let unsubscribe;
    let unsubscribeDowngrade;
    if (network && typeof network.onStatusChanged === 'function') {
      unsubscribe = network.onStatusChanged((snapshot) => {
        useSystemStore.getState().applyNetworkStatus(snapshot);
      });
    }
    if (network && typeof network.onProDowngrade === 'function') {
      unsubscribeDowngrade = network.onProDowngrade((notice) => {
        useUiStore.getState().openModal('proDowngraded', notice || null);
        void useSystemStore.getState().loadNetworkState();
      });
    }
    return () => {
      stopPolling();
      if (unsubscribe) unsubscribe();
      if (unsubscribeDowngrade) unsubscribeDowngrade();
    };
  }, []);

  useEffect(() => {
    if (activated) {
      loadAccounts();
      startPolling();
    } else {
      clearAccounts();
    }
  }, [activated]);

  // Check once on startup and then poll lightly while the app stays open so
  // newly published admin releases appear without a restart.
  useEffect(() => {
    void checkForUpdates();
    const timer = setInterval(() => {
      void checkForUpdates();
    }, UPDATE_CHECK_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [checkForUpdates]);

  // Re-check immediately after login/activation.
  useEffect(() => {
    if (activated) void checkForUpdates();
  }, [activated, checkForUpdates]);

  // Re-check when the window regains focus, capped to once every 30 seconds.
  useEffect(() => {
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFocusCheckRef.current < UPDATE_FOCUS_DEBOUNCE_MS) return;
      lastFocusCheckRef.current = now;
      void checkForUpdates();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [checkForUpdates]);

  // Re-validate plan/subscription status on focus (throttled) so an expired
  // Pro plan locks extra accounts promptly without a manual re-login.
  useEffect(() => {
    const onFocus = () => {
      if (!useAuthStore.getState().activated) return;
      const now = Date.now();
      if (now - lastPlanCheckRef.current < PLAN_FOCUS_THROTTLE_MS) return;
      lastPlanCheckRef.current = now;
      void refreshSubscription();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshSubscription]);

  useEffect(() => {
    syncResolvedTheme();
    if (theme !== 'system') return undefined;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => syncResolvedTheme();
    media.addEventListener('change', handler);
    return () => media.removeEventListener('change', handler);
  }, [theme, syncResolvedTheme]);

  if (!mounted) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-app text-ink-muted">
        <Spinner size="lg" />
      </div>
    );
  }

  if (!activated) return <ActivationView onActivated={() => checkStatus()} />;

  const isPro = isProUser(user);
  const expired = isExpiredUser(user);
  const limit = accountLimit(user);

  const addAccount = (platform) => {
    if (expired) {
      setModal('expired', true);
      return;
    }
    if (!canAddAccount(user, accounts, platform)) {
      setModal('limit', true);
      return;
    }
    const labels = {
      telegram: 'Telegram',
      whatsapp: 'WhatsApp',
      gmail: 'Gmail',
      facebook: 'Facebook',
      messenger: 'Messenger',
      instagram: 'Instagram',
      tiktok: 'TikTok',
      discord: 'Discord',
    };
    const label = labels[platform] || platform;
    const accountId = `${platform}_${Date.now()}`;
    const partitionName = `persist:user_${user?.id || 'device'}_${accountId}`;
    if (accounts.find((account) => account.accountId === accountId)) return;

    if (!window.multix || !window.multix.accounts) {
      console.warn('[renderer] window.multix bridge unavailable');
      return;
    }

    window.multix.accounts
      .create({
        platform,
        accountName: `${label} ${accounts.filter((account) => account.platform === platform).length + 1}`,
        partitionName,
        platformUrl: platformUrl(platform),
      })
      .then(async (res) => {
        if (res && res.success && res.data && res.data.account) {
          let account = res.data.account;
          if (PLATFORMS[platform]?.translatable) {
            const settings = {
              enabled: platform === 'telegram' || platform === 'whatsapp',
              outgoingLanguage: translatorDefaults.outgoingLanguage,
              incomingLanguage: translatorDefaults.incomingLanguage,
            };
            try {
              await window.multix.accounts.translatorSet(account.accountId, settings);
              account = { ...account, translatorSettings: settings };
            } catch (err) {
              console.error('[renderer] default translator save failed:', err);
            }
          }
          storeAddAccount(account);
          setActiveAccountId(account.accountId);
          return;
        }
        if (res && res.code === 'FORBIDDEN') setModal('limit', true);
        else setModal('proRequired', true);
      })
      .catch((err) => {
        console.error('[renderer] account create failed:', err);
        setModal('proRequired', true);
      });
  };

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      clearAccounts();
      setView('dashboard');
    }
  };

  const openUpgradeDashboard = () => {
    try {
      window.multix?.system?.openExternal('https://multix07.com/app/subscription');
    } catch (err) {
      console.error('[renderer] upgrade link failed:', err);
    }
  };

  const refreshPlan = async () => {
    const result = await refreshSubscription();
    const nextUser = (result && result.user) || useAuthStore.getState().user;
    return { ...(result || {}), isPro: isProUser(nextUser) };
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-app">
      <Sidebar isPro={isPro} user={user} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <HeaderBar view={view} setView={setView} isPro={isPro} user={user} />
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
          {view === 'dashboard' && (
            <DashboardView
              user={user}
              accounts={accounts}
              activeAccountId={activeAccountId}
              onSelectAccount={setActiveAccountId}
              onQuickAdd={addAccount}
              isPro={isPro}
            />
          )}
          {view === 'profile' && <ProfileView user={user} />}
          {view === 'settings' && <SettingsView />}
          {PLATFORM_IDS.includes(view) && (
            <div className="flex h-full min-h-0 min-w-0">
              <SubPanel
                platform={view}
                accounts={viewAccounts}
                activeAccountId={viewActiveAccountId}
                onAdd={() => addAccount(view)}
                onSelectAccount={setActiveAccountId}
                canAdd={canAddAccount(user, accounts, view)}
                isPro={isPro}
                limit={limit}
                lockedAccountIds={lockedAccountIds}
                collapsed={subPanelCollapsed}
              />
              <WebviewHost
                activeAccountId={viewActiveAccountId}
                accounts={viewAccounts}
                onAccountChange={setActiveAccountId}
                isPro={isPro}
                lockedAccountIds={lockedAccountIds}
                onRefreshPlan={refreshPlan}
                onRenewPro={openUpgradeDashboard}
              />
              <ToolDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />
            </div>
          )}
        </div>
        <UpdateBanner {...updateBanner} onDismiss={dismissUpdateBanner} />
      </div>
      <Modals
        onProUpgrade={() => setView('settings')}
        onOpenUpgrade={openUpgradeDashboard}
        onLogout={handleLogout}
        welcomeContent={
          <div className="space-y-2">
            <p>Welcome to <strong className="text-ink">MultiX v{appInfo.version || '—'}</strong>. Activate with your invitation code to begin.</p>
            <p>Each account runs in its own isolated session partition. Choose Direct, MultiX VPN (Pro), Tor, or a Custom Proxy — globally or per account. Live translation is available on every plan.</p>
          </div>
        }
      />
    </div>
  );
}
