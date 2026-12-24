import { useEffect, useState } from 'react';
import { DEPARTMENTS } from '../../data/departments';
import { Avatar } from './Avatar';
import { OutingBadge } from './OutingBadge';
import { Employee, AttendanceRecord, Office, Shift } from '../../types';
import { DeactivateEmployeeModal } from './DeactivateEmployeeModal';
import { DeleteEmployeeModal } from './DeleteEmployeeModal';
import { ManualAttendanceModal } from './ManualAttendanceModal';
import { useAccess } from '../../lib/access';
import { logCallApi } from '../../lib/api';
import { downloadCSV } from '../../utils/csv';
import {
  Search,
  Download,
  Eye,
  CheckCircle2,
  AlertTriangle,
  Briefcase,
  Building,
  MapPin,
  ShieldCheck,
  UserX,
  UserCheck,
  UserPlus,
  Trash2,
} from 'lucide-react';

interface AttendanceRosterProps {
  employees: Employee[];
  attendanceRecords: AttendanceRecord[];
  offices: Office[];
  shifts: Shift[];
  holiday?: { isHoliday: boolean; name?: string } | null;
  onViewEmployeeAudit: (employee: Employee, record?: AttendanceRecord) => void;
  onToggleEmployeeStatus: (employeeId: string, newStatus: 'ACTIVE' | 'INACTIVE', reason?: string) => void;
  onDeleteEmployee: (employeeId: string, confirmEmpId: string) => Promise<void>;
}

function getLiveWorkingMinutes(record?: AttendanceRecord): number {
  if (!record) return 0;
  if (record.checkOutTime && record.workingMinutes && record.workingMinutes > 0) return record.workingMinutes;
  if (!record.checkInTime) return 0;
  const parseTime = (t: string): number | null => {
    const m = t.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ap = (m[4] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  };
  const start = parseTime(record.checkInTime);
  if (start === null) return 0;
  let end = record.checkOutTime ? parseTime(record.checkOutTime) : null;
  if (end === null) {
    const nowIST = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' }));
    end = nowIST.getHours() * 60 + nowIST.getMinutes();
  }
  const diff = end - start;
  return diff > 0 ? diff : 0;
}

export function AttendanceRoster({
  employees,
  attendanceRecords,
  offices,
  shifts,
  holiday,
  onViewEmployeeAudit,
  onToggleEmployeeStatus,
  onDeleteEmployee,
}: AttendanceRosterProps) {
  // Har 20 second me "Bahar: N min" taaza karo
  const [nowTick, setNowTick] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);
  const fmtIST = (iso?: string) =>
    iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }) : '';
  const callEmployee = (empId: string, phone?: string) => {
    logCallApi(empId).catch(() => {}); // "Call kiya" portal par dikhe
    if (phone) window.location.href = `tel:${phone.replace(/\s+/g, '')}`;
  };
  const isHoliday = Boolean(holiday?.isHoliday);
  // Holiday par jis ka check-in nahi: na Present na Absent, seedha HOLIDAY
  const statusOf = (record?: AttendanceRecord) => (isHoliday && !record?.checkInTime ? 'HOLIDAY' : record?.status || 'SCHEDULED');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [selectedWorkType, setSelectedWorkType] = useState<'ALL' | 'IN_OFFICE' | 'FIELD_WORK'>('ALL');
  const [selectedAccountStatus, setSelectedAccountStatus] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [exported, setExported] = useState(false);
  const [employeeToDeactivate, setEmployeeToDeactivate] = useState<Employee | null>(null);
  const [employeeToDelete, setEmployeeToDelete] = useState<Employee | null>(null);
  const [employeeForManual, setEmployeeForManual] = useState<Employee | null>(null);
  const canManual = useAccess().can('roster', 'edit'); // view-only ko manual present nahi

  // Naye department list + purane employees ke wo department jo list me nahi hain
  const departments = [
    'ALL',
    ...DEPARTMENTS,
    ...Array.from(new Set(employees.map((e) => e.department).filter((d) => d && !DEPARTMENTS.includes(d)))),
  ];
  const statuses = ['ALL', ...(isHoliday ? ['HOLIDAY'] : []), 'PRESENT', 'HALF_DAY', 'CHECKED_OUT', 'ON_BREAK', 'ON_DUTY', 'ON_LEAVE', 'ABSENT'];

  const filtered = employees.filter((emp) => {
    const matchesSearch =
      emp.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.empId.toLowerCase().includes(searchTerm.toLowerCase()) ||
      emp.designation.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesDept = selectedDept === 'ALL' || emp.department === selectedDept;

    const matchesWorkType =
      selectedWorkType === 'ALL' || (emp.workType || 'IN_OFFICE') === selectedWorkType;

    const record = attendanceRecords.find((a) => a.employeeId === emp.id);
    const status = statusOf(record);
    const matchesStatus = selectedStatus === 'ALL' || status === selectedStatus;

    const matchesAccountStatus =
      selectedAccountStatus === 'ALL' ||
      (selectedAccountStatus === 'INACTIVE' ? emp.status === 'INACTIVE' : emp.status !== 'INACTIVE');

    return matchesSearch && matchesDept && matchesWorkType && matchesStatus && matchesAccountStatus;
  });

  // Jo employees abhi filter me dikh rahe hain unka daily attendance roster CSV me download hota hai
  const handleExportCSV = async () => {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
    const header = [
      'Date', 'Emp ID', 'Employee Name', 'Designation', 'Department', 'Work Type', 'Office / Branch', 'Shift',
      'Status', 'Late', 'Check-In', 'Check-Out', 'Working Hours', 'Break (min)', 'Overtime (min)', 'Early Exit',
      'Client Visit', 'Verification', 'Marked By', 'Manual Reason', 'Flag Reason', 'ID Status',
    ];
    const rows = filtered.map((emp) => {
      const record = attendanceRecords.find((a) => a.employeeId === emp.id);
      const office = offices.find((o) => o.id === emp.officeId);
      const shift = shifts.find((sh) => sh.id === (record?.shiftId || emp.shiftId));
      const mins = getLiveWorkingMinutes(record);
      return [
        record?.date || today,
        emp.empId,
        emp.fullName,
        emp.designation,
        emp.department,
        (emp.workType || 'IN_OFFICE') === 'FIELD_WORK' ? 'Field Work' : 'WFO (Office)',
        office?.name || emp.branch,
        shift ? `${shift.name} (${shift.startTime} - ${shift.endTime})` : '',
        statusOf(record),
        record?.isLate ? 'Yes' : 'No',
        record?.checkInTime || '',
        record?.checkOutTime || '',
        `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`,
        record?.breakMinutes || 0,
        record?.overtimeMinutes || 0,
        record?.isEarlyExit ? 'Yes' : 'No',
        record?.clientVisit ? `${record.clientVisit.clientName} - ${record.clientVisit.clientLocation}` : '',
        record?.verificationStatus || '',
        record?.source === 'ADMIN' && record.manualReason ? 'Verified by Admin' : record ? 'Auto / App' : '',
        record?.manualReason || '',
        record?.flagReason || '',
        emp.status === 'INACTIVE' ? 'Inactive' : 'Active',
      ];
    });
    try {
      await downloadCSV(`Daily_Attendance_Roster_${today}.csv`, header, rows);
      setExported(true);
      setTimeout(() => setExported(false), 2000);
    } catch {
      alert('CSV download nahi ho paayi, dobara try karo');
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl space-y-4 p-5">
      {/* Top Header with Add Employee & Export */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h3 className="font-bold text-slate-900 text-base">दैनिक उपस्थिति रजिस्टर (Daily Attendance Roster)</h3>
          <p className="text-xs text-slate-500">
            Real-time verification with WFO (Office) Geofencing & Field Staff Client Attendance
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-xl transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exported ? 'Exported CSV' : 'Export Excel / CSV'}</span>
          </button>
        </div>
      </div>

      {isHoliday && (
        <div className="flex items-center gap-3 rounded-2xl border border-pink-200 bg-gradient-to-r from-pink-50 via-rose-50 to-amber-50 px-4 py-3">
          <span className="text-2xl">🎉</span>
          <div className="text-sm">
            <div className="font-extrabold text-rose-700">Aaj Holiday hai{holiday?.name ? `: ${holiday.name}` : ''}</div>
            <div className="text-xs text-slate-600">Aaj kisi ko Present ya Absent nahi lagega. Sab ka status HOLIDAY dikhega.</div>
          </div>
        </div>
      )}

      {/* Filters Bar: Search, Work Type, Dept, Status */}
      <div className="flex flex-wrap items-center gap-3">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Search employee by name, ID or role..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-indigo-500"
          />
        </div>

        {/* WORK TYPE FILTER (User Specific Requirement!) */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 hidden sm:inline">Work Type:</span>
          <select
            value={selectedWorkType}
            onChange={(e) => setSelectedWorkType(e.target.value as any)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-cyan-600 font-semibold focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Work Types (सभी)</option>
            <option value="IN_OFFICE">🏢 WFO – Office se kaam (ऑफिस में)</option>
            <option value="FIELD_WORK">🚗 Field Work Only (फील्ड में)</option>
          </select>
        </div>

        {/* Dept Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 hidden sm:inline">Dept:</span>
          <select
            value={selectedDept}
            onChange={(e) => setSelectedDept(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-indigo-500"
          >
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>

        {/* Status Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 hidden sm:inline">Status:</span>
          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-indigo-500"
          >
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        {/* Account Status Filter */}
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-slate-500 hidden sm:inline">ID Status:</span>
          <select
            value={selectedAccountStatus}
            onChange={(e) => setSelectedAccountStatus(e.target.value as any)}
            className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Accounts (सभी आईडी)</option>
            <option value="ACTIVE">✓ Active Only (सक्रिय)</option>
            <option value="INACTIVE">🚫 Deactivated (कंपनी छोड़ चुके)</option>
          </select>
        </div>
      </div>

      {/* Attendance Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
              <th className="py-3 px-4">Employee</th>
              <th className="py-3 px-4">Work Type (प्रकार)</th>
              <th className="py-3 px-4">Department & Base</th>
              <th className="py-3 px-4">Status & Details</th>
              <th className="py-3 px-4">Check-In</th>
              <th className="py-3 px-4">Working Hours</th>
              <th className="py-3 px-4">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 text-slate-700">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-500">
                  No employee attendance records match the selected filters.
                </td>
              </tr>
            ) : (
              filtered.map((emp) => {
                const record = attendanceRecords.find((a) => a.employeeId === emp.id);
                const office = offices.find((o) => o.id === emp.officeId);
                const status = statusOf(record);
                const isLate = record?.isLate;
                const isFieldWork = (emp.workType || 'IN_OFFICE') === 'FIELD_WORK';
                const hasClientVisit = record?.clientVisit;

                return (
                  <tr key={emp.id} className="hover:bg-slate-50 transition-colors">
                    {/* Employee */}
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <Avatar src={emp.avatar} name={emp.fullName} className="w-8 h-8 rounded-full border border-slate-300 object-cover" />
                        <div>
                          <div className="font-semibold text-slate-900">{emp.fullName}</div>
                          <div className="text-[10px] text-slate-500 font-mono">{emp.empId}</div>
                        </div>
                      </div>
                    </td>

                    {/* Work Type Badge (User Specific Requirement!) */}
                    <td className="py-3 px-4">
                      {isFieldWork ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold bg-cyan-50 text-cyan-700 border border-cyan-200">
                          <Briefcase className="w-3 h-3 text-cyan-600" />
                          <span>Field Work</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          <Building className="w-3 h-3 text-indigo-600" />
                          <span>WFO (Office)</span>
                        </span>
                      )}
                    </td>

                    {/* Department & Office */}
                    <td className="py-3 px-4">
                      <div className="text-slate-900 font-medium">{emp.department}</div>
                      <div className="text-[10px] text-slate-500">{office?.name || emp.branch}</div>
                    </td>

                    {/* Status & Client Visit Info */}
                    <td className="py-3 px-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              status === 'PRESENT' || status === 'ON_DUTY' || status === 'CHECKED_OUT'
                                ? 'bg-emerald-400'
                                : status === 'ON_BREAK' || status === 'HALF_DAY'
                                ? 'bg-amber-400'
                                : status === 'ON_LEAVE'
                                ? 'bg-purple-400'
                                : status === 'HOLIDAY'
                                ? 'bg-pink-400'
                                : 'bg-rose-400'
                            }`}
                          />
                          <span className="font-semibold text-slate-900">
                            {status === 'HOLIDAY' ? '🎉 HOLIDAY' : status === 'ON_DUTY' ? 'PRESENT (On-Duty)' : status === 'HALF_DAY' ? 'HALF DAY' : status === 'CHECKED_OUT' ? 'CHECKED OUT (din poora)' : status}
                          </span>
                          {isLate && (
                            <span className="text-[9px] font-mono font-bold text-amber-600 bg-amber-50 px-1 py-0.2 rounded border border-amber-200">
                              LATE
                            </span>
                          )}
                          {emp.workType === 'FIELD_WORK' && record?.locationType === 'OFFICE' && (
                            <span className="text-[9px] font-mono font-bold text-emerald-700 bg-emerald-50 px-1 py-0.2 rounded border border-emerald-200" title="Field staff abhi office me kaam kar raha hai">
                              OFFICE ME
                            </span>
                          )}
                          {emp.workType === 'FIELD_WORK' && record?.locationType === 'FIELD' && (
                            <span className="text-[9px] font-mono font-bold text-cyan-700 bg-cyan-50 px-1 py-0.2 rounded border border-cyan-200" title="Field staff abhi office se bahar (field par) hai">
                              FIELD PAR
                            </span>
                          )}
                          <OutingBadge record={record} />
                          {record?.signalLost && (
                            <span
                              className="text-[9px] font-mono font-bold text-rose-600 bg-rose-50 px-1 py-0.2 rounded border border-rose-200"
                              title="Kuch minute se location nahi aa rahi: app band ya location off ho sakti hai"
                            >
                              NO SIGNAL
                            </span>
                          )}
                        </div>

                        {/* Office radius se bahar: live timer + call */}
                        {record?.outsideSince && !record.checkOutTime && ['PRESENT', 'ON_DUTY'].includes(record.status) && emp.workType !== 'FIELD_WORK' && (() => {
                          const mins = Math.max(0, Math.floor((nowTick - new Date(record.outsideSince).getTime()) / 60000));
                          const warned = Boolean(record.exitWarnedAt);
                          return (
                            <div className="space-y-1">
                              <div className={`text-[10px] px-1.5 py-0.5 rounded border flex items-center gap-1 font-bold ${warned ? 'text-rose-700 bg-rose-50 border-rose-300 animate-pulse' : 'text-amber-700 bg-amber-50 border-amber-200'}`}>
                                <MapPin className="w-3 h-3 shrink-0" />
                                <span>Bahar: {mins} min</span>
                                {warned && <span>· chetavani gayi</span>}
                              </div>
                              {(warned || mins >= 5) && (
                                <button
                                  type="button"
                                  onClick={() => callEmployee(emp.id, emp.phone)}
                                  className="text-[10px] font-bold text-white bg-gradient-to-r from-rose-500 to-orange-500 px-2 py-0.5 rounded-full shadow flex items-center gap-1"
                                >
                                  📞 Call karo
                                </button>
                              )}
                            </div>
                          );
                        })()}
                        {record?.lastCallAt && (
                          <div className="text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-200 rounded px-1.5 py-0.5" title={record.lastCallBy || ''}>
                            📞 Call kiya {fmtIST(record.lastCallAt)}{(record.callCount || 0) > 1 ? ` (${record.callCount} baar)` : ''}
                          </div>
                        )}

                        {/* Check-out: shift poori hui ya beech me gaya */}
                        {record?.checkOutTime && record.shiftCompleted && (
                          <div
                            className="text-[10px] text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 flex items-center gap-1"
                            title={record.checkOutReason === 'SHIFT_COMPLETE_AUTO' ? 'Shift ke baad phone ki location band thi: last location ke time par check-out maana gaya' : record.checkOutReason === 'DAY_END_AUTO' ? 'Din ke aakhri time par auto check-out' : 'Shift poori karke office se nikle'}
                          >
                            <CheckCircle2 className="w-3 h-3 shrink-0" />
                            <span className="font-bold">SHIFT POORI</span>
                            <span className="font-mono">· nikle {record.checkOutTime}</span>
                            {record.checkOutReason === 'SHIFT_COMPLETE_AUTO' && <span className="opacity-70">(auto)</span>}
                          </div>
                        )}
                        {record?.checkOutTime && !record.shiftCompleted && record.isEarlyExit && (
                          <div className="text-[10px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200 flex items-center gap-1" title="Shift khatam hone se pehle office se chale gaye">
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span className="font-bold">SHIFT ADHURI</span>
                            <span className="font-mono">· gaye {record.checkOutTime}</span>
                          </div>
                        )}

                        {/* If field work employee checked in at client site */}
                        {hasClientVisit && (
                          <div className="text-[10px] text-cyan-700 bg-cyan-50 p-1 rounded border border-cyan-200 flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-cyan-600 shrink-0" />
                            <span className="truncate max-w-[200px]" title={`${hasClientVisit.clientName} - ${hasClientVisit.clientLocation}`}>
                              {hasClientVisit.clientName}
                            </span>
                          </div>
                        )}
                      </div>
                    </td>

                    {/* In Time */}
                    <td className="py-3 px-4 font-mono">
                      {record?.checkInTime ? (
                        <span className="text-slate-900 font-medium">{record.checkInTime}</span>
                      ) : (
                        <span className="text-slate-500">--:--</span>
                      )}
                    </td>

                    {/* Working Hours */}
                    <td className="py-3 px-4 font-mono">
                      {record?.workingMinutes ? (
                        <span className="text-emerald-600 font-medium">
                          {Math.floor(record.workingMinutes / 60)}h {record.workingMinutes % 60}m
                        </span>
                      ) : (
                        <span className="text-slate-500">0h 00m</span>
                      )}
                    </td>

                    {/* Verification */}
                    <td className="py-3 px-4">
                      {record?.source === 'ADMIN' && record.manualReason ? (
                        <span
                          className="flex items-center gap-1 text-indigo-700 text-[11px] font-semibold"
                          title={`Karan: ${record.manualReason}`}
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Verified by Admin</span>
                        </span>
                      ) : hasClientVisit ? (
                        <span className="flex items-center gap-1 text-cyan-600 text-[11px] font-medium" title="Client Site Geo-Verified">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Client GPS Verified</span>
                        </span>
                      ) : record?.verificationStatus === 'FLAGGED_REVIEW' ? (
                        <span className="flex items-center gap-1 text-rose-600 text-[11px] font-medium">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>Review Req.</span>
                        </span>
                      ) : !record?.checkInTime && (status === 'SCHEDULED' || status === 'HOLIDAY') ? (
                        <span className="text-slate-400 text-[11px]">—</span>
                      ) : (
                        <span className="flex items-center gap-1 text-emerald-600 text-[11px] font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Office Geofence</span>
                        </span>
                      )}
                      {canManual && !record?.checkInTime && status !== 'ON_LEAVE' && emp.status !== 'INACTIVE' && (
                        <button
                          type="button"
                          onClick={() => setEmployeeForManual(emp)}
                          title="Mobile kharab ho to admin manual present laga sakta hai"
                          className="mt-1.5 flex items-center gap-1 px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-[10px] font-bold transition-colors"
                        >
                          <UserPlus className="w-3 h-3" />
                          <span>Manual Present</span>
                        </button>
                      )}
                    </td>

                    {/* App Access / ID Deactivate Action (User Request) */}
                    
                    {/* Audit Action */}
                    
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile kharab ho to admin manual present */}
      {employeeForManual && <ManualAttendanceModal employee={employeeForManual} onClose={() => setEmployeeForManual(null)} />}

      {/* Deactivate / Reactivate Employee Modal */}
      {employeeToDeactivate && (
        <DeactivateEmployeeModal
          employee={employeeToDeactivate}
          onConfirm={(empId, newStatus, reason) => {
            onToggleEmployeeStatus(empId, newStatus, reason);
            setEmployeeToDeactivate(null);
          }}
          onClose={() => setEmployeeToDeactivate(null)}
        />
      )}

      {/* Employee ki poori profile delete */}
      {employeeToDelete && (
        <DeleteEmployeeModal
          employee={employeeToDelete}
          onConfirm={onDeleteEmployee}
          onClose={() => setEmployeeToDelete(null)}
        />
      )}
    </div>
  );
}
