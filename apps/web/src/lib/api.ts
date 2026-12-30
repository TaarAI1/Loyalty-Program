import axios from 'axios';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001/api';

export const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    const message =
      err.response?.data?.message ?? err.response?.data?.error ?? err.message ?? 'Request failed';
    const requestUrl = String(err.config?.url ?? '');
    const isLoginRequest = requestUrl.includes('/auth/login');
    if (err.response?.status === 401 && typeof window !== 'undefined' && !isLoginRequest) {
      localStorage.removeItem('loyalty_token');
      localStorage.removeItem('loyalty_user');
      localStorage.removeItem('loyalty_portal');
      window.location.href = window.location.pathname.startsWith('/admin') ? '/admin/login' : '/login';
    }
    return Promise.reject(new Error(Array.isArray(message) ? message.join(', ') : message));
  },
);

// Dashboard
export const dashboardApi = {
  getMetrics: () => api.get('/dashboard/metrics').then((r) => r.data),
  getPointsTrend: (days = 30) => api.get(`/dashboard/points-trend?days=${days}`).then((r) => r.data),
  getTierDistribution: () => api.get('/dashboard/tier-distribution').then((r) => r.data),
  getRecentTransactions: (limit = 10) =>
    api.get(`/dashboard/recent-transactions?limit=${limit}`).then((r) => r.data),
  getTopCustomers: (limit = 10) =>
    api.get(`/dashboard/top-customers?limit=${limit}`).then((r) => r.data),
};

// Customers
export const customersApi = {
  getAll: (params: Record<string, unknown>) =>
    api.get('/customers', { params }).then((r) => r.data),
  getOne: (id: string) => api.get(`/customers/${id}`).then((r) => r.data),
  getStores: (): Promise<string[]> =>
    api.get('/customers/meta/stores').then((r) => r.data),
  getHistory: (id: string, params: Record<string, unknown>) =>
    api.get(`/customers/${id}/history`, { params }).then((r) => r.data),
  getLedger: (id: string, params: Record<string, unknown>) =>
    api.get(`/customers/${id}/points-ledger`, { params }).then((r) => r.data),
  update: (id: string, data: Record<string, unknown>) =>
    api.put(`/customers/${id}`, data).then((r) => r.data),
  sendNotification: (id: string, data: { template_name: string; message?: string; sms_invoice?: string; sms_no?: string }) =>
    api.post(`/customers/${id}/notify`, data).then((r) => r.data),
  awardPoints: (id: string, data: { points: number; reason: string }) =>
    api.post(`/customers/${id}/award-points`, data).then((r) => r.data),
  getTransactionItems: (customerId: string, txId: string) =>
    api.get(`/customers/${customerId}/transactions/${txId}/items`).then((r) => r.data),
  getActivity: (id: string) => api.get(`/customers/${id}/activity`).then((r) => r.data),
  getNotes: (id: string) => api.get(`/customers/${id}/notes`).then((r) => r.data),
  addNote: (id: string, body: string, addedBy?: string) =>
    api.post(`/customers/${id}/notes`, { body, addedBy }).then((r) => r.data),
  deleteNote: (customerId: string, noteId: number) =>
    api.delete(`/customers/${customerId}/notes/${noteId}`).then((r) => r.data),
};

// Configuration
export const configApi = {
  getTiers: () => api.get('/configuration/loyalty-tiers').then((r) => r.data),
  upsertTier: (data: Record<string, unknown>) =>
    api.put('/configuration/loyalty-tiers', data).then((r) => r.data),
  deleteTier: (id: number) => api.delete(`/configuration/loyalty-tiers/${id}`).then((r) => r.data),
  getWhatsApp: () => api.get('/configuration/whatsapp').then((r) => r.data),
  updateWhatsApp: (data: Record<string, unknown>) =>
    api.put('/configuration/whatsapp', data).then((r) => r.data),
  testWhatsApp: (data: { to: string; template_name: string }) =>
    api.post('/configuration/whatsapp/test', data).then((r) => r.data),
  getSms: () => api.get('/configuration/sms').then((r) => r.data),
  updateSms: (data: Record<string, unknown>) =>
    api.put('/configuration/sms', data).then((r) => r.data),
  getEmail: () => api.get('/configuration/email').then((r) => r.data),
  updateEmail: (data: Record<string, unknown>) =>
    api.put('/configuration/email', data).then((r) => r.data),
  testEmail: (to?: string) => api.post('/configuration/test-email', { to }).then((r) => r.data),
  verifySmtp: () => api.post('/configuration/verify-smtp').then((r) => r.data),
  triggerForensicAlert: () => api.post('/configuration/trigger-forensic-alert').then((r) => r.data),
  getEmailLogs: () => api.get('/configuration/email-logs').then((r) => r.data),
  getRetailProStores: () =>
    api.get('/configuration/retailpro/stores').then((r) => r.data) as Promise<
      { sid: string; store_name: string; store_number: string; store_code: string }[]
    >,
  getOracleConfig: () =>
    api.get('/configuration/oracle').then((r) => r.data) as Promise<{
      host: string; port: number; dbUser: string; service: string; subsidiarySid: string | null; password: string;
    }>,
  saveOracleConfig: (data: {
    host: string; port: number; dbUser: string; password?: string; service: string; subsidiarySid?: string;
  }) => api.post('/configuration/oracle', data).then((r) => r.data),
  testOracleConnection: (data: {
    host: string; port: number; dbUser: string; password?: string; service: string;
  }) => api.post('/configuration/oracle/test', data).then((r) => r.data) as Promise<{ success: boolean; message: string }>,
};

// Reports
export const reportsApi = {
  getFilters: () => api.get('/reports/filters').then((r) => r.data),
  customerTierWise: (params: Record<string, unknown>) =>
    api.get('/reports/customer-tier', { params }).then((r) => r.data),
  birthdayResponse: (params: Record<string, unknown>) =>
    api.get('/reports/birthday-response', { params }).then((r) => r.data),
  topCustomers: (params: Record<string, unknown>) =>
    api.get('/reports/top-customers', { params }).then((r) => r.data),
  loyaltySalesDetail: (params: Record<string, unknown>) =>
    api.get('/reports/loyalty-sales', { params }).then((r) => r.data),
  forensicReport: (params: Record<string, unknown>) =>
    api.get('/reports/forensic', { params }).then((r) => r.data),
};

// Notifications
export const notificationsApi = {
  getAll: (params: Record<string, unknown>) =>
    api.get('/notifications', { params }).then((r) => r.data),
  getStats: () => api.get('/notifications/stats').then((r) => r.data),
  resend: (id: string | number) => api.post(`/notifications/${id}/resend`).then((r) => r.data),
};

// Webhook Logs
export const webhookLogsApi = {
  getLogs: (params: { page?: number; limit?: number; mobile?: string }) =>
    api.get('/webhooks/logs', { params }).then((r) => r.data),
};

// Segments
export const segmentsApi = {
  getCustomers: (params: Record<string, unknown>) =>
    api.get('/segments/customers', { params }).then((r) => r.data),
  recalculate: () =>
    api.post('/segments/recalculate').then((r) => r.data) as Promise<{ updated: number }>,
};

export const tenantsApi = {
  getAll: () => api.get('/tenants').then((r) => r.data),
  getOne: (id: string) => api.get(`/tenants/${id}`).then((r) => r.data),
  create: (data: {
    name: string;
    slug: string;
    adminUsername: string;
    adminPassword: string;
    licenseStartsAt?: string;
    licenseEndsAt?: string;
  }) => api.post('/tenants', data).then((r) => r.data),
  update: (id: string, data: {
    name?: string;
    status?: string;
    licenseStartsAt?: string;
    licenseEndsAt?: string;
  }) => api.patch(`/tenants/${id}`, data).then((r) => r.data),
};

export const platformUsersApi = {
  getAll: () => api.get('/platform-users').then((r) => r.data),
  getOne: (id: number) =>
    api.get(`/platform-users/${id}`).then((r) => r.data) as Promise<{
      id: number;
      username: string;
      role: string;
      password: string;
    }>,
  create: (data: { username: string; password: string }) =>
    api.post('/platform-users', data).then((r) => r.data),
  update: (id: number, data: { username?: string; password?: string; isActive?: boolean }) =>
    api.patch(`/platform-users/${id}`, data).then((r) => r.data),
  remove: (id: number) => api.delete(`/platform-users/${id}`).then((r) => r.data),
};

// Users
export const usersApi = {
  getAll: () => api.get('/users').then((r) => r.data),
  getOne: (id: number) =>
    api.get(`/users/${id}`).then((r) => r.data) as Promise<{
      id: number;
      username: string;
      role: string;
      password: string;
    }>,
  create: (data: { username: string; password: string; role: string }) =>
    api.post('/users', data).then((r) => r.data),
  update: (id: number, data: { username?: string; password?: string; role?: string; isActive?: boolean }) =>
    api.patch(`/users/${id}`, data).then((r) => r.data),
  remove: (id: number) => api.delete(`/users/${id}`).then((r) => r.data),
};

// Forms
export const formsApi = {
  // Questions
  getQuestions: () => api.get('/forms/questions').then((r) => r.data),
  createQuestion: (data: { text: string; questionType: string; options?: string[]; status?: string }) =>
    api.post('/forms/questions', data).then((r) => r.data),
  updateQuestion: (id: number, data: { text?: string; questionType?: string; options?: string[]; status?: string }) =>
    api.put(`/forms/questions/${id}`, data).then((r) => r.data),
  deleteQuestion: (id: number) => api.delete(`/forms/questions/${id}`).then((r) => r.data),
  // Forms
  getForms: () => api.get('/forms').then((r) => r.data),
  createForm: (data: { name: string; questionIds: number[]; status?: string; type?: string }) =>
    api.post('/forms', data).then((r) => r.data),
  updateForm: (id: number, data: { name?: string; status?: string; questionIds?: number[] }) =>
    api.put(`/forms/${id}`, data).then((r) => r.data),
  deleteForm: (id: number) => api.delete(`/forms/${id}`).then((r) => r.data),
  // Devices
  getDevices: (params?: { store?: string; deviceType?: string }) =>
    api.get('/forms/devices', { params }).then((r) => r.data),
  createDevice: (data: { name: string; deviceType: string; store?: string }) =>
    api.post('/forms/devices', data).then((r) => r.data),
  updateDevice: (id: number, data: { name?: string; deviceType?: string; store?: string; isActive?: boolean }) =>
    api.put(`/forms/devices/${id}`, data).then((r) => r.data),
  deleteDevice: (id: number) => api.delete(`/forms/devices/${id}`).then((r) => r.data),
  getStores: () => api.get('/configuration/stores').then((r) => r.data as { store_no: string; store_name: string }[]),
  // Assignments
  getAssignments: () => api.get('/forms/assignments').then((r) => r.data),
  assignForm: (data: { formId: number; deviceIds: number[] }) =>
    api.post('/forms/assignments', data).then((r) => r.data),
  deleteAssignment: (id: number) => api.delete(`/forms/assignments/${id}`).then((r) => r.data),
  activateAssignment: (id: number) => api.put(`/forms/assignments/${id}/activate`).then((r) => r.data),
  // Web feedback
  getWebFeedback: () => api.get('/forms/web/responses').then((r) => r.data),
  getWebFeedbackResponse: (id: number) => api.get(`/forms/web/responses/${id}`).then((r) => r.data),
  getKioskFeedbackResponse: (id: number) => api.get(`/forms/kiosk/responses/${id}`).then((r) => r.data),
  // Web forms
  getWebForms: () => api.get('/forms?type=web').then((r) => r.data),
  activateWebForm: (id: number) => api.put(`/forms/${id}/activate-web`).then((r) => r.data),
  getActiveWebForm: () => api.get('/forms/web/active').then((r) => r.data),
  getWebCustomer: (retailproId: string) => api.get(`/forms/web/customer?retailpro_id=${encodeURIComponent(retailproId)}`).then((r) => r.data),
};
