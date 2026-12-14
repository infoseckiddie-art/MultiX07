/* =============================================================
   main/services/apiClient.js
   MultiX desktop API client for the multix-mern backend.

   All responses use the server envelope:
     { success: true, data: ... }
     { success: false, error: { code, message } }
============================================================= */

const { z } = require('zod');
const { isSecureOrLoopbackUrl } = require('../urlSecurity');

const UserSchema = z
  .object({
    id: z.string(),
    username: z.string(),
    email: z.string(),
    inviteCode: z.string(),
    planSlug: z.string(),
    planTitle: z.string().optional().default('Basic'),
    subscriptionPlan: z.string().optional().default('Free'),
    subscriptionExpiresAt: z.string().nullable().optional().default(null),
    maxAccounts: z.number().optional().default(3),
    createdAt: z.string().optional(),
  })
  .passthrough();

const ActivateResponseSchema = z.object({
  accessToken: z.string(),
  user: UserSchema,
});

const MeResponseSchema = z.object({ user: UserSchema });

const AccountSchema = z
  .object({
    _id: z.string().optional(),
    id: z.string().optional(),
    platform: z.string().optional().default(''),
    accountName: z.string(),
    partitionName: z.string(),
    platformUrl: z.string().optional().default(''),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .passthrough();

class ApiClientError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

function normalizeAds(value) {
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.ads)) return value.ads;
  if (value && Array.isArray(value.data)) return value.data;
  return [];
}

function resolveAbsoluteUrl(value, baseUrl) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href;
  } catch {
    // Relative path, resolve against the configured API base below.
  }
  try {
    return new URL(raw, baseUrl).href;
  } catch {
    return raw;
  }
}

function normalizeUpdate(value, platform, baseUrl = '') {
  const data = value && value.data ? value.data : value;
  if (!data) return { updateAvailable: false, hasUpdate: false, platform };
  const hasUpdate = Boolean(data.hasUpdate ?? data.updateAvailable);
  return {
    platform,
    latestVersion: data.latestVersion || data.version || null,
    currentVersion: data.currentVersion || null,
    hasUpdate,
    updateAvailable: hasUpdate,
    releaseId: data.releaseId || data._id || null,
    releaseNotes: data.releaseNotes || data.changelog || null,
    isMandatory: Boolean(data.isMandatory),
    downloadUrl: resolveAbsoluteUrl(data.downloadUrl, baseUrl),
    downloadFileName: data.downloadFileName || null,
    fileSize: data.fileSize || 0,
    changelog: data.releaseNotes || data.changelog || null,
    releasedAt: data.publishedAt || data.releasedAt || null,
    publishedAt: data.publishedAt || data.releasedAt || null,
    sha256: data.sha256 || data.sha256Checksum || null,
  };
}

class ApiClient {
  constructor({ baseUrl, updateBaseUrl, sessionStore }) {
    this.baseUrl = String(baseUrl || '').replace(/\/$/, '');
    this.updateBaseUrl = String(updateBaseUrl || baseUrl || '').replace(/\/$/, '');
    this.sessionStore = sessionStore;
  }

  headers(extra = {}) {
    const tokens = this.sessionStore.getTokens();
    const headers = { 'Content-Type': 'application/json', ...extra };
    if (tokens && tokens.accessToken) {
      headers.Authorization = `Bearer ${tokens.accessToken}`;
    }
    return headers;
  }

  async requestEnvelope(input, init = {}) {
    let url = input;
    if (typeof input === 'string' && !/^https?:\/\//i.test(input)) {
      url = `${this.baseUrl}${input}`;
    }

    // Never send a Bearer token over plaintext, except to loopback hosts so a
    // locally built app can talk to a local backend. Non-loopback HTTP is
    // always rejected, and redirects are never followed.
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new ApiClientError('Invalid API URL', 0, 'INVALID_URL');
    }
    if (!isSecureOrLoopbackUrl(parsedUrl.href)) {
      throw new ApiClientError('API requests must use HTTPS', 0, 'INSECURE_TRANSPORT');
    }

    const response = await fetch(url, {
      ...init,
      redirect: 'error',
      headers: { ...this.headers(), ...(init.headers || {}) },
    });

    let body;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      body = await response.json();
    } else {
      body = await response.text();
    }

    const isEnvelope = body && typeof body === 'object' && 'success' in body;

    if (!response.ok) {
      const error = isEnvelope ? body.error : null;
      throw new ApiClientError(
        (error && error.message) || (body && body.message) || `Request failed (${response.status})`,
        response.status,
        (error && error.code) || (body && body.code) || `HTTP_${response.status}`
      );
    }

    if (isEnvelope) {
      if (!body.success) {
        const error = body.error || {};
        throw new ApiClientError(
          error.message || 'Request failed',
          response.status,
          error.code || 'REQUEST_FAILED'
        );
      }
      return body;
    }

    return { success: true, data: body };
  }

  async request(input, init = {}) {
    const envelope = await this.requestEnvelope(input, init);
    return envelope.data;
  }

  async activate({ inviteCode, deviceId, deviceName, platform, appVersion }) {
    const data = await this.request('/desktop/activate', {
      method: 'POST',
      body: JSON.stringify({ inviteCode, deviceId, deviceName, platform, appVersion }),
    });
    return ActivateResponseSchema.parse(data);
  }

  async me() {
    const data = await this.request('/desktop/me');
    return MeResponseSchema.parse(data);
  }

  async logout() {
    try {
      await this.request('/desktop/logout', { method: 'POST' });
    } finally {
      this.sessionStore.clearTokens();
      this.sessionStore.clearUser();
      this.sessionStore.clearLicense();
    }
  }

  async accounts() {
    const envelope = await this.requestEnvelope('/desktop/accounts');
    return {
      accounts: z.array(AccountSchema).parse(envelope.data || []),
      meta: envelope.meta || {},
    };
  }

  async createAccount(payload) {
    const data = await this.request('/desktop/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return AccountSchema.parse(data);
  }

  async deleteAccount({ id, partitionName } = {}) {
    const data = await this.request('/desktop/accounts', {
      method: 'DELETE',
      body: JSON.stringify({
        ...(id ? { id } : {}),
        ...(partitionName ? { partitionName } : {}),
      }),
    });
    return data;
  }

  async translate({ text, targetLang, sourceLang, tone, context } = {}) {
    const data = await this.request('/desktop/translate', {
      method: 'POST',
      body: JSON.stringify({
        text,
        targetLang,
        sourceLang: sourceLang || 'auto',
        tone: tone || 'auto',
        context: Array.isArray(context) ? context : [],
      }),
      signal: AbortSignal.timeout(12000),
    });
    return data;
  }

  async translateStatus() {
    const data = await this.request('/desktop/translate/status', {
      signal: AbortSignal.timeout(8000),
    });
    return data;
  }

  async ads() {
    const data = await this.request('/ads/active');
    return normalizeAds(data);
  }

  async updates({ platform, currentVersion }) {
    const base = this.updateBaseUrl || this.baseUrl;
    try {
      const data = await this.request(
        `${base}/releases/check?platform=${encodeURIComponent(platform)}&currentVersion=${encodeURIComponent(
          currentVersion || ''
        )}`
      );
      return normalizeUpdate(data, platform, base);
    } catch (err) {
      const message = err && err.message ? String(err.message) : '';
      if (
        (err && err.status === 404) ||
        /no releases published yet/i.test(message)
      ) {
        return { updateAvailable: false, platform };
      }
      throw err;
    }
  }
}

module.exports = { ApiClient, ApiClientError, UserSchema, normalizeAds, normalizeUpdate };
