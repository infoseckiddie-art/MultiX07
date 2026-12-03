/* =============================================================
   renderer/App.jsx
   Application shell. View-based routing via Zustand ui store.
============================================================= */

import { useEffect, useMemo, useState } from 'react';
import { useAuthStore } from '@renderer/store/useAuthStore';
import { useAccountsStore } from '@renderer/store/useAccountsStore';
import { useUiStore } from '@renderer/store/useUiStore';
import { useSystemStore } from '@renderer/store/useSystemStore';
import { isProUser, isExpiredUser, canAddAccount, accountLimit } from '@renderer/utils/plan';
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

export default function App() {
  const { activated, user, checkStatus, startPolling, stopPolling, logout } = useAuthStore();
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
    updateBanner,
    dismissUpdateBanner,
  } = useUiStore();

  const [mounted, setMounted] = useState(false);

  const viewAccounts = useMemo(
    () => (PLATFORM_IDS.includes(view) ? accounts.filter((account) => account.platform === view) : []),
    [accounts, view]
  );
  const viewActiveAccountId = useMemo(
    () => (viewAccounts.some((account) => account.accountId === activeAccountId) ? activeAccountId : null),
    [viewAccounts, activeAccountId]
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
    if (network && typeof network.onStatusChanged === 'function') {
      unsubscribe = network.onStatusChanged((snapshot) => {
        useSystemStore.getState().applyNetworkStatus(snapshot);
      });
    }
    return () => { stopPolling(); if (unsubscribe) unsubscribe(); };
  }, []);

  useEffect(() => {
    if (activated) {
      loadAccounts();
      startPolling();
    } else {
      clearAccounts();
    }
  }, [activated]);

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
  const totalAccounts = accounts.length;
  const limit = accountLimit(user);

  const addAccount = (platform) => {
    if (expired) {
      setModal('expired', true);
      return;
    }
    if (!canAddAccount(user, totalAccounts)) {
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
              enabled: platform === 'whatsapp',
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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-app">
      <Sidebar isPro={isPro} user={user} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <HeaderBar view={view} setView={setView} isPro={isPro} user={user} />
        <div className="relative flex-1 overflow-hidden">
          {view === 'dashboard' && (
            <DashboardView
              user={user}
              accounts={accounts}
              activeAccountId={activeAccountId}
              onSelectAccount={setActiveAccountId}
              onQuickAdd={addAccount}
              canAdd={canAddAccount(user, totalAccounts)}
              isPro={isPro}
            />
          )}
          {view === 'profile' && <ProfileView user={user} />}
          {view === 'settings' && <SettingsView isPro={isPro} />}
          {PLATFORM_IDS.includes(view) && (
            <div className="flex h-full min-w-0">
              <SubPanel
                platform={view}
                accounts={viewAccounts}
                activeAccountId={viewActiveAccountId}
                onAdd={() => addAccount(view)}
                onSelectAccount={setActiveAccountId}
                canAdd={canAddAccount(user, totalAccounts)}
                isPro={isPro}
                limit={limit}
                collapsed={subPanelCollapsed}
              />
              <WebviewHost
                activeAccountId={viewActiveAccountId}
                accounts={viewAccounts}
                onAccountChange={setActiveAccountId}
                isPro={isPro}
              />
              <ToolDrawer isOpen={drawerOpen} onClose={() => setDrawerOpen(false)} />
            </div>
          )}
        </div>
        <UpdateBanner {...updateBanner} onDismiss={dismissUpdateBanner} />
      </div>
      <Modals
        isPro={isPro}
        onProUpgrade={() => setView('settings')}
        onLogout={handleLogout}
        welcomeContent={
          <div className="space-y-2">
            <p>Welcome to <strong className="text-ink">MultiX v2.0.0</strong>. Activate with your invitation code to begin.</p>
            <p>Each account runs in its own isolated session partition. Privacy routing is manual: connect Tor, an access key, or a custom proxy only when you choose. Translator is a Pro feature.</p>
          </div>
        }
      />
    </div>
  );
}
