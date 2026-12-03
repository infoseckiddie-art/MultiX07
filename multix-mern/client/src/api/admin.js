import { adminHttp as api, ADMIN_API_PREFIX } from './client.js';

const base = ADMIN_API_PREFIX;

export const adminApi = {
  stats: () => api.get(`${base}/stats`),

  users: (params) => api.get(`${base}/users`, { params }),
  updateUser: (id, payload) => api.patch(`${base}/users/${id}`, payload),
  deleteUser: (id) => api.delete(`${base}/users/${id}`),

  plans: () => api.get(`${base}/plans`),
  createPlan: (payload) => api.post(`${base}/plans`, payload),
  updatePlan: (id, payload) => api.patch(`${base}/plans/${id}`, payload),
  deletePlan: (id) => api.delete(`${base}/plans/${id}`),

  inviteCodes: (params) => api.get(`${base}/invite-codes`, { params }),
  createInviteCode: (payload) => api.post(`${base}/invite-codes`, payload),
  updateInviteCode: (id, payload) => api.patch(`${base}/invite-codes/${id}`, payload),
  deleteInviteCode: (id) => api.delete(`${base}/invite-codes/${id}`),

  ads: () => api.get(`${base}/ads`),
  createAd: (payload) => api.post(`${base}/ads`, payload),
  updateAd: (id, payload) => api.patch(`${base}/ads/${id}`, payload),
  deleteAd: (id) => api.delete(`${base}/ads/${id}`),

  feedback: (params) => api.get(`${base}/feedbacks`, { params }),
  updateFeedback: (id, payload) => api.patch(`${base}/feedbacks/${id}`, payload),
  deleteFeedback: (id) => api.delete(`${base}/feedbacks/${id}`),

  accounts: (params) => api.get(`${base}/accounts`, { params }),

  releases: () => api.get(`${base}/releases`),
  createRelease: (payload, config) => api.post(`${base}/releases`, payload, config),
  updateRelease: (id, payload, config) => api.patch(`${base}/releases/${id}`, payload, config),
  deleteRelease: (id, params) => api.delete(`${base}/releases/${id}`, { params }),
  setLatestRelease: (id) => api.post(`${base}/releases/${id}/set-latest`),
  downloadRelease: (id) => api.get(`${base}/releases/${id}/download`, { responseType: 'blob' }),
  notifications: (id, params) => api.get(`${base}/releases/${id}/notifications`, { params }),

  downloads: () => api.get(`${base}/downloads`),
  auditLogs: (params) => api.get(`${base}/audit-logs`, { params }),

  landing: () => api.get(`${base}/landing`),
  updateLandingSectionOrder: (payload) => api.patch(`${base}/landing/section-order`, payload),
  updateLandingSection: (key, payload) => api.patch(`${base}/landing/sections/${key}`, payload),
  createLandingItem: (collection, payload) => api.post(`${base}/landing/items/${collection}`, payload),
  updateLandingItem: (collection, id, payload) => api.patch(`${base}/landing/items/${collection}/${id}`, payload),
  deleteLandingItem: (collection, id) => api.delete(`${base}/landing/items/${collection}/${id}`),
  reorderLandingItems: (collection, ids) => api.patch(`${base}/landing/items/${collection}/reorder`, { ids }),
  resetLanding: (payload) => api.post(`${base}/landing/reset`, payload),
};
