function normalizePath(value, fallback) {
  const path = (value || fallback || '').trim();
  if (!path) return fallback;
  return path.startsWith('/') ? path.replace(/\/$/, '') : `/${path.replace(/\/$/, '')}`;
}

export const APP_NAME = import.meta.env.VITE_APP_NAME || 'MultiX 07';
export const ADMIN_PATH = normalizePath(import.meta.env.VITE_ADMIN_PATH, '/portal');
export const ADMIN_API_PREFIX = import.meta.env.VITE_ADMIN_API_PREFIX || '/api/v1/_ops';
