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
  createRelease: (payload) => api.post(`${base}/releases`, payload),
  updateRelease: (id, payload) => api.patch(`${base}/releases/${id}`, payload),
  deleteRelease: (id) => api.delete(`${base}/releases/${id}`),
  notifications: (id, params) => api.get(`${base}/releases/${id}/notifications`, { params }),

  downloads: () => api.get(`${base}/downloads`),
  auditLogs: (params) => api.get(`${base}/audit-logs`, { params }),
};
