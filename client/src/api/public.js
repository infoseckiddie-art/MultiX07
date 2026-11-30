import api from './client.js';

export const publicApi = {
  plans: () => api.get('/plans'),
  activeAds: () => api.get('/ads/active'),
  releases: () => api.get('/releases'),
  latestRelease: () => api.get('/releases/latest'),
  notifyRelease: (id, email) => api.post(`/releases/${id}/notify`, { email }),
  trackDownloadInterest: (id) => api.post(`/releases/${id}/download-interest`),
  feedback: (payload) => api.post('/feedback', payload),
  health: () => api.get('/health'),
  landing: () => api.get('/landing'),
};
