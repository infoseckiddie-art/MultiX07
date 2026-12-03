/* =============================================================
   renderer/store/useAccountsStore.js
   Server-backed connected accounts + local note/translator state.
============================================================= */

import { create } from 'zustand';

function bridge() {
  return typeof window !== 'undefined' ? window.multix : null;
}

export const useAccountsStore = create((set, get) => ({
  accounts: [],
  meta: null,
  activeAccountId: null,
  unreadByAccount: {},
  statusByAccount: {},

  setAccounts: (accounts) => set({ accounts }),
  setMeta: (meta) => set({ meta }),
  addAccount: (account) => set((state) => ({ accounts: [...state.accounts, account] })),
  removeAccount: (accountId) => set((state) => ({
    accounts: state.accounts.filter((a) => a.accountId !== accountId),
    activeAccountId: state.activeAccountId === accountId ? null : state.activeAccountId,
    unreadByAccount: Object.fromEntries(Object.entries(state.unreadByAccount).filter(([k]) => k !== accountId)),
    statusByAccount: Object.fromEntries(Object.entries(state.statusByAccount).filter(([k]) => k !== accountId)),
  })),
  deleteAccount: async (accountId) => {
    const account = get().accounts.find((item) => item.accountId === accountId);
    get().removeAccount(accountId);
    const api = bridge();
    if (!api || !api.accounts || !api.accounts.delete) return { success: false };
    try {
      return await api.accounts.delete({
        accountId,
        partitionName: account && account.partitionName,
      });
    } catch (err) {
      console.error('[accounts] delete failed:', err);
      return { success: false, error: err && err.message };
    }
  },
  setStatus: (accountId, status) => set((state) => {
    if (!accountId) return state;
    if (state.statusByAccount[accountId] === status) return state;
    return { statusByAccount: { ...state.statusByAccount, [accountId]: status } };
  }),
  setActive: (accountId) => set({ activeAccountId: accountId }),
  setNote: (accountId, note) => set((state) => ({
    accounts: state.accounts.map((a) => a.accountId === accountId ? { ...a, note } : a),
  })),
  setTranslatorSettings: (accountId, settings) => set((state) => ({
    accounts: state.accounts.map((a) => a.accountId === accountId ? { ...a, translatorSettings: settings } : a),
  })),
  setUnread: (accountId, n) => set((state) => {
    const next = { ...state.unreadByAccount };
    if (n && n > 0) next[accountId] = n;
    else delete next[accountId];
    return { unreadByAccount: next };
  }),
  platformsWithUnread: () => {
    const { unreadByAccount, accounts } = get();
    const platforms = new Set();
    Object.keys(unreadByAccount).forEach((aid) => {
      const a = accounts.find((x) => x.accountId === aid);
      if (a) platforms.add(a.platform);
    });
    return platforms;
  },

  loadAccounts: async () => {
    const api = bridge();
    if (!api || !api.accounts || !api.accounts.list) return;
    try {
      const res = await api.accounts.list();
      if (res && res.success && res.data) {
        set({
          accounts: res.data.accounts || [],
          meta: res.data.meta || null,
        });
      }
    } catch (err) {
      console.error('[accounts] load failed:', err);
    }
  },

  clearAccounts: () => set({
    accounts: [],
    meta: null,
    activeAccountId: null,
    unreadByAccount: {},
    statusByAccount: {},
  }),
}));
