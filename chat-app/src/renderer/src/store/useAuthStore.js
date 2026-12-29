/* =============================================================
   renderer/store/useAuthStore.js
   Invitation-code activation + desktop session/profile state.
============================================================= */

import { create } from 'zustand';

const SUBSCRIPTION_POLL_MS = 60000;

function bridge() {
  return typeof window !== 'undefined' ? window.multix : null;
}

export const useAuthStore = create((set, get) => ({
  activated: false,
  user: null,
  status: 'idle',
  polling: false,
  offline: false,
  deviceId: null,
  platform: null,
  _pollId: null,

  checkStatus: async () => {
    set({ status: 'checking' });
    const api = bridge();
    if (!api || !api.auth || !api.auth.getSession) {
      set({ activated: false, user: null, status: 'locked' });
      return;
    }

    try {
      const res = await api.auth.getSession();
      if (res && res.success && res.data) {
        const { activated, user, offline, deviceId, platform } = res.data;
        set({
          activated: Boolean(activated),
          user: user || null,
          offline: Boolean(offline),
          deviceId: deviceId || null,
          platform: platform || null,
          status: activated ? 'activated' : 'locked',
        });
        if (activated) get().startPolling();
        else get().stopPolling();
      } else {
        set({ activated: false, user: null, status: 'locked' });
      }
    } catch (err) {
      console.error('[auth] checkStatus failed:', err);
      set({ activated: false, user: null, status: 'locked' });
    }
  },

  refreshSubscription: async () => {
    const api = bridge();
    if (!api || !api.auth || !api.auth.me) {
      return { success: false, error: 'Desktop bridge unavailable.' };
    }

    try {
      const res = await api.auth.me();
      const data = res && res.data;
      if (res && res.success && data && data.activated) {
        const user = data.user || null;
        const offline = Boolean(data.offline);
        set({
          activated: true,
          user,
          offline,
          status: 'activated',
        });
        return { success: true, activated: true, user, offline };
      }
      if (
        res && (
          res.offline
          || res.code === 'NETWORK_ERROR'
          || (data && (data.offline || data.code === 'NETWORK_ERROR'))
        )
      ) {
        set({ offline: true });
        return { success: false, offline: true, activated: get().activated };
      }
      get().lock();
      return { success: false, activated: false };
    } catch (err) {
      console.error('[auth] refreshSubscription failed:', err);
      return { success: false, error: err && err.message ? err.message : 'Plan refresh failed.' };
    }
  },

  startPolling: () => {
    if (get().polling) return;
    const id = setInterval(() => {
      get().refreshSubscription();
    }, SUBSCRIPTION_POLL_MS);
    set({ polling: true, _pollId: id });
  },

  stopPolling: () => {
    const id = get()._pollId;
    if (id) clearInterval(id);
    set({ polling: false, _pollId: null });
  },

  lock: () => {
    get().stopPolling();
    set({ activated: false, user: null, status: 'locked', offline: false });
  },

  activate: async (payload) => {
    const api = bridge();
    if (!api || !api.auth || !api.auth.activate) {
      return { success: false, error: 'Desktop bridge unavailable. Please restart the app.' };
    }

    try {
      const res = await api.auth.activate(payload);
      if (res && res.success && res.data && res.data.user) {
        set({
          activated: true,
          user: res.data.user,
          offline: false,
          status: 'activated',
        });
        get().startPolling();
        return { success: true, user: res.data.user };
      }
      return {
        success: false,
        error: (res && res.error) || 'Invalid invitation code.',
        code: res && res.code,
        offline: Boolean(res && res.offline),
      };
    } catch (err) {
      return { success: false, error: err && err.message ? err.message : 'Activation failed.' };
    }
  },

  logout: async () => {
    get().stopPolling();
    const api = bridge();
    try {
      if (api && api.auth && api.auth.logout) await api.auth.logout();
    } catch (err) {
      console.error('[auth] logout failed:', err);
    }
    set({ activated: false, user: null, status: 'locked', offline: false });
  },
}));
