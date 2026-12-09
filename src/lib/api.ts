import type {
  AttendanceRecord,
  AuthSession,
  Employee,
  PayrollOverride,
  PayrollSettings,
  PayrollSlip,
  PublicBranding,
  WhatsAppLog,
  WhatsAppSettingsPublic,
} from '../shared/types.ts';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (HTTP ${res.status}).`);
  }
  return data as T;
}

export const api = {
  getPublicBranding() {
    return apiFetch<{ branding: PublicBranding }>('/api/public/branding');
  },
  login(username: string, password: string) {
    return apiFetch<AuthSession>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
  },
  me() {
    return apiFetch<{ user: Employee }>('/api/auth/me');
  },
  changePassword(oldPassword: string, newPassword: string, confirmPassword: string) {
    return apiFetch<{ message: string }>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ oldPassword, newPassword, confirmPassword }),
    });
  },

  // Employees
  getEmployees() {
    return apiFetch<{ employees: Employee[] }>('/api/employees');
  },
  createEmployee(payload: Record<string, unknown>) {
    return apiFetch<{ employee: Employee }>('/api/employees', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateEmployee(id: string, payload: Record<string, unknown>) {
    return apiFetch<{ employee: Employee }>(`/api/employees/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  deleteEmployee(id: string) {
    return apiFetch<{ message: string }>(`/api/employees/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
  resetEmployeePassword(id: string, newPassword: string) {
    return apiFetch<{ message: string }>(
      `/api/employees/${encodeURIComponent(id)}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify({ newPassword }),
      }
    );
  },
  updateEmployeeAccount(
    id: string,
    payload: {
      noHp?: string;
      aktif?: boolean;
      role?: 'admin' | 'pegawai';
      newPassword?: string;
    }
  ) {
    return apiFetch<{ employee: Employee; message: string }>(
      `/api/employees/${encodeURIComponent(id)}/account`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
  bulkResetEmployeePasswords(employeeIds: string[], newPassword: string) {
    return apiFetch<{ updatedCount: number; message: string }>(
      '/api/employees/bulk-reset-password',
      {
        method: 'POST',
        body: JSON.stringify({ employeeIds, newPassword }),
      }
    );
  },
  importEmployees(rows: Array<Record<string, unknown>>, duplicateMode: 'skip' | 'update') {
    return apiFetch<{
      summary: { imported: number; updated: number; skipped: number; error: number };
      results: Array<{
        rowIndex: number;
        namaLengkap: string;
        noHp: string;
        status: 'imported' | 'updated' | 'skipped' | 'error';
        message: string;
      }>;
    }>('/api/employees/import', {
      method: 'POST',
      body: JSON.stringify({ rows, duplicateMode }),
    });
  },

  // Attendance
  getAttendance(params: {
    bulan?: number;
    tahun?: number;
    unit?: string;
    employeeId?: string;
  }) {
    const qs = new URLSearchParams();
    if (params.bulan) qs.set('bulan', String(params.bulan));
    if (params.tahun) qs.set('tahun', String(params.tahun));
    if (params.unit && params.unit !== 'Semua') qs.set('unit', params.unit);
    if (params.employeeId) qs.set('employeeId', params.employeeId);
    return apiFetch<{ records: AttendanceRecord[] }>(`/api/attendance?${qs.toString()}`);
  },
  saveAttendance(payload: Record<string, unknown>) {
    return apiFetch<{ record: AttendanceRecord }>('/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  updateAttendance(id: string, payload: Record<string, unknown>) {
    return apiFetch<{ record: AttendanceRecord }>(
      `/api/attendance/${encodeURIComponent(id)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    );
  },
  deleteAttendance(id: string) {
    return apiFetch<{ message: string }>(`/api/attendance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  // Payroll
  getPayrollSettings() {
    return apiFetch<{ settings: PayrollSettings }>('/api/payroll/settings');
  },
  updatePayrollSettings(payload: Partial<PayrollSettings>) {
    return apiFetch<{ settings: PayrollSettings }>('/api/payroll/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  getPayrollSlips(params: { bulan: number; tahun: number; unit?: string }) {
    const qs = new URLSearchParams({
      bulan: String(params.bulan),
      tahun: String(params.tahun),
    });
    if (params.unit && params.unit !== 'Semua') qs.set('unit', params.unit);
    return apiFetch<{ slips: PayrollSlip[]; bulan: number; tahun: number }>(
      `/api/payroll/slips?${qs.toString()}`
    );
  },
  savePayrollOverride(payload: PayrollOverride) {
    return apiFetch<{ slip: PayrollSlip }>('/api/payroll/override', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  generatePayroll(bulan: number, tahun: number, finalize = true) {
    return apiFetch<{ message: string; slips: PayrollSlip[] }>('/api/payroll/generate', {
      method: 'POST',
      body: JSON.stringify({ bulan, tahun, finalize }),
    });
  },

  // WhatsApp
  getWhatsAppSettings() {
    return apiFetch<{ settings: WhatsAppSettingsPublic }>('/api/whatsapp/settings');
  },
  updateWhatsAppSettings(payload: Record<string, unknown>) {
    return apiFetch<{ settings: WhatsAppSettingsPublic }>('/api/whatsapp/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  sendWhatsAppSlips(bulan: number, tahun: number, employeeIds?: string[]) {
    return apiFetch<{
      summary: { terkirim: number; menunggu: number; gagal: number };
      logs: WhatsAppLog[];
    }>('/api/whatsapp/send', {
      method: 'POST',
      body: JSON.stringify({ bulan, tahun, employeeIds }),
    });
  },
  getWhatsAppLogs(bulan?: number, tahun?: number) {
    const qs = new URLSearchParams();
    if (bulan) qs.set('bulan', String(bulan));
    if (tahun) qs.set('tahun', String(tahun));
    return apiFetch<{ logs: WhatsAppLog[] }>(`/api/whatsapp/logs?${qs.toString()}`);
  },
};
