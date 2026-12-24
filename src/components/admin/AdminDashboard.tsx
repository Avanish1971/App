import { useEffect, useState } from 'react';
import { useAccess } from '../../lib/access';
import { RoleAccessPanel } from './RoleAccessPanel';
import { RecoveryPanel } from './RecoveryPanel';
import { HolidaySettings } from './HolidaySettings';
import { HolidayInfo, getTodayHolidayApi, resetEmployeePasswordApi, getEmployeePasswordApi } from '../../lib/api';
import { Lock } from 'lucide-react';
import { pushLayer, resetLayers, useBackClose } from '../../lib/backStack';
import { Avatar } from './Avatar';
import {
  Office,
  Employee,
  AttendanceRecord,
  Shift,
  LeaveRequest,
  RegularizationRequest,
  ExpenseClaim,
  PayrollRun,
  AttendancePolicy,
  AuditLogEntry,
} from '../../types';
import { GeofenceMap } from './GeofenceMap';
import { OfficeLocations } from './OfficeLocations';
import type { OfficeInput } from '../../lib/api';
import { AttendanceRoster } from './AttendanceRoster';
import { ApprovalCenter } from './ApprovalCenter';
// import { PayrollModule } from './PayrollModule';
import { ShiftPolicySettings } from './ShiftPolicySettings';
import { AuditLogViewer } from './AuditLogViewer';
import { AddEmployeeModal } from './AddEmployeeModal';
import { AdminSidebar, AdminTab } from './AdminSidebar';
import { MonthlyAttendanceReport } from './MonthlyAttendanceReport';
import { SalarySlipGenerator } from './SalarySlipGenerator';
import { IdCardGenerator } from './IdCardGenerator';
import { MailCenter } from './MailCenter';
import { EmployeeDirectory } from './EmployeeDirectory';
import { MessageCenter } from './MessageCenter';
import { FieldVisitsPanel } from './FieldVisitsPanel';
import { KpiCards } from './KpiCards';
import { OutingList } from './OutingBadge';
import { EventTrail } from './EventTrail';
import type { PendingDocument } from '../../lib/files';
import type { PickedPhoto } from './AvatarPicker';
import {
  Users,
  CheckCircle2,
  XCircle,
  Calendar,
  Home,
  Clock,
  IndianRupee,
  Navigation,
  FileCheck,
  Sliders,
  Shield,
  X,
  Briefcase,
  Building,
  MapPin,
  UserPlus,
  LogOut,
  HelpCircle,
  Menu,
} from 'lucide-react';
import { formatINR } from '../../utils/payroll';

interface AdminDashboardProps {
  offices: Office[];
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  shifts: Shift[];
  leaves: LeaveRequest[];
  regularizations: RegularizationRequest[];
  expenses: ExpenseClaim[];
  payrollRun: PayrollRun;
  policy: AttendancePolicy;
  auditLogs: AuditLogEntry[];
  onUpdateOfficeRadius: (officeId: string, newRadius: number) => void;
  onAddOffice: (data: OfficeInput) => Promise<void>;
  onUpdateOffice: (id: string, data: OfficeInput) => Promise<void>;
  onDeleteOffice: (id: string, moveToOfficeId?: string) => Promise<void>;
  onActionLeave: (id: string, action: 'APPROVED' | 'REJECTED') => void;
  onActionRegularization: (id: string, action: 'APPROVED' | 'REJECTED') => void;
  onActionExpense: (id: string, action: 'APPROVED' | 'REJECTED', note?: string) => void;
  pendingRecoveryCount?: number;
  onRecoveryReviewed?: () => void;
  onLockPayroll: () => void;
  onSavePolicy: (newPolicy: AttendancePolicy) => void;
  onAddEmployee: (newEmployee: Employee, docs: PendingDocument[], photo: PickedPhoto | null) => Promise<{ failed: string[] }>;
  onEmployeeUpdated: (employee: Employee) => void;
  onTransferEmployee: (
    employeeId: string,
    payload: { officeId: string; shiftId?: string; reportingManager?: string; reason?: string }
  ) => Promise<void>;
  onToggleEmployeeStatus: (employeeId: string, newStatus: 'ACTIVE' | 'INACTIVE', reason?: string) => void;
  onDeleteEmployee: (employeeId: string, confirmEmpId: string) => Promise<void>;
  onLogout: () => void;
}

export function AdminDashboard({
  offices,
  employees,
  attendanceRecords,
  shifts,
  leaves,
  regularizations,
  expenses,
  payrollRun,
  policy,
  auditLogs,
  onUpdateOfficeRadius,
  onAddOffice,
  onUpdateOffice,
  onDeleteOffice,
  onActionLeave,
  onActionRegularization,
  onActionExpense,
  pendingRecoveryCount = 0,
  onRecoveryReviewed,
  onLockPayroll,
  onSavePolicy,
  onAddEmployee,
  onTransferEmployee,
  onEmployeeUpdated,
  onToggleEmployeeStatus,
  onDeleteEmployee,
  onLogout,
}: AdminDashboardProps) {
  const { access, isOwner, can, canAny } = useAccess();
  // Pehli tab wahi jo is login ko mili ho (owner ko 'map')
  const TAB_ORDER: AdminTab[] = ['map', 'roster', 'employees', 'monthly', 'salaryslip', 'idcard', 'messages', 'visits', 'locations', 'approvals', 'recovery', 'mail', 'policy', 'audit'];
  const [activeTab, setActiveTab] = useState<AdminTab>(() => (isOwner ? 'map' : TAB_ORDER.find((t) => can(t)) || 'map'));
  const tabAllowed = activeTab === 'access' ? isOwner : can(activeTab);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [directoryEmployeeId, setDirectoryEmployeeId] = useState<string | null>(null);
  const [showAddEmployeeModal, setShowAddEmployeeModal] = useState(false);
  const [inspectAuditEmployee, setInspectAuditEmployee] = useState<{
    employee: Employee;
    record?: AttendanceRecord;
  } | null>(null);

  // Back button: tab badalna ek "kadam" hai. Back dabane par pichhli tab par wapas (portal band nahi hota).
  const goTab = (tab: AdminTab) => {
    if (tab === activeTab) return;
    const prev = activeTab;
    setActiveTab(tab);
    pushLayer(() => setActiveTab(prev));
  };
  useBackClose(() => setInspectAuditEmployee(null), inspectAuditEmployee !== null);
  useEffect(() => () => resetLayers(), []);

  // Employee ka naya password banana (purana password dekha nahi jata, kyunki wo hash me save hota hai)
  const [newPw, setNewPw] = useState<{ id: string; password: string; fresh: boolean } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const resetPw = async (empId: string, name: string) => {
    if (!window.confirm(`${name} ka naya password banayein? Purana password turant band ho jayega.`)) return;
    setPwBusy(true);
    setPwError(null);
    try {
      const r = await resetEmployeePasswordApi(empId);
      setNewPw({ id: empId, password: r.password, fresh: true });
    } catch (e) {
      setPwError(e instanceof Error ? e.message : 'Password nahi ban paaya');
    } finally {
      setPwBusy(false);
    }
  };

  // Admin "दिखाओ" dabaye: password dikhao (30 second baad apne aap chhup jata hai)
  const showPw = async (empId: string) => {
    setPwBusy(true);
    setPwError(null);
    try {
      const r = await getEmployeePasswordApi(empId);
      setNewPw({ id: empId, password: r.password, fresh: false });
      setTimeout(() => setNewPw((cur) => (cur && cur.id === empId && !cur.fresh ? null : cur)), 30000);
    } catch (e) {
      setPwError(e instanceof Error ? e.message : 'Password nahi dikha paaya');
    } finally {
      setPwBusy(false);
    }
  };

  // Aaj holiday / weekly off hai? (roster me "HOLIDAY" dikhane ke liye)
  const [todayHoliday, setTodayHoliday] = useState<HolidayInfo | null>(null);
  useEffect(() => {
    const load = () => getTodayHolidayApi().then(setTodayHoliday).catch(() => {});
    load();
    const t = setInterval(load, 60 * 1000);
    return () => clearInterval(t);
  }, [activeTab]);

  // Metrics — sab live data (employees/attendanceRecords/offices) se calculate hote hain
  const totalEmployees = employees.filter((e) => e.status === 'ACTIVE').length;
  const presentToday = attendanceRecords.filter(
    (a) => a.status === 'PRESENT' || a.status === 'ON_BREAK' || a.status === 'ON_DUTY'
  ).length;
  const absentToday = attendanceRecords.filter((a) => a.status === 'ABSENT').length;
  const onLeaveToday = attendanceRecords.filter((a) => a.status === 'ON_LEAVE').length;
  const lateToday = attendanceRecords.filter((a) => a.isLate).length;
  const attendancePercent = totalEmployees > 0 ? Math.round((presentToday / totalEmployees) * 100) : 0;
  const citiesCount = new Set(offices.map((o) => o.city)).size;
  const pendingApprovalsCount =
    leaves.filter((l) => l.status === 'PENDING').length +
    regularizations.filter((r) => r.status === 'PENDING').length +
    expenses.filter((e) => e.status === 'PENDING').length;

  return (
    <div className="flex items-start">
    <AdminSidebar
      activeTab={activeTab}
      onChange={(tab) => {
        if (tab === 'employees') setDirectoryEmployeeId(null);
        goTab(tab);
      }}
      onAddEmployee={() => setShowAddEmployeeModal(true)}
      pendingApprovalsCount={pendingApprovalsCount}
      pendingRecoveryCount={pendingRecoveryCount}
      open={sidebarOpen}
      onClose={() => setSidebarOpen(false)}
    />
    <div className="flex-1 min-w-0 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Mobile: sidebar kholne ka button */}
      <button
        onClick={() => setSidebarOpen(true)}
        className="lg:hidden flex items-center gap-2 px-3 py-2 text-xs font-semibold bg-white border border-slate-200 rounded-xl text-slate-700"
      >
        <Menu className="w-4 h-4" />
        <span>Menu</span>
      </button>

      {/* Top Organization Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs font-bold text-indigo-600 uppercase tracking-wider">
              Innovate Soft
            </span>
          </div>
          <h2 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-1">
            Workforce Attendance & HR Operations
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right text-xs hidden sm:block">
            <div className="font-semibold text-slate-900">{isOwner ? 'HR & Operations Manager' : access.position}</div>
            <div className="text-slate-500 font-mono text-[11px]">{isOwner ? 'Sneha Kulkarni' : access.name}</div>
          </div>
          <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center font-bold text-white text-sm shadow-md">
            {isOwner ? 'SK' : (access.name || '?').split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
          </div>

          <button
            onClick={onLogout}
            title="Admin Logout / Lock Portal"
            className="p-2 bg-slate-100 hover:bg-slate-100 text-slate-500 hover:text-rose-700 rounded-xl border border-slate-300 transition-colors"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Top KPI Cards: total, present, WFO, field, aaye nahi, bahar, late, half day... */}
      {activeTab !== 'mail' && activeTab !== 'access' && canAny('employees', 'roster', 'monthly', 'map') && (<KpiCards
        employees={employees}
        attendanceRecords={attendanceRecords}
        leaves={leaves}
        citiesCount={citiesCount}
        pendingApprovals={pendingApprovalsCount}
        holiday={todayHoliday}
      />)}

      {/* Is login ko jo hissa nahi mila uska message */}
      {!tabAllowed && (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-2">
          <Lock className="w-10 h-10 mx-auto text-slate-300" />
          <div className="text-sm font-bold text-slate-800">Is hisse ka access aapko nahi diya gaya</div>
          <div className="text-xs text-slate-500">Zaroorat ho to admin se "Role & Access" me access dene ko kaho.</div>
        </div>
      )}

      {/* Tab Panels */}
      {tabAllowed && (
      <div>
        {activeTab === 'map' && (
          <GeofenceMap
            offices={offices}
            employees={employees}
            attendanceRecords={attendanceRecords}
            onUpdateOfficeRadius={onUpdateOfficeRadius}
          />
        )}

        {activeTab === 'locations' && (
          <OfficeLocations
            offices={offices}
            employees={employees}
            onAddOffice={onAddOffice}
            onUpdateOffice={onUpdateOffice}
            onDeleteOffice={onDeleteOffice}
          />
        )}

        {activeTab === 'roster' && (
          <AttendanceRoster
            employees={employees}
            attendanceRecords={attendanceRecords}
            offices={offices}
            shifts={shifts}
            holiday={todayHoliday}
            onViewEmployeeAudit={(emp, rec) => setInspectAuditEmployee({ employee: emp, record: rec })}
            onToggleEmployeeStatus={onToggleEmployeeStatus}
            onDeleteEmployee={onDeleteEmployee}
          />
        )}

        {activeTab === 'monthly' && (
          <MonthlyAttendanceReport
            employees={employees}
            offices={offices}
            onOpenEmployee={(id) => {
              setDirectoryEmployeeId(id);
              goTab('employees');
            }}
          />
        )}

        {activeTab === 'employees' && (
          <EmployeeDirectory
            employees={employees}
            offices={offices}
            shifts={shifts}
            initialEmployeeId={directoryEmployeeId}
            attendanceRecords={attendanceRecords}
            onToggleEmployeeStatus={onToggleEmployeeStatus}
            onDeleteEmployee={onDeleteEmployee}
            onViewAudit={(emp, rec) => setInspectAuditEmployee({ employee: emp, record: rec })}
            onTransferEmployee={onTransferEmployee}
            onEmployeeUpdated={onEmployeeUpdated}
          />
        )}

        {activeTab === 'salaryslip' && <SalarySlipGenerator employees={employees} />}

        {activeTab === 'idcard' && <IdCardGenerator employees={employees} offices={offices} />}

        {activeTab === 'mail' && <MailCenter employees={employees} />}

        {activeTab === 'messages' && <MessageCenter employees={employees} />}

        {activeTab === 'visits' && <FieldVisitsPanel employees={employees} />}

        {activeTab === 'approvals' && (
          <ApprovalCenter
            leaves={leaves}
            regularizations={regularizations}
            expenses={expenses}
            onActionLeave={onActionLeave}
            onActionRegularization={onActionRegularization}
            onActionExpense={onActionExpense}
          />
        )}

        {/* {activeTab === 'payroll' && (
          <PayrollModule
            payrollRun={payrollRun}
            onLockPayroll={onLockPayroll}
          />
        )} */}

        {activeTab === 'policy' && (
          <div className="space-y-5">
            <ShiftPolicySettings
              policy={policy}
              shifts={shifts}
              onSavePolicy={onSavePolicy}
            />
            <HolidaySettings />
          </div>
        )}

        {activeTab === 'audit' && <AuditLogViewer logs={auditLogs} />}

        {activeTab === 'recovery' && <RecoveryPanel employees={employees} onReviewed={onRecoveryReviewed} />}

        {activeTab === 'access' && <RoleAccessPanel employees={employees} />}
      </div>
      )}

      {/* Staff Audit Inspection Modal */}
      {inspectAuditEmployee && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4">
          <div className="bg-white border border-slate-300 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-3">
                <Avatar src={inspectAuditEmployee.employee.avatar} name={inspectAuditEmployee.employee.fullName} className="w-9 h-9 rounded-full border border-slate-300 object-cover" />
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="font-bold text-slate-900 text-sm">{inspectAuditEmployee.employee.fullName}</h4>
                    {inspectAuditEmployee.employee.workType === 'FIELD_WORK' ? (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-cyan-50 text-cyan-700 border border-cyan-200 flex items-center gap-1">
                        <Briefcase className="w-3 h-3 text-cyan-600" /> Field Work
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1">
                        <Building className="w-3 h-3 text-indigo-600" /> WFO (Office)
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {inspectAuditEmployee.employee.empId} · {inspectAuditEmployee.employee.department} · {inspectAuditEmployee.employee.designation}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setInspectAuditEmployee(null)}
                className="p-1 text-slate-500 hover:text-slate-900 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Employee Login Credentials Card */}
            <div className={`p-2.5 rounded-xl border flex items-center justify-between text-[11px] ${
              inspectAuditEmployee.employee.status === 'INACTIVE'
                ? 'bg-rose-50 border-rose-200'
                : 'bg-slate-50 border-slate-200'
            }`}>
              <div>
                <span className="text-slate-500 font-medium">मोबाइल ऐप लॉगिन आईडी: </span>
                <span className="font-mono font-bold text-cyan-700 ml-1">
                  {inspectAuditEmployee.employee.loginId || inspectAuditEmployee.employee.empId}
                </span>
                <span className="text-slate-500 mx-2">|</span>
                <span className="text-slate-500 font-medium">पासवर्ड: </span>
                {newPw && newPw.id === inspectAuditEmployee.employee.id ? (
                  <span className="font-mono font-bold text-emerald-700 ml-1 select-all">{newPw.password}</span>
                ) : (
                  <span className="font-mono font-bold text-slate-400 ml-1">••••••••</span>
                )}
                {isOwner && (
                  <button
                    type="button"
                    disabled={pwBusy}
                    onClick={() =>
                      newPw && newPw.id === inspectAuditEmployee.employee.id
                        ? setNewPw(null)
                        : showPw(inspectAuditEmployee.employee.id)
                    }
                    className="ml-2 text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded hover:bg-emerald-100 disabled:opacity-60"
                  >
                    {newPw && newPw.id === inspectAuditEmployee.employee.id ? '🙈 छुपाओ' : '👁 दिखाओ'}
                  </button>
                )}
                {isOwner && newPw && newPw.id === inspectAuditEmployee.employee.id && (
                  <button
                    type="button"
                    onClick={() => navigator.clipboard?.writeText(newPw.password).catch(() => {})}
                    className="ml-1 text-[10px] font-bold text-slate-700 bg-slate-100 border border-slate-300 px-2 py-0.5 rounded hover:bg-slate-200"
                  >
                    📋 कॉपी
                  </button>
                )}
                {isOwner && inspectAuditEmployee.employee.status !== 'INACTIVE' && (
                  <button
                    type="button"
                    disabled={pwBusy}
                    onClick={() => resetPw(inspectAuditEmployee.employee.id, inspectAuditEmployee.employee.fullName)}
                    className="ml-2 text-[10px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded hover:bg-indigo-100 disabled:opacity-60"
                  >
                    {pwBusy ? '…' : 'नया पासवर्ड बनाओ'}
                  </button>
                )}
                {newPw && newPw.id === inspectAuditEmployee.employee.id && (
                  <div className="text-[10px] text-amber-700 mt-1">
                    {newPw.fresh ? 'Naya password ban gaya. Employee ko de do.' : 'Ye 30 second me apne aap chhup jayega.'}
                  </div>
                )}
                {pwError && <div className="text-[10px] text-rose-600 mt-1">{pwError}</div>}
              </div>
              {inspectAuditEmployee.employee.status === 'INACTIVE' ? (
                <span className="text-[10px] text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded font-bold">
                  🚫 लॉगिन अवरुद्ध (Deactivated)
                </span>
              ) : (
                <span className="text-[10px] text-indigo-600 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded">
                  ✓ App Access Ready
                </span>
              )}
            </div>

            {/* If Client Visit is present */}
            {inspectAuditEmployee.record?.clientVisit && (
              <div className="bg-cyan-50 border border-cyan-200 rounded-xl p-3 text-[11px] text-cyan-700 space-y-1">
                <div className="font-bold flex items-center gap-1.5 text-cyan-800">
                  <MapPin className="w-3.5 h-3.5 text-cyan-600" />
                  <span>अधिकृत क्लाइंट विजिट (Verified Client Onsite Visit):</span>
                </div>
                <div><strong>कंपनी / क्लाइंट:</strong> {inspectAuditEmployee.record.clientVisit.clientName}</div>
                <div><strong>स्थान:</strong> {inspectAuditEmployee.record.clientVisit.clientLocation}</div>
                <div><strong>उद्देश्य:</strong> {inspectAuditEmployee.record.clientVisit.purpose}</div>
                {inspectAuditEmployee.record.clientVisit.contactPerson && (
                  <div><strong>क्लाइंट से मिले:</strong> {inspectAuditEmployee.record.clientVisit.contactPerson} {inspectAuditEmployee.record.clientVisit.contactPhone && `(${inspectAuditEmployee.record.clientVisit.contactPhone})`}</div>
                )}
                <div className="text-[10px]">Photos aur poori detail: sidebar → <strong>Field Visits</strong></div>
                <div className="text-[10px] text-emerald-600 font-semibold pt-0.5">
                  ✓ स्टेटस: PRESENT (On-Duty) — गैरहाजिरी नहीं लगाई गई
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Office se bahar jaana-aana (aaj)
              </div>
              <OutingList record={inspectAuditEmployee.record} />
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Geofence & Event Telemetry Trail
              </div>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 space-y-2 max-h-60 overflow-y-auto">
                <EventTrail events={inspectAuditEmployee.record?.events} />
              </div>
            </div>

            <div className="pt-2 text-right">
              <button
                onClick={() => setInspectAuditEmployee(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-900 rounded-xl text-xs font-semibold"
              >
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add Employee Modal (Admin Section Feature) */}
      {showAddEmployeeModal && (
        <AddEmployeeModal
          offices={offices}
          shifts={shifts}
          employees={employees}
          onAddEmployee={onAddEmployee}
          onClose={() => setShowAddEmployeeModal(false)}
        />
      )}

    </div>
    </div>
  );
}
