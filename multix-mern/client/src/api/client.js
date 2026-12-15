import axios from 'axios';

export const API_BASE = import.meta.env.VITE_API_URL || '/api/v1';
export const API_ORIGIN = /^https?:\/\//i.test(API_BASE) ? new URL(API_BASE).origin : '';
export const ADMIN_API_PREFIX = import.meta.env.VITE_ADMIN_API_PREFIX || '/api/v1/_ops';

export function resolveApiUrl(path) {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_ORIGIN}${path}`;
}

let accessToken = null;
const refreshPromises = new Map();

export function setAccessToken(token) {
  accessToken = token || null;
}

export function getAccessToken() {
  return accessToken;
}

export const api = axios.create({
  baseURL: API_BASE,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

export const adminHttp = axios.create({
  baseURL: API_ORIGIN || '/',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  if (config.data instanceof FormData) {
    if (typeof config.headers?.delete === 'function') config.headers.delete('Content-Type');
    else delete config.headers['Content-Type'];
  }
  return config;
});
adminHttp.interceptors.request.use((config) => {
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  if (config.data instanceof FormData) {
    if (typeof config.headers?.delete === 'function') config.headers.delete('Content-Type');
    else delete config.headers['Content-Type'];
  }
  return config;
});

function isAdminRequest(url = '') {
  return url.startsWith(ADMIN_API_PREFIX);
}

function refreshTokenFor(url) {
  const admin = isAdminRequest(url);
  const key = admin ? 'admin' : 'user';
  if (refreshPromises.has(key)) return refreshPromises.get(key);

  const endpoint = admin ? `${API_ORIGIN}${ADMIN_API_PREFIX}/auth/refresh` : `${API_BASE}/auth/refresh`;
  const promise = axios
    .post(endpoint, {}, { withCredentials: true })
    .then(({ data }) => {
      const token = data?.data?.accessToken;
      if (token) setAccessToken(token);
      return { token, user: data?.data?.user };
    })
    .finally(() => {
      refreshPromises.delete(key);
    });

  refreshPromises.set(key, promise);
  return promise;
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const url = original?.url || '';
    const skip =
      !original ||
      original._retry ||
      status !== 401 ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/reset-password');

    if (skip) return Promise.reject(error);

    original._retry = true;
    try {
      const { token } = await refreshTokenFor(url);
      if (token) {
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${token}`;
        return api(original);
      }
    } catch (refreshError) {
      setAccessToken(null);
      window.dispatchEvent(new CustomEvent('multix:auth-expired'));
      return Promise.reject(refreshError);
    }
    return Promise.reject(error);
  }
);
adminHttp.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const url = original?.url || '';
    const skip =
      !original ||
      original._retry ||
      status !== 401 ||
      url.includes('/auth/refresh') ||
      url.includes('/auth/login') ||
      url.includes('/auth/register') ||
      url.includes('/auth/forgot-password') ||
      url.includes('/auth/reset-password');

    if (skip) return Promise.reject(error);

    original._retry = true;
    try {
      const { token } = await refreshTokenFor(url);
      if (token) {
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${token}`;
        return adminHttp(original);
      }
    } catch (refreshError) {
      setAccessToken(null);
      window.dispatchEvent(new CustomEvent('multix:auth-expired'));
      return Promise.reject(refreshError);
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(error, fallback = 'Something went wrong') {
  return error?.response?.data?.error?.message || error?.message || fallback;
}

export function getFieldErrors(error) {
  const details = error?.response?.data?.error?.details;
  if (!Array.isArray(details)) return {};
  return details.reduce((acc, item) => {
    if (item?.field) acc[item.field] = item.message;
    return acc;
  }, {});
}

export default api;
