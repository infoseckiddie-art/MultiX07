import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi, adminAuthApi } from '../api/auth.js';
import { setAccessToken } from '../api/client.js';
import { ADMIN_PATH } from '../config.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [initializing, setInitializing] = useState(true);

  const applySession = useCallback((payload) => {
    setAccessToken(payload.accessToken);
    setUser(payload.user);
    return payload.user;
  }, []);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let active = true;
    const isAdminRoute = window.location.pathname.startsWith(ADMIN_PATH);
    (async () => {
      try {
        const { data } = await authApi.refresh();
        if (active) applySession(data.data);
      } catch {
        if (isAdminRoute) {
          try {
            const { data } = await adminAuthApi.refresh();
            if (active) applySession(data.data);
            return;
          } catch {
            // fall through
          }
        }
        if (active) clearSession();
      } finally {
        if (active) setInitializing(false);
      }
    })();
    const expired = () => clearSession();
    window.addEventListener('multix:auth-expired', expired);
    return () => {
      active = false;
      window.removeEventListener('multix:auth-expired', expired);
    };
  }, [applySession, clearSession]);

  const login = useCallback(
    async (credentials) => {
      const { data } = await authApi.login(credentials);
      return applySession(data.data);
    },
    [applySession]
  );

  const register = useCallback(
    async (payload) => {
      const { data } = await authApi.register(payload);
      return applySession(data.data);
    },
    [applySession]
  );

  const adminLogin = useCallback(
    async (credentials) => {
      const { data } = await adminAuthApi.login(credentials);
      return applySession(data.data);
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    const isAdminRoute = window.location.pathname.startsWith(ADMIN_PATH);
    const calls = [authApi.logout()];
    if (isAdminRoute) calls.push(adminAuthApi.logout());
    await Promise.allSettled(calls);
    clearSession();
  }, [clearSession]);

  const updateUser = useCallback((nextUser) => {
    setUser((current) => ({ ...current, ...nextUser }));
  }, []);

  const value = useMemo(
    () => ({
      user,
      initializing,
      isAuthenticated: Boolean(user),
      isAdmin: user?.role === 'admin',
      login,
      register,
      adminLogin,
      logout,
      updateUser,
      setSession: applySession,
      clearSession,
    }),
    [user, initializing, login, register, adminLogin, logout, updateUser, applySession, clearSession]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
