export type AttendanceStatus =
  | 'SCHEDULED'
  | 'GEOFENCE_DETECTED'
  | 'LOCATION_PENDING'
  | 'LOCATION_VERIFIED'
  | 'PRESENT'
  | 'ON_BREAK'
  | 'CHECKED_OUT'
  | 'OUTSIDE_GEOFENCE'
  | 'CHECKOUT_PENDING'
  | 'ABSENT'
  | 'HALF_DAY'
  | 'ON_LEAVE'
  | 'WFH'
  | 'ON_DUTY'
  | 'REGULARIZATION_PENDING'
  | 'REGULARIZED';

export type AttendanceSource = 'AUTO_GEOFENCE' | 'MANUAL' | 'ADMIN' | 'BIOMETRIC' | 'IMPORT' | 'OFFLINE_SYNC';

export interface Office {
  id: string;
  name: string;
  city: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  workingHours: string;
  allowedDepartments: string[];
  activeEmployeeCount: number;
}

export interface Shift {
  id: string;
  name: string;
  startTime: string; // e.g. "10:00 AM"
  endTime: string;   // e.g. "06:00 PM"
  breakDurationMinutes: number;
  gracePeriodMinutes: number;
  lateThresholdMinutes: number;
  earlyCheckoutMinutes: number;
  isOvernight?: boolean;
}

export type LeaveKind = 'CASUAL' | 'SICK' | 'EARNED';

export interface EducationEntry {
  degree: string;
  institute: string;
  year: string;
}

export interface TransferEntry {
  date: string;
  fromOfficeId?: string;
  fromOfficeName?: string;
  toOfficeId: string;
  toOfficeName: string;
  reason?: string;
}

export type EmployeeDocType =
  | 'AADHAAR'
  | 'PAN'
  | 'BANK_PROOF'
  | 'EDUCATION'
  | 'PHOTO'
  | 'RESUME'
  | 'OFFER_LETTER'
  | 'OTHER';

// Server me save hui file ki details (file ka data alag se download hota hai)
export interface EmployeeDocument {
  id: string;
  employeeId: string;
  type: EmployeeDocType;
  label?: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
}

export interface LeaveBalanceItem {
  total: number;
  used: number;
  pending: number;
  remaining: number;
}
export interface LeaveBalance {
  year: string;
  balances: Record<LeaveKind, LeaveBalanceItem>;
}

export interface Employee {
  id: string;
  empId: string;
  fullName: string;
  email: string;
  phone: string;
  avatar: string;
  department: string;
  designation: string;
  branch: string;
  officeId: string;
  shiftId: string;
  reportingManager: string;
  joiningDate: string;
  status: 'ACTIVE' | 'ON_NOTICE' | 'INACTIVE';
  deactivationReason?: string;
  deactivatedAt?: string;
  employmentType: 'FULL_TIME' | 'CONTRACT' | 'INTERN';
  workType: 'IN_OFFICE' | 'FIELD_WORK';
  // Login credentials
  loginId: string;
  password?: string; // sirf naya employee banate waqt bhejte hain; server hash karke rakhta hai, wapas kabhi nahi aata
  // Financial info
  ctcAnnual: number;
  basicMonthly: number;
  hraMonthly: number;
  specialAllowanceMonthly: number;
  bankAccount: string;
  bankName?: string;
  ifsc: string;
  pan: string;
  aadhaar?: string;
  uan: string;
  education?: EducationEntry[];
  // Joining: training period ya seedha working
  workMode?: 'TRAINING' | 'DIRECT';
  trainingMonths?: number;
  trainingStipendMonthly?: number;
  trainingEndDate?: string;
  // Saal bhar ki fix leave (khali = default 12/10/15)
  leaveQuota?: Partial<Record<LeaveKind, number>>;
  transferHistory?: TransferEntry[];
  // Geolocation simulation info
  currentLat: number;
  currentLng: number;
  accuracyMeters: number;
  isMockLocation?: boolean;
}

export interface AttendanceRecord {
  id: string;
  employeeId: string;
  date: string; // YYYY-MM-DD
  officeId: string;
  shiftId: string;
  status: AttendanceStatus;
  checkInTime?: string;
  checkOutTime?: string;
  checkInLat?: number;
  checkInLng?: number;
  checkInAccuracy?: number;
  checkOutLat?: number;
  checkOutLng?: number;
  workingMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  isLate: boolean;
  isEarlyExit: boolean;
  shiftCompleted?: boolean; // true = shift poori karke gaya (koi action nahi)
  checkOutReason?: 'SHIFT_COMPLETE' | 'SHIFT_COMPLETE_AUTO' | 'DAY_END_AUTO' | 'EARLY_EXIT';
  shiftMinutes?: number; // shift ke kul minute
  source: AttendanceSource;
  manualReason?: string; // admin ne manual PRESENT lagayi to karan
  verificationStatus: 'VERIFIED' | 'FLAGGED_REVIEW' | 'PENDING' | 'REJECTED';
  flagReason?: string;
  // Geofence tracking (server bharta hai)
  outsideSince?: string; // office radius se bahar jab se (office staff)
  exitWarnedAt?: string; // "wapas aao" chetavani kab gayi
  lastCallAt?: string; // admin ne last call kab kiya
  lastCallBy?: string;
  callCount?: number;
  lastPingAt?: string;
  lastLat?: number;
  lastLng?: number;
  lastDistanceMeters?: number;
  insideGeofence?: boolean;
  signalLost?: boolean; // true = location nahi aa rahi (app/location band)
  outings?: Outing[]; // office se bahar jaana-aana
  totalOutMinutes?: number;
  locationType?: 'OFFICE' | 'FIELD'; // field staff abhi office me hai ya field par
  clientVisit?: ClientVisitSummary;
  clientVisits?: ClientVisitSummary[];
  events: AttendanceEvent[];
}

// Attendance record ke andar visit ka chhota summary
export interface ClientVisitSummary {
  visitId?: string;
  clientName: string;
  clientLocation: string;
  contactPerson?: string;
  contactPhone?: string;
  purpose: string;
  timestamp: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
}

// Field work visit ki poori entry (photos alag se download hoti hain)
export interface ClientVisit {
  id: string;
  employeeId: string;
  employeeName?: string;
  date: string;
  time: string;
  clientName: string;
  clientLocation: string;
  contactPerson?: string;
  contactPhone?: string;
  purpose: string;
  latitude: number;
  longitude: number;
  accuracy?: number;
  visitedAt: string;
}

// Office se ek baar bahar jaana (kab gaya, kab wapas aaya, kitne minute)
export interface Outing {
  leftAt: string;
  leftTime: string;
  returnedAt?: string;
  returnedTime?: string;
  minutes?: number;
}

export interface AttendanceEvent {
  id: string;
  timestamp: string;
  eventType:
    | 'GEOFENCE_ENTER'
    | 'LOCATION_VERIFIED'
    | 'CHECK_IN'
    | 'CLIENT_CHECKIN'
    | 'BREAK_START'
    | 'BREAK_END'
    | 'GEOFENCE_EXIT'
    | 'CHECKOUT_PENDING'
    | 'CHECK_OUT'
    | 'FRAUD_SUSPECTED'
    | 'OFFLINE_QUEUED'
    | 'REGULARIZATION_APPLIED'
    | 'LATE_MARK'
    | 'SIGNAL_LOST'
    | 'SIGNAL_RESTORED'
    | 'ABSENT_MARK';
  latitude: number;
  longitude: number;
  accuracy: number;
  note?: string;
}

export interface LeaveRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  leaveType: 'CASUAL' | 'SICK' | 'EARNED' | 'COMP_OFF' | 'UNPAID';
  startDate: string;
  endDate: string;
  daysCount: number;
  isHalfDay: boolean;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
  appliedAt: string;
  approvedBy?: string;
  rejectionReason?: string;
}

export interface RegularizationRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  requestedCheckIn: string;
  requestedCheckOut: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  appliedAt: string;
}

export interface ExpenseClaim {
  id: string;
  employeeId: string;
  employeeName: string;
  category: 'TRAVEL' | 'FOOD' | 'ACCOMMODATION' | 'CLIENT_MEET' | 'FUEL' | 'TOLL_PARKING' | 'OTHER';
  amount: number;
  date: string;
  description: string;
  receiptName: string;
  hasReceipt?: boolean; // mobile se photo / receipt lagi hai
  reviewNote?: string;
  reviewedAt?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

// Field work wale employee ki recovery (cash: 500/200/100 ke notes, ya cheque)
export interface Recovery {
  id: string;
  employeeId: string;
  employeeName: string;
  date: string;
  time?: string;
  partyName: string;
  mode: 'CASH' | 'CHEQUE';
  notes500: number;
  notes200: number;
  notes100: number;
  cashAmount: number;
  chequeAmount: number;
  chequeNumber?: string;
  chequeBank?: string;
  totalAmount: number;
  remarks?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  reviewNote?: string;
}

export interface IndianPayrollItem {
  id: string;
  employeeId: string;
  employeeName: string;
  department: string;
  designation: string;
  pan: string;
  bankAccount: string;
  workingDaysInMonth: number;
  presentDays: number;
  paidLeaveDays: number;
  lopDays: number; // Loss of Pay
  grossMonthlySalary: number;
  basicSalary: number;
  hra: number;
  specialAllowance: number;
  overtimePay: number;
  lopDeduction: number;
  earnedGross: number;
  // Statutory deductions
  epfEmployee: number; // 12% of basic (capped if applicable)
  esiEmployee: number; // 0.75% of gross if gross <= 21000
  professionalTax: number; // ₹200 (state slab)
  tdsDeduction: number; // Income tax deduction
  totalDeductions: number;
  netPayableSalary: number;
  payslipGenerated: boolean;
}

export interface PayrollRun {
  id: string;
  month: string; // e.g. "September 2026"
  totalEmployees: number;
  totalGrossPayable: number;
  totalNetPayable: number;
  totalStatutoryDeductions: number;
  status: 'DRAFT' | 'REVIEWED' | 'APPROVED' | 'LOCKED' | 'PAID';
  lockedAt?: string;
  lockedBy?: string;
  items: IndianPayrollItem[];
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  details: string;
  ipAddress: string;
}

export interface AttendancePolicy {
  geofenceRadiusMeters: number;
  gpsAccuracyMaxMeters: number;
  exitGracePeriodMinutes: number; // bahar rehne par HALF DAY itne min baad (chetavani se kam se kam 5 min baad)
  exitWarnMinutes?: number; // bahar rehne par chetavani (phone par alarm + admin call) itne min baad
  gracePeriodForLateMinutes: number;
  lateMarkThresholdMinutes: number;
  halfDayThresholdHours: number;
  autoCheckoutTime: string;
  requireMockLocationCheck: boolean;
  allowOfflineAttendance: boolean;
}

// ---- Admin -> Employee messages ----
// Admin side: poora message (kisko gaya, kitno ne padha)
export interface AdminMessage {
  id: string;
  text: string;
  fromName: string;
  toAll: boolean;
  recipientIds: string[];
  recipientNames: string[];
  sentAt: string;
  readCount: number;
  totalCount: number;
}
// Employee side: sirf apne liye aaya message
export interface InboxMessage {
  id: string;
  text: string;
  fromName: string;
  toAll: boolean;
  sentAt: string;
  read: boolean;
}

// ---- Salary slip (admin upload karta hai) ----
// Salary Slip Generator: ek line (earning ya deduction)
export interface SlipLine {
  label: string;
  amount: number;
}

// Salary Slip Generator: form ki poori detail (baad me edit karne ke liye save hoti hai)
export interface SlipDetails {
  headerName: string; // PDF ke upar bada naam (company / branch)
  employeeNo: string;
  accountCode: string;
  employeeName: string;
  designation: string;
  branchName: string;
  payslipDate: string; // YYYY-MM-DD
  pfAccount: string;
  absentDays: number;
  earnings: SlipLine[];
  deductions: SlipLine[];
  totalEarning: number;
  totalDeduction: number;
  netSalary: number;
}

export interface SalarySlip {
  id: string;
  employeeId: string;
  month: string; // YYYY-MM
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  generated?: boolean; // true = Salary Slip Generator se bani
  details?: SlipDetails | null;
}

// ---- Company naam + logo ----
export interface CompanyInfo {
  name: string;
  code?: string; // employees login ke time ye Company Code dalte hain
  empPrefix?: string;
  renamedEmployees?: number; // short name badalne par kitne employees ki ID badli
  skippedEmployees?: number;
  hasLogo: boolean;
  updatedAt: string;
}

// Mahine ka hisaab (server banata hai): kitne din aaya, late, half day, leave, absent
export interface MonthlySummaryRow {
  employeeId: string;
  came: number;
  late: number;
  half: number;
  absent: number;
  leave: number;
  minutes: number;
  outMinutes: number;
}
