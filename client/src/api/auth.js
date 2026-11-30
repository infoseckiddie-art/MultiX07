import api, { API_BASE, ADMIN_API_PREFIX, adminHttp } from './client.js';

export const authApi = {
  requestRegisterOtp: (email) => api.post('/auth/register/request-otp', { email }),
  verifyRegisterOtp: (email, otp) => api.post('/auth/register/verify-otp', { email, otp }),
  register: (payload) => api.post('/auth/register', payload),
  login: (payload) => api.post('/auth/login', payload),
  refresh: () => api.post('/auth/refresh'),
  logout: () => api.post('/auth/logout'),
  me: () => api.get('/auth/me'),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  verifyResetOtp: (email, otp) => api.post('/auth/reset-password/verify-otp', { email, otp }),
  resetPassword: (payload) => api.post('/auth/reset-password', payload),
};

export const adminAuthApi = {
  login: (payload) => adminHttp.post(`${ADMIN_API_PREFIX}/auth/login`, payload),
  refresh: () => adminHttp.post(`${ADMIN_API_PREFIX}/auth/refresh`),
  logout: () => adminHttp.post(`${ADMIN_API_PREFIX}/auth/logout`),
};

export { API_BASE, ADMIN_API_PREFIX };
