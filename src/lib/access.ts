// Role & Access: admin ne kisko portal ka kaunsa hissa (dekhna / badalna) diya.
import { createContext, createElement, useContext, ReactNode } from 'react';

export type AccessLevel = 'view' | 'edit';
export type PermissionMap = Record<string, AccessLevel>;

export interface AccessInfo {
  role: 'owner' | 'staff';
  name: string;
  position: string;
  email: string;
  employeeId?: string; // staff ka employee record (apna naam / email pehle se bharne ke liye)
  permissions: PermissionMap;
}

export interface PortalUser {
  id: string;
  employeeId: string;
  name: string;
  position: string;
  email: string;
  permissions: PermissionMap;
  status: 'ACTIVE' | 'DISABLED';
  mailEmail?: string; // is staff ne apna jo email connect kiya
  createdAt: string;
  lastLoginAt: string;
}

export interface AccessModule {
  id: string; // AdminTab ke id jaisa
  label: string;
  group: string;
  canEdit: boolean; // false = is hisse me sirf dekhna hota hai
  viewHint: string;
  editHint: string;
}

// Server ke utils/portalAccess.js MODULES se milna chahiye
export const ACCESS_MODULES: AccessModule[] = [
  { id: 'employees', label: 'Employee Details', group: 'Employees', canEdit: true, viewHint: 'Employee ki profile, salary, bank, documents dekhna', editHint: 'Naya employee jodna, details badalna, transfer, ID band/chalu, documents' },
  { id: 'monthly', label: 'Monthly Attendance', group: 'Employees', canEdit: false, viewHint: 'Mahine ki attendance report dekhna aur download karna', editHint: '' },
  { id: 'salaryslip', label: 'Salary Slip', group: 'Employees', canEdit: true, viewHint: 'Salary slips dekhna', editHint: 'Salary slip banana aur bhejna' },
  { id: 'idcard', label: 'ID Card', group: 'Employees', canEdit: false, viewHint: 'ID card banana, download aur print', editHint: '' },
  { id: 'messages', label: 'Messages', group: 'Employees', canEdit: true, viewHint: 'Employees ko bheje gaye messages dekhna', editHint: 'Employees ko naya message bhejna' },
  { id: 'roster', label: 'Daily Attendance Roster', group: 'Employees', canEdit: true, viewHint: 'Aaj ki attendance dekhna', editHint: 'Manual present lagana' },
  { id: 'map', label: 'Live Geofence Radar', group: 'Operations', canEdit: false, viewHint: 'Employees ki live location dekhna', editHint: '' },
  { id: 'visits', label: 'Field Visits', group: 'Operations', canEdit: false, viewHint: 'Field staff ke client visits dekhna', editHint: '' },
  { id: 'locations', label: 'Office Locations', group: 'Operations', canEdit: true, viewHint: 'Offices aur geofence dekhna', editHint: 'Office jodna, badalna, hatana' },
  { id: 'approvals', label: 'Approval Center', group: 'Operations', canEdit: true, viewHint: 'Leave, regularization, expense requests dekhna', editHint: 'Requests approve / reject karna' },
  { id: 'recovery', label: 'Recovery', group: 'Operations', canEdit: true, viewHint: 'Field staff ki recovery requests aur record dekhna', editHint: 'Recovery approve / reject karna' },
  { id: 'mail', label: 'Email (Inbox & Compose)', group: 'Email', canEdit: true, viewHint: 'Apne khud ke email se inbox padhna (wo apna email connect karega)', editHint: 'Apne email se mail bhejna, jawab dena, delete karna' },
  { id: 'policy', label: 'Policy & Shift Engine', group: 'Settings', canEdit: true, viewHint: 'Attendance rules aur shifts dekhna', editHint: 'Rules aur shifts badalna' },
  { id: 'audit', label: 'Audit Logs', group: 'Settings', canEdit: false, viewHint: 'Kisne kya badla uska record dekhna', editHint: '' },
];

export const OWNER_ACCESS: AccessInfo = { role: 'owner', name: 'Owner', position: 'Super Admin', email: '', permissions: {} };

export interface AccessApi {
  access: AccessInfo;
  isOwner: boolean;
  /** can('employees') = dekh sakta hai, can('employees','edit') = badal bhi sakta hai */
  can: (moduleId: string, level?: AccessLevel) => boolean;
  /** In me se kisi bhi hisse ka access hai? */
  canAny: (...moduleIds: string[]) => boolean;
}

export function buildAccess(access: AccessInfo): AccessApi {
  const isOwner = access.role === 'owner';
  const can = (m: string, level: AccessLevel = 'view') => {
    if (isOwner) return true;
    const have = access.permissions[m];
    return level === 'view' ? have === 'view' || have === 'edit' : have === 'edit';
  };
  return { access, isOwner, can, canAny: (...ms) => ms.some((m) => can(m)) };
}

// Default = owner (poora access). Staff ka access sirf AdminApp ke Provider se aata hai.
const AccessContext = createContext<AccessApi>(buildAccess(OWNER_ACCESS));

export function AccessProvider({ value, children }: { value: AccessInfo; children: ReactNode }) {
  return createElement(AccessContext.Provider, { value: buildAccess(value) }, children);
}

export const useAccess = () => useContext(AccessContext);

// Token ke andar ka role (sirf UI ke liye; asli rok server karta hai)
export function tokenRole(token: string | null): string {
  try {
    const body = (token || '').split('.')[0].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(body)).role || '';
  } catch {
    return '';
  }
}
