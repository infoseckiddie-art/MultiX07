import api from './client.js';

export const userApi = {
  updateProfile: (payload) => api.patch('/users/me', payload),
  changePassword: (payload) => api.patch('/users/me/password', payload),
  requestEmailChange: (payload) => api.post('/users/me/email/request-otp', payload),
  verifyEmailChange: (payload) => api.post('/users/me/email/verify', payload),
  sessions: () => api.get('/users/me/sessions'),
  revokeSession: (id) => api.delete(`/users/me/sessions/${id}`),

  accounts: () => api.get('/accounts'),
  createAccount: (payload) => api.post('/accounts', payload),
  updateAccount: (id, payload) => api.patch(`/accounts/${id}`, payload),
  deleteAccount: (id) => api.delete(`/accounts/${id}`),

  subscription: () => api.get('/subscription'),
  redeem: (payload) => api.post('/subscription/redeem', payload),
  contact: () => api.get('/subscription/contact'),
};
