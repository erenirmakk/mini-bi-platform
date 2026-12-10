import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || `http://${window.location.hostname}:18000`,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('minibi_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem('minibi_token');
      localStorage.removeItem('minibi_user');
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(err);
  }
);

export const enterpriseApi = {
  // Oturum & Profil
  getMe: () => api.get('/api/auth/me').then((r) => r.data),
  logout: () => api.post('/api/auth/logout').then((r) => r.data),

  // Daire Başkanlığı / Birim Yönetimi
  listDepartments: () => api.get('/api/auth/departments').then((r) => r.data),
  createDepartment: (payload) => api.post('/api/auth/departments', payload).then((r) => r.data),
  updateDepartment: (id, payload) => api.put(`/api/auth/departments/${id}`, payload).then((r) => r.data),
  deleteDepartment: (id) => api.delete(`/api/auth/departments/${id}`),

  // Kullanıcı & Yetki Yönetimi (Admin)
  listUsers: () => api.get('/api/auth/users').then((r) => r.data),
  createUser: (payload) => api.post('/api/auth/users', payload).then((r) => r.data),
  updateUser: (id, payload) => api.put(`/api/auth/users/${id}`, payload).then((r) => r.data),
  deleteUser: (id) => api.delete(`/api/auth/users/${id}`),

  // Denetim İzi (Audit Logs - Admin)
  listAuditLogs: (params = {}) => api.get('/api/auth/audit-logs', { params }).then((r) => r.data),

  // Paket 4A: Yayın Akışı & Hafif Veri Kataloğu
  getDatasourceUsage: (dsId) => api.get(`/api/datasources/${dsId}/usage`).then((r) => r.data),
  updateReportStatus: (reportId, status) =>
    api.patch(`/api/reports/${reportId}/status`, { status }).then((r) => r.data),
  updateDashboardStatus: (dashboardId, status) =>
    api.patch(`/api/dashboards/${dashboardId}/status`, { status }).then((r) => r.data),
};

export default api;