import { Capacitor } from '@capacitor/core';
import { registerEmployeeAvatars } from '../components/admin/Avatar';
// Central place for every call to the backend (server/ folder ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â Express + MongoDB).
// Change VITE_API_URL in your .env file if the backend runs somewhere other than localhost:5000.

import {
  Office,
  Shift,
  Employee,
  AttendanceRecord,
  LeaveRequest,
  RegularizationRequest,
  ExpenseClaim,
  Recovery,
  AuditLogEntry,
  AttendancePolicy,
  AdminMessage,
  InboxMessage,
  EmployeeDocument,
  EmployeeDocType,
  LeaveBalance,
  ClientVisit,
  SalarySlip,
  SlipDetails,
  CompanyInfo,
  MonthlySummaryRow,
} from '../types';
import { getToken, clearToken, AUTH_EXPIRED_EVENT } from './auth';
import type { MailAccountInfo, MailAccountInput, MailFolder, MailListResponse, MailDetail, SendMailPayload } from './mailTypes';

// Backend ka address:
//  1) .env me VITE_API_URL ho to wahi
//  2) site laptop par (localhost) khuli ho to laptop ka backend  ()
//  3) baaki sab jagah (AWS website, phone ka app) AWS ka backend
let DYNAMIC_API_URL = 'https://mouth-merry-sponsors-democrats.trycloudflare.com';
export function getBaseUrl() {
  if (typeof window !== 'undefined' && !Capacitor.isNativePlatform() && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
    return 'http://localhost:5000';
  }
  return localStorage.getItem('geoattend_dynamic_api') || DYNAMIC_API_URL;
}
export function setDynamicApiUrl(url: string) {
  if (url && url.startsWith('http')) {
    DYNAMIC_API_URL = url;
    localStorage.setItem('geoattend_dynamic_api', url);
  }
}
export const BASE_URL = getBaseUrl();

async function request<T>(path: string, options?: RequestInit, withAuth = true): Promise<T> {
  const token = withAuth ? getToken() : null;
  const res = await fetch(`${getBaseUrl()}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    // Token expire ho gaya ya galat hai: login page par wapas bhejo
    if (res.status === 401 && token) {
      clearToken();
      window.dispatchEvent(new Event(AUTH_EXPIRED_EVENT));
    }
    const body = await res.json().catch(() => ({}));
    if (!body.error && res.status === 404) {
      // JSON jawab nahi aaya = server ko ye route pata hi nahi: server ka naya code deploy nahi hua
      throw new Error('Server me ye feature abhi nahi hai (404). Backend ka naya code deploy karke server restart karo.');
    }
    throw new Error(body.error || `Request failed: ${res.status} ${getBaseUrl()}${path}`);
  }
  return res.json();
}

// Server photo ka path deta hai (/api/photos/<token>); use poora link bana do taaki <img> me dikhe
export const resolveAvatar = (avatar?: string) =>
  avatar && avatar.startsWith('/') ? `${getBaseUrl()}${avatar}` : avatar || '';
const withAvatar = <T extends { avatar?: string }>(e: T): T => ({ ...e, avatar: resolveAvatar(e.avatar) });

// ---- Employees ----
export const getEmployees = () => request<Employee[]>('/api/employees').then((l) => l.map(withAvatar));
export const addEmployeeApi = (employee: Employee) =>
  request<Employee>('/api/employees', { method: 'POST', body: JSON.stringify(employee) }).then(withAvatar);
// Admin: employee ki profile photo (employee ke app me bhi wahi dikhegi)
export const uploadEmployeePhotoApi = (employeeId: string, photo: { photoBase64: string; photoMime: string }) =>
  request<Employee>(`/api/employees/${employeeId}/photo`, { method: 'PUT', body: JSON.stringify(photo) }).then(withAvatar);
export const deleteEmployeePhotoApi = (employeeId: string) =>
  request<Employee>(`/api/employees/${employeeId}/photo`, { method: 'DELETE' }).then(withAvatar);
// Admin: employee ki details badlo (naam, post, shift, salary, bank...). Sirf bheji hui fields badalti hain.
export const updateEmployeeApi = (employeeId: string, patch: Record<string, unknown>) =>
  request<Employee>(`/api/employees/${employeeId}`, { method: 'PUT', body: JSON.stringify(patch) }).then(withAvatar);
export const updateEmployeeStatusApi = (
  employeeId: string,
  status: 'ACTIVE' | 'INACTIVE',
  reason?: string
) =>
  request<Employee>(`/api/employees/${employeeId}/status`, {
    method: 'PUT',
    body: JSON.stringify({ status, reason }),
  });

export const deleteEmployeeApi = (employeeId: string, confirmEmpId: string) =>
  request<{
    ok: boolean;
    deleted: { attendance: number; leaves: number; regularizations: number; expenses: number };
  }>(`/api/employees/${employeeId}?confirm=${encodeURIComponent(confirmEmpId)}`, { method: 'DELETE' });

// ---- Offices ----
export const getOffices = () => request<Office[]>('/api/offices');
export const updateOfficeRadiusApi = (officeId: string, radiusMeters: number) =>
  request<Office>(`/api/offices/${officeId}/radius`, {
    method: 'PUT',
    body: JSON.stringify({ radiusMeters }),
  });

// ---- Shifts ----
export const getShifts = () => request<Shift[]>('/api/shifts');

// ---- Attendance ----
export const getAttendance = (date?: string) =>
  request<AttendanceRecord[]>(`/api/attendance${date ? `?date=${date}` : ''}`);
// Ek mahine (YYYY-MM) ke saare employees ke records ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Â monthly report ke liye
export const getAttendanceMonthApi = (month: string) =>
  request<AttendanceRecord[]>(`/api/attendance/monthly/${month}`);
// Ek employee ki poori attendance history
export const getAttendanceSummaryApi = (month: string) =>
  request<MonthlySummaryRow[]>(`/api/attendance/summary/${month}`);
// Date range (from..to, dono shamil) ka hisaab
export const getAttendanceRangeSummaryApi = (from: string, to: string) =>
  request<MonthlySummaryRow[]>(`/api/attendance/summary-range?from=${from}&to=${to}`);
export const getEmployeeAttendanceApi = (employeeId: string) =>
  request<AttendanceRecord[]>(`/api/attendance/${employeeId}`);
export const updateAttendanceTodayApi = (employeeId: string, record: Partial<AttendanceRecord>) =>
  request<AttendanceRecord>(`/api/attendance/${employeeId}/today`, {
    method: 'PUT',
    body: JSON.stringify(record),
  });

// ---- Leaves ----
export const getLeaves = () => request<LeaveRequest[]>('/api/leaves');
export const applyLeaveApi = (leave: Omit<LeaveRequest, 'id' | 'appliedAt' | 'status'>) =>
  request<LeaveRequest>('/api/leaves', { method: 'POST', body: JSON.stringify(leave) });
export const actionLeaveApi = (id: string, status: 'APPROVED' | 'REJECTED', approvedBy?: string) =>
  request<LeaveRequest>(`/api/leaves/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ status, approvedBy }),
  });

// ---- Regularizations ----
export const getRegularizations = () => request<RegularizationRequest[]>('/api/regularizations');
export const applyRegularizationApi = (
  reg: Omit<RegularizationRequest, 'id' | 'appliedAt' | 'status'>
) => request<RegularizationRequest>('/api/regularizations', { method: 'POST', body: JSON.stringify(reg) });
export const actionRegularizationApi = (id: string, status: 'APPROVED' | 'REJECTED') =>
  request<RegularizationRequest>(`/api/regularizations/${id}`, {
    method: 'PUT',
    body: JSON.stringify({ status }),
  });

// ---- Expenses ----
export const getExpenses = () => request<ExpenseClaim[]>('/api/expenses');
export const actionExpenseApi = (id: string, status: 'APPROVED' | 'REJECTED', reviewNote?: string) =>
  request<ExpenseClaim>(`/api/expenses/${id}`, { method: 'PUT', body: JSON.stringify({ status, reviewNote }) });

// ---- Audit Logs ----
export const getAuditLogs = () => request<AuditLogEntry[]>('/api/audit-logs');

// ---- Policy ----
export const getPolicy = () => request<AttendancePolicy>('/api/policy');
export const savePolicyApi = (policy: AttendancePolicy) =>
  request<AttendancePolicy>('/api/policy', { method: 'PUT', body: JSON.stringify(policy) });

// ---- Office locations (admin) ----
export interface OfficeInput {
  name: string;
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  workingHours: string;
}
export const addOfficeApi = (data: OfficeInput) =>
  request<Office>('/api/offices', { method: 'POST', body: JSON.stringify(data) });
export const updateOfficeApi = (id: string, data: OfficeInput) =>
  request<Office>(`/api/offices/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const deleteOfficeApi = (id: string, moveToOfficeId?: string) =>
  request<{ ok: boolean; employeesMoved: number; movedTo: string | null }>(
    `/api/offices/${id}${moveToOfficeId ? `?moveTo=${encodeURIComponent(moveToOfficeId)}` : ''}`,
    { method: 'DELETE' }
  );

// ---- Live location (mobile app) ----
export interface LocationPingResult {
  record: AttendanceRecord | null;
  inside: boolean | null;
  distanceMeters?: number;
  officeName?: string;
  reason?: string;
  ignored?: string;
}
export const sendLocationPingApi = (
  employeeId: string,
  ping: { latitude: number; longitude: number; accuracy: number }
) =>
  request<LocationPingResult>(`/api/attendance/${employeeId}/location-ping`, {
    method: 'POST',
    body: JSON.stringify(ping),
  });

// ---- Login / naya account ----
export const adminLoginApi = (email: string, password: string) =>
  request<{ token: string; company: { name: string; code: string } }>(
    '/api/auth/admin-login',
    { method: 'POST', body: JSON.stringify({ email, password }) },
    false
  );
// Employee: companyCode optional (purane employees bina code ke bhi chal jate hain)
export const employeeLoginApi = (loginId: string, password: string, companyCode?: string) =>
  request<{ token: string; employee: { id: string; empId: string; fullName: string }; company?: { code: string; name: string } }>(
    '/api/auth/employee-login',
    { method: 'POST', body: JSON.stringify({ loginId, password, companyCode: companyCode || undefined }) },
    false
  );
// Naya customer apni company ka account khud banata hai aur wahi admin ban jata hai
export const registerCompanyApi = (p: { companyName: string; email: string; password: string; logoBase64?: string; logoMime?: string }) =>
  request<{ token: string; company: { name: string; code: string } }>(
    '/api/auth/register',
    { method: 'POST', body: JSON.stringify(p) },
    false
  );

// ---- Employee ka apna data (mobile app) ----
export interface MeData {
  employee: Employee;
  office: Office | null;
  shift: Shift | null;
  attendance: AttendanceRecord | null;
  leaves: LeaveRequest[];
  leaveBalance?: LeaveBalance;
  holiday?: HolidayInfo; // aaj holiday / weekly off hai?
  exitPolicy?: { warnMinutes: number; halfDayMinutes: number }; // bahar rehne par chetavani / half day kitne min baad
  upcomingHolidays?: HolidayItem[];
}

// Admin "दिखाओ" dabaye to employee ka login password dikhata hai (sirf admin; har baar audit me likha jata hai)
export const getEmployeePasswordApi = (id: string) => request<{ password: string }>(`/api/employees/${id}/password`);

// Employee ka naya mazboot password banata hai (sirf admin). Password sirf isi jawab me milta hai.
export const resetEmployeePasswordApi = (id: string) =>
  request<{ password: string }>(`/api/employees/${id}/reset-password`, { method: 'POST' });

// Admin ne bahar wale employee ko call kiya: portal par "Call kiya" dikhane ke liye record karta hai
export const logCallApi = (employeeId: string) =>
  request<AttendanceRecord>(`/api/attendance/${employeeId}/call-log`, { method: 'POST' });

// ---- Holidays ----
export interface HolidayInfo {
  isHoliday: boolean;
  type?: 'HOLIDAY' | 'WEEKLY_OFF';
  name?: string;
  date?: string;
}
export interface HolidayItem {
  id: string;
  date: string;
  name: string;
}
export const getHolidaysApi = (year?: string) =>
  request<{ weeklyOff: number[]; holidays: HolidayItem[] }>(`/api/holidays${year ? `?year=${year}` : ''}`);
export const getTodayHolidayApi = () => request<HolidayInfo>('/api/holidays/today');
export const addHolidayApi = (date: string, name: string) =>
  request<HolidayItem>('/api/holidays', { method: 'POST', body: JSON.stringify({ date, name }) });
export const deleteHolidayApi = (id: string) => request<{ ok: boolean }>(`/api/holidays/${id}`, { method: 'DELETE' });

export const getMeApi = () =>
  request<MeData>('/api/me').then((d) => ({ ...d, employee: withAvatar(d.employee) }));

// ---- Messages ----
export const getMessagesApi = () => request<AdminMessage[]>('/api/messages');
// recipientIds khali = sabhi employees ko
export const sendMessageApi = (text: string, recipientIds: string[]) =>
  request<AdminMessage>('/api/messages', { method: 'POST', body: JSON.stringify({ text, recipientIds }) });
export const getMyMessagesApi = () => request<InboxMessage[]>('/api/me/messages');
export const markMyMessagesReadApi = () =>
  request<{ ok: boolean }>('/api/me/messages/read', { method: 'POST' });

export const getMyLeaveBalanceApi = () => request<LeaveBalance>('/api/me/leave-balance');

// ---- Employee documents (file MongoDB me save hoti hai) ----
export const getEmployeeDocumentsApi = (employeeId: string) =>
  request<EmployeeDocument[]>(`/api/employees/${employeeId}/documents`);

// Sabhi employees ke documents ki list ek saath (All Employee Details table ke liye)
export const getAllEmployeeDocumentsApi = () => request<EmployeeDocument[]>('/api/employees/documents-summary');

export const uploadEmployeeDocumentApi = (
  employeeId: string,
  doc: { type: EmployeeDocType; label?: string; fileName: string; mimeType: string; dataBase64: string }
) =>
  request<EmployeeDocument>(`/api/employees/${employeeId}/documents`, {
    method: 'POST',
    body: JSON.stringify(doc),
  });

export const deleteEmployeeDocumentApi = (employeeId: string, docId: string) =>
  request<{ ok: boolean }>(`/api/employees/${employeeId}/documents/${docId}`, { method: 'DELETE' });

// File dekhne ke liye: token ke saath download karke naye tab me kholo
export async function openEmployeeDocumentApi(employeeId: string, docId: string) {
  const token = getToken();
  const res = await fetch(`${getBaseUrl()}/api/employees/${employeeId}/documents/${docId}/file`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'File nahi khul paayi');
  }
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ---- Leave balance (admin) ----
export const getEmployeeLeaveBalanceApi = (employeeId: string) =>
  request<LeaveBalance>(`/api/employees/${employeeId}/leave-balance`);

// ---- Branch transfer ----
export const transferEmployeeApi = (
  employeeId: string,
  payload: { officeId: string; shiftId?: string; reportingManager?: string; reason?: string }
) =>
  request<Employee>(`/api/employees/${employeeId}/transfer`, {
    method: 'PUT',
    body: JSON.stringify(payload),
  });

// ---- Field work: client visit ----
export interface ClientVisitPayload {
  clientName: string;
  clientLocation: string;
  contactPerson?: string;
  contactPhone?: string;
  purpose: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  selfieBase64: string;
  selfieMime: string;
  sitePhotoBase64: string;
  sitePhotoMime: string;
}
export const submitClientVisitApi = (payload: ClientVisitPayload) =>
  request<{ record: AttendanceRecord; visit: ClientVisit }>('/api/me/client-visits', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// Admin: visits ki list. date YA from+to, aur optional employeeId
export const getClientVisitsApi = (params: { date?: string; from?: string; to?: string; employeeId?: string }) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && q.set(k, v));
  return request<ClientVisit[]>(`/api/client-visits?${q.toString()}`);
};

// Photo token ke saath laao aur <img> ke liye object URL do
export async function fetchClientVisitPhotoUrl(visitId: string, kind: 'selfie' | 'site'): Promise<string> {
  const token = getToken();
  const res = await fetch(`${getBaseUrl()}/api/client-visits/${visitId}/photo/${kind}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new Error('Photo nahi mili');
  return URL.createObjectURL(await res.blob());
}

// ---- Company naam + logo ----
export const getCompanyApi = () => request<CompanyInfo>('/api/company'); // login ke baad: apni company
export const getPublicCompanyApi = (code: string) =>
  request<CompanyInfo>(`/api/company/public?code=${encodeURIComponent(code)}`, undefined, false); // login se pehle
export const saveCompanyApi = (payload: { name: string; logoBase64?: string; logoMime?: string; removeLogo?: boolean; empPrefix?: string; renameExisting?: boolean }) =>
  request<CompanyInfo>('/api/company', { method: 'PUT', body: JSON.stringify(payload) });
export const companyLogoUrl = (code: string, updatedAt?: string) =>
  `${getBaseUrl()}/api/company/logo?code=${encodeURIComponent(code)}&v=${encodeURIComponent(updatedAt || '')}`;

// ---- Salary slips ----
// Admin
export const getEmployeeSalarySlipsApi = (employeeId: string) =>
  request<SalarySlip[]>(`/api/employees/${employeeId}/salary-slips`);
export const uploadSalarySlipApi = (
  employeeId: string,
  slip: { month: string; fileName: string; mimeType: string; dataBase64: string; details?: SlipDetails }
) =>
  request<SalarySlip>(`/api/employees/${employeeId}/salary-slips`, { method: 'POST', body: JSON.stringify(slip) });
// Saare employees ki slips (history tab). month dene par sirf us mahine ki
export const getAllSalarySlipsApi = (month?: string) =>
  request<SalarySlip[]>(`/api/salary-slips${month ? `?month=${month}` : ''}`);
export const deleteSalarySlipApi = (employeeId: string, slipId: string) =>
  request<{ ok: boolean }>(`/api/employees/${employeeId}/salary-slips/${slipId}`, { method: 'DELETE' });
// Employee (sirf apni)
export const getMySalarySlipsApi = () => request<SalarySlip[]>('/api/me/salary-slips');

// Token ke saath file laao (blob)
export async function fetchProtectedBlob(path: string): Promise<Blob> {
  const token = getToken();
  const res = await fetch(`${getBaseUrl()}${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'File nahi mil paayi');
  }
  return res.blob();
}
export const fetchEmployeeSalarySlipBlob = (employeeId: string, slipId: string) =>
  fetchProtectedBlob(`/api/employees/${employeeId}/salary-slips/${slipId}/file`);
// 3 minute ka download link: phone me file-save plugin na ho to browser me khol kar download karte hain
export const getMySalarySlipLinkApi = async (slipId: string) => {
  const { path } = await request<{ path: string }>(`/api/me/salary-slips/${slipId}/link`, { method: 'POST' });
  return `${getBaseUrl()}${path}`;
};
export const fetchMySalarySlipBlob = (slipId: string) => fetchProtectedBlob(`/api/me/salary-slips/${slipId}/file`);



export const markManualAttendanceApi = (
  employeeId: string,
  payload: { reason: string; date: string; checkInTime: string; checkOutTime?: string }
) =>
  request<AttendanceRecord>(`/api/attendance/${employeeId}/manual`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });

// ---- Email (portal ke andar mail client, sirf admin) ----
const enc = encodeURIComponent;
export const getMailAccountApi = () => request<MailAccountInfo>('/api/mail/account');
export const saveMailAccountApi = (data: MailAccountInput) =>
  request<MailAccountInfo>('/api/mail/account', { method: 'PUT', body: JSON.stringify(data) });
export const deleteMailAccountApi = () => request<{ ok: boolean }>('/api/mail/account', { method: 'DELETE' });
export const getMailFoldersApi = () => request<MailFolder[]>('/api/mail/folders');
export const getMailMessagesApi = (folder: string, page: number, q: string) =>
  request<MailListResponse>(`/api/mail/messages?folder=${enc(folder)}&page=${page}&q=${enc(q)}`);
export const getMailMessageApi = (folder: string, uid: number) =>
  request<MailDetail>(`/api/mail/messages/${uid}?folder=${enc(folder)}`);
export const setMailFlagsApi = (folder: string, uid: number, flags: { seen?: boolean; flagged?: boolean }) =>
  request<{ ok: boolean }>(`/api/mail/messages/${uid}/flags`, { method: 'POST', body: JSON.stringify({ folder, ...flags }) });
export const deleteMailApi = (folder: string, uid: number) =>
  request<{ ok: boolean }>(`/api/mail/messages/${uid}?folder=${enc(folder)}`, { method: 'DELETE' });
export const sendMailApi = (payload: SendMailPayload) =>
  request<{ ok: boolean; messageId?: string }>('/api/mail/send', { method: 'POST', body: JSON.stringify(payload) });

// Attachment: login token ke saath file lao (seedha link se nahi khulti), phir laptop me save karo
export async function downloadMailAttachmentApi(folder: string, uid: number, index: number): Promise<Blob> {
  const local = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  const base = BASE_URL || (local ? 'http://localhost:5000' : 'https://NEW_DOMAIN');
  const token = getToken();
  const res = await fetch(`${base}/api/mail/messages/${uid}/attachments/${index}?folder=${enc(folder)}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'ngrok-skip-browser-warning': 'true' },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || 'Attachment download nahi hui');
  }
  return res.blob();
}

// ---- Role & Access (admin kisko portal ka kaunsa hissa de) ----
import type { AccessInfo, PortalUser, PermissionMap } from './access';
export const getMyAccessApi = () => request<AccessInfo>('/api/access/me');
export const getPortalUsersApi = () => request<PortalUser[]>('/api/access/users');
export const suggestPortalEmailApi = (position: string) =>
  request<{ email: string }>(`/api/access/suggest-email?position=${encodeURIComponent(position)}`);
export const createPortalUserApi = (data: { employeeId: string; position: string; email: string; permissions: PermissionMap }) =>
  request<{ user: PortalUser; password: string }>('/api/access/users', { method: 'POST', body: JSON.stringify(data) });
export const updatePortalUserApi = (id: string, data: { position?: string; status?: 'ACTIVE' | 'DISABLED'; permissions?: PermissionMap }) =>
  request<PortalUser>(`/api/access/users/${id}`, { method: 'PUT', body: JSON.stringify(data) });
export const resetPortalPasswordApi = (id: string) => request<{ password: string }>(`/api/access/users/${id}/reset-password`, { method: 'POST' });
export const deletePortalUserApi = (id: string) => request<{ ok: boolean }>(`/api/access/users/${id}`, { method: 'DELETE' });

// ---- Field work: Kharcha (Expense) aur Recovery ----
// Photo login token ke saath laao aur <img> ke liye object URL do (seedha <img src> me login nahi chalta)
export async function fetchProtectedPhotoUrl(path: string): Promise<string> {
  const token = getToken();
  const res = await fetch(`${getBaseUrl()}${path}`, {
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'ngrok-skip-browser-warning': 'true' },
  });
  if (!res.ok) throw new Error('Photo nahi mili');
  return URL.createObjectURL(await res.blob());
}

export interface PhotoPayload {
  base64: string;
  mime: string;
}
// Employee (mobile)
export const getMyExpensesApi = () => request<ExpenseClaim[]>('/api/me/expenses');
export const submitExpenseApi = (p: { category: string; amount: number; date: string; description: string; receipt: PhotoPayload }) =>
  request<ExpenseClaim>('/api/me/expenses', {
    method: 'POST',
    body: JSON.stringify({ category: p.category, amount: p.amount, date: p.date, description: p.description, receiptBase64: p.receipt.base64, receiptMime: p.receipt.mime }),
  });
export const getMyRecoveriesApi = () => request<Recovery[]>('/api/me/recoveries');
export interface RecoveryPayload {
  partyName: string;
  mode: 'CASH' | 'CHEQUE';
  date: string;
  notes500?: number;
  notes200?: number;
  notes100?: number;
  chequeAmount?: number;
  chequeNumber?: string;
  chequeBank?: string;
  remarks?: string;
  receipt: PhotoPayload;
  chequePhoto?: PhotoPayload;
}
export const submitRecoveryApi = (p: RecoveryPayload) =>
  request<Recovery>('/api/me/recoveries', {
    method: 'POST',
    body: JSON.stringify({
      partyName: p.partyName, mode: p.mode, date: p.date,
      notes500: p.notes500, notes200: p.notes200, notes100: p.notes100,
      chequeAmount: p.chequeAmount, chequeNumber: p.chequeNumber, chequeBank: p.chequeBank, remarks: p.remarks,
      receiptBase64: p.receipt.base64, receiptMime: p.receipt.mime,
      chequeBase64: p.chequePhoto?.base64, chequeMime: p.chequePhoto?.mime,
    }),
  });

// Admin
export const getRecoveriesApi = (params: { status?: string; employeeId?: string; from?: string; to?: string } = {}) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => v && q.set(k, v));
  return request<Recovery[]>(`/api/recoveries?${q.toString()}`);
};
export const actionRecoveryApi = (id: string, status: 'APPROVED' | 'REJECTED', reviewNote?: string) =>
  request<Recovery>(`/api/recoveries/${id}`, { method: 'PUT', body: JSON.stringify({ status, reviewNote }) });
