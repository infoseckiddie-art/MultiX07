/* =============================================================
   renderer/store/useUiStore.js
   Shell UI state: view, theme preference, sub-panel collapse,
   AI drawer, modals and the dismissible update banner.
============================================================= */

import { create } from 'zustand';
import { getStoredTheme, persistTheme, resolveTheme, applyTheme } from '@renderer/utils/theme';

function readBoolean(key, fallback = false) {
  try {
    const value = localStorage.getItem(key);
    return value === null ? fallback : value === 'true';
  } catch {
    return fallback;
  }
}

function readTranslatorDefaults() {
  try {
    const raw = localStorage.getItem('multix.translatorDefaults');
    if (!raw) return { outgoingLanguage: 'en', incomingLanguage: 'my' };
    const parsed = JSON.parse(raw);
    return {
      outgoingLanguage: typeof parsed.outgoingLanguage === 'string' ? parsed.outgoingLanguage : 'en',
      incomingLanguage: typeof parsed.incomingLanguage === 'string' ? parsed.incomingLanguage : 'my',
    };
  } catch {
    return { outgoingLanguage: 'en', incomingLanguage: 'my' };
  }
}

const initialTheme = getStoredTheme();

export const useUiStore = create((set, get) => ({
  view: 'dashboard',
  theme: initialTheme,
  resolvedTheme: resolveTheme(initialTheme),
  drawerOpen: false,
  subPanelCollapsed: readBoolean('multix.subPanelCollapsed', false),
  translatorDefaults: readTranslatorDefaults(),
  modalData: null,

  modals: {
    limit: false,
    expired: false,
    proRequired: false,
    welcome: false,
    deleteConfirm: false,
    logoutConfirm: false,
  },

  setView: (view) => set({ view }),
  setTheme: (theme) => {
    persistTheme(theme);
    const resolvedTheme = applyTheme(theme);
    set({ theme, resolvedTheme });
  },
  syncResolvedTheme: () => {
    const resolvedTheme = applyTheme(get().theme);
    set({ resolvedTheme });
  },
  cycleTheme: () => {
    const order = { light: 'dark', dark: 'system', system: 'light' };
    get().setTheme(order[get().theme] || 'light');
  },
  setDrawerOpen: (open) => set({ drawerOpen: open }),
  toggleDrawer: () => set((state) => ({ drawerOpen: !state.drawerOpen })),
  setSubPanelCollapsed: (collapsed) => {
    try {
      localStorage.setItem('multix.subPanelCollapsed', String(collapsed));
    } catch {
      // Best-effort preference persistence.
    }
    set({ subPanelCollapsed: collapsed });
  },
  setTranslatorDefaults: (partial) => {
    const next = { ...get().translatorDefaults, ...partial };
    try {
      localStorage.setItem('multix.translatorDefaults', JSON.stringify(next));
    } catch {
      // Best-effort preference persistence.
    }
    set({ translatorDefaults: next });
  },

  setModal: (name, open) => set((state) => ({
    modals: { ...state.modals, [name]: open },
    modalData: open ? state.modalData : null,
  })),
  openModal: (name, data = null) => set((state) => ({
    modals: { ...state.modals, [name]: true },
    modalData: data,
  })),
  setModalData: (data) => set({ modalData: data }),

  updateBanner: { show: false, version: '', url: '', notes: '', mandatory: false },
  setUpdateBanner: (banner) => set({ updateBanner: banner }),
  dismissUpdateBanner: () => set((state) => ({ updateBanner: { ...state.updateBanner, show: false } })),
}));
