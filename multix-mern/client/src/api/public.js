import axios from 'axios';
import api, { resolveApiUrl } from './client.js';

export const publicApi = {
  plans: () => api.get('/plans'),
  activeAds: () => api.get('/ads/active'),
  releases: () => api.get('/releases'),
  latestReleases: () => axios.get(resolveApiUrl('/api/releases/latest')),
  latestRelease: (platform = 'windows') => api.get('/releases/latest', { params: { platform } }),
  latestReleasesByPlatform: () => api.get('/releases/latest/platforms'),
  latestDownloadUrl: (platform = 'windows') =>
    resolveApiUrl(`/api/releases/latest/download?platform=${encodeURIComponent(platform)}`),
  checkRelease: (platform, currentVersion) => api.get('/releases/check', { params: { platform, currentVersion } }),
  notifyRelease: (id, email) => api.post(`/releases/${id}/notify`, { email }),
  trackDownloadInterest: (id) => api.post(`/releases/${id}/download-interest`),
  feedback: (payload) => api.post('/feedback', payload),
  health: () => api.get('/health'),
  landing: () => api.get('/landing'),
};
