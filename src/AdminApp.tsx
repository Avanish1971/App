import { useState, useEffect, useRef } from 'react';
import { buildPayrollRun } from './utils/payrollRun';
import {
  getEmployees,
  addEmployeeApi,
  uploadEmployeeDocumentApi,
  uploadEmployeePhotoApi,
  transferEmployeeApi,
  updateEmployeeStatusApi,
  deleteEmployeeApi,
  getOffices,
  updateOfficeRadiusApi,
  addOfficeApi,
  updateOfficeApi,
  deleteOfficeApi,
  getShifts,
  getAttendance,
  getLeaves,
  actionLeaveApi,
  getRegularizations,
  actionRegularizationApi,
  getExpenses,
  getRecoveriesApi,
  actionExpenseApi,
  getAuditLogs,
  getPolicy,
  savePolicyApi,
} from './lib/api';
import type { OfficeInput } from './lib/api';
import { clearToken, getToken, isTokenValid, AUTH_EXPIRED_EVENT } from './lib/auth';
import { useLiveEvents } from './lib/realtime';
import { useCompany } from './lib/useCompany';
import { CompanyProfileModal } from './components/admin/CompanyProfileModal';
import { PendingDocument, DOC_TYPE_LABELS, readFileAsBase64 } from './lib/files';
import type { PickedPhoto } from './components/admin/AvatarPicker';
import { LiveToasts, LiveToast } from './components/admin/LiveToasts';
import {
  Office,
  Shift,
  Employee,
  AttendanceRecord,
  LeaveRequest,
  RegularizationRequest,
  ExpenseClaim,
  PayrollRun,
  AttendancePolicy,
  AuditLogEntry,
} from './types';
import { AdminDashboard } from './components/admin/AdminDashboard';
import { AdminLoginGate } from './components/admin/AdminLoginGate';
import { UpdateBanner } from './components/UpdateBanner.tsx';
import { AdminLoadingScreen } from './components/admin/AdminLoadingScreen';
import { AccessProvider, AccessInfo, OWNER_ACCESS, tokenRole } from './lib/access';
import { getMyAccessApi } from './lib/api';
import { Lock } from 'lucide-react';
import { ShieldCheck, Radio } from 'lucide-react';

// Admin website: pehle login page, login ke baad hi portal
export default function AdminApp() {
  // Pehle se valid login hai to seedha portal, nahi to login page
  const [authed, setAuthed] = useState<boolean>(() => isTokenValid(getToken('admin')));

  const [offices, setOffices] = useState<Office[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [regularizations, setRegularizations] = useState<RegularizationRequest[]>([]);
  const [expenses, setExpenses] = useState<ExpenseClaim[]>([]);
  const [pendingRecoveries, setPendingRecoveries] = useState(0);
  // Payroll abhi bhi client par banta hai (backend me payroll route nahi hai)
  const [payrollRun, setPayrollRun] = useState<PayrollRun | null>(null);
  const [policy, setPolicy] = useState<AttendancePolicy | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0); // 0-100: kitne API call poore hue
  const [loadReady, setLoadReady] = useState(false); // saara data aa gaya (loading screen ki bar poori hone par panel khulta hai)
  const [loadError, setLoadError] = useState<string | null>(null);
  // Role & Access: ye login owner (admin) hai ya admin ka diya hua seemit access
  const [access, setAccess] = useState<AccessInfo>(OWNER_ACCESS);
  const [noAccess, setNoAccess] = useState(false);
  const accessRef = useRef<AccessInfo>(OWNER_ACCESS);

  // Logout / token expire par purana data screen se hata do
  const resetData = () => {
    setOffices([]);
    setShifts([]);
    setEmployees([]);
    setAttendanceRecords([]);
    setLeaves([]);
    setRegularizations([]);
    setExpenses([]);
    setPendingRecoveries(0);
    setAuditLogs([]);
    setPolicy(null);
    setPayrollRun(null);
    setLoadError(null);
    setNoAccess(false);
    setAccess(OWNER_ACCESS);
    accessRef.current = OWNER_ACCESS;
    setIsLoading(true);
  };

  const handleLogout = () => {
    clearToken('admin');
    resetData();
    setAuthed(false);
  };

  // Server ne bola "token galat/expire" -> login page
  useEffect(() => {
    const onExpired = () => {
      resetData();
      setAuthed(false);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  // Login hone ke baad hi data mangao
  useEffect(() => {
    if (!authed) return;
    async function loadAll() {
      try {
        setIsLoading(true);
        setLoadProgress(0);
        setLoadReady(false);
        // Har API call poora hone par progress bar aage badhe
        const TOTAL_CALLS = 9;
        let doneCalls = 0;
        const track = <T,>(p: Promise<T>): Promise<T> =>
          p.then((v) => {
            doneCalls += 1;
            setLoadProgress(Math.round((doneCalls / TOTAL_CALLS) * 100));
            return v;
          });
        // Pehle pata karo ye login kaun hai aur use kya-kya mila hai
        let me: AccessInfo;
        try {
          me = await getMyAccessApi();
        } catch (e) {
          // Purana server (Role & Access nahi) ho to owner maano. Staff token ho to galti dikhao.
          if (tokenRole(getToken('admin')) === 'staff') throw e;
          me = OWNER_ACCESS;
        }
        setAccess(me);
        accessRef.current = me;
        const has = (...m: string[]) => me.role === 'owner' || m.some((x) => Boolean(me.permissions[x]));
        if (!has(...Object.keys(me.permissions))) {
          // Is login ko abhi koi hissa nahi diya gaya
          setNoAccess(true);
          setLoadProgress(100);
          setLoadReady(true);
          return;
        }
        setNoAccess(false);
        const none = <T,>(v: T): Promise<T> => Promise.resolve(v);
        const [
          officesData,
          shiftsData,
          employeesData,
          attendanceData,
          leavesData,
          regularizationsData,
          expensesData,
          auditLogsData,
          policyData,
        ] = await Promise.all([
          track(getOffices()),
          track(getShifts()),
          track(getEmployees()),
          track(has('roster', 'monthly', 'map', 'visits', 'employees', 'approvals') ? getAttendance() : none([])),
          track(has('approvals') ? getLeaves() : none([])),
          track(has('approvals') ? getRegularizations() : none([])),
          track(has('approvals') ? getExpenses() : none([])),
          track(has('audit') ? getAuditLogs() : none([])),
          track(getPolicy()),
        ]);

        setOffices(officesData);
        setShifts(shiftsData);
        setEmployees(employeesData);
        setAttendanceRecords(attendanceData);
        setLeaves(leavesData);
        setRegularizations(regularizationsData);
        setExpenses(expensesData);
        refreshPendingRecoveries();
        setAuditLogs(auditLogsData);
        setPolicy(policyData);
        setPayrollRun(buildPayrollRun(employeesData));
        setLoadError(null);
        // Loading screen ki bar 100% hote hi (onFinished) portal khulega
        setLoadProgress(100);
        setLoadReady(true);
      } catch (err) {
        console.error('Failed to load data from backend:', err);
        setLoadError(
          err instanceof Error ? err.message : 'Could not reach the backend. Is the server running?'
        );
        setIsLoading(false); // error page turant dikhao
      }
    }

    loadAll();
  }, [authed]);

  // Admin screen: har 30 second me attendance aur employees ki location taaza karo
  useEffect(() => {
    if (!authed || isLoading || loadError) return;
    const timer = setInterval(async () => {
      try {
        const me = accessRef.current;
        const needAtt = me.role === 'owner' || ['roster', 'monthly', 'map', 'visits', 'employees', 'approvals'].some((m) => me.permissions[m]);
        const [att, emps] = await Promise.all([needAtt ? getAttendance() : Promise.resolve([]), getEmployees()]);
        setAttendanceRecords(att);
        setEmployees(emps);
        // Naye kharche / recovery requests bhi taaza
        if (me.role === 'owner' || me.permissions.approvals) getExpenses().then(setExpenses).catch(() => {});
        refreshPendingRecoveries();
      } catch {
        // network atka to agli baar phir koshish hogi
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [authed, isLoading, loadError]);

  // ---- Admin actions — each one now calls the backend, then updates local state ----

  const handleUpdateOfficeRadius = async (officeId: string, newRadius: number) => {
    setOffices((prev) => prev.map((o) => (o.id === officeId ? { ...o, radiusMeters: newRadius } : o)));
    try {
      await updateOfficeRadiusApi(officeId, newRadius);
    } catch (err) {
      console.error('Failed to save office radius:', err);
    }
  };

  const handleActionLeave = async (id: string, action: 'APPROVED' | 'REJECTED') => {
    try {
      const updated = await actionLeaveApi(id, action, 'Sneha Kulkarni (HR)');
      setLeaves((prev) => prev.map((l) => (l.id === id ? updated : l)));
    } catch (err) {
      console.error('Failed to update leave:', err);
    }
  };

  const handleActionRegularization = async (id: string, action: 'APPROVED' | 'REJECTED') => {
    try {
      const updated = await actionRegularizationApi(id, action);
      setRegularizations((prev) => prev.map((r) => (r.id === id ? updated : r)));
    } catch (err) {
      console.error('Failed to update regularization:', err);
    }
  };

  // Recovery requests ki baaki ginti (sidebar badge ke liye)
  const refreshPendingRecoveries = () => {
    const me = accessRef.current;
    if (me.role !== 'owner' && !me.permissions.recovery) return;
    getRecoveriesApi({ status: 'PENDING' }).then((l) => setPendingRecoveries(l.length)).catch(() => {});
  };

  const handleActionExpense = async (id: string, action: 'APPROVED' | 'REJECTED', note?: string) => {
    try {
      const updated = await actionExpenseApi(id, action, note);
      setExpenses((prev) => prev.map((e) => (e.id === id ? updated : e)));
    } catch (err) {
      console.error('Failed to update expense:', err);
    }
  };

  const handleLockPayroll = () => {
    setPayrollRun((prev) =>
      prev
        ? {
            ...prev,
            status: 'LOCKED',
            lockedAt: new Date().toLocaleString(),
            lockedBy: 'Kavita Patel (Finance Manager)',
          }
        : prev
    );
  };

  const handleSavePolicy = async (newPolicy: AttendancePolicy) => {
    setPolicy(newPolicy);
    try {
      await savePolicyApi(newPolicy);
    } catch (err) {
      console.error('Failed to save policy:', err);
    }
  };

  // Employee banao, phir uske documents ek-ek karke upload karo. Error aaye to modal ko dikhane ke liye throw.
  const handleAddEmployee = async (newEmployee: Employee, docs: PendingDocument[], photo: PickedPhoto | null) => {
    const created = await addEmployeeApi(newEmployee);
    setEmployees((prev) => [created, ...prev]);
    const failed: string[] = [];
    if (photo) {
      try {
        const withPhoto = await uploadEmployeePhotoApi(created.id, { photoBase64: photo.base64, photoMime: photo.mime });
        setEmployees((prev) => prev.map((e) => (e.id === created.id ? { ...e, ...withPhoto } : e)));
      } catch {
        failed.push('Profile Photo');
      }
    }
    for (const d of docs) {
      try {
        await uploadEmployeeDocumentApi(created.id, {
          type: d.type,
          label: d.label,
          fileName: d.file.name,
          mimeType: d.file.type,
          dataBase64: await readFileAsBase64(d.file),
        });
      } catch {
        failed.push(d.label || DOC_TYPE_LABELS[d.type]);
      }
    }
    return { failed };
  };

  // Admin ne employee ki photo badli: list me bhi naya photo dikhe
  const handleEmployeeUpdated = (updated: Employee) => {
    setEmployees((prev) => prev.map((e) => (e.id === updated.id ? { ...e, ...updated } : e)));
  };

  // Employee ko doosre branch me bhejo
  const handleTransferEmployee = async (
    employeeId: string,
    payload: { officeId: string; shiftId?: string; reportingManager?: string; reason?: string }
  ) => {
    const updated = await transferEmployeeApi(employeeId, payload);
    setEmployees((prev) => prev.map((e) => (e.id === employeeId ? { ...e, ...updated } : e)));
  };

  const handleToggleEmployeeStatus = async (
    employeeId: string,
    newStatus: 'ACTIVE' | 'INACTIVE',
    reason?: string
  ) => {
    try {
      const updated = await updateEmployeeStatusApi(employeeId, newStatus, reason);
      setEmployees((prev) => prev.map((emp) => (emp.id === employeeId ? updated : emp)));
    } catch (err) {
      console.error('Failed to update employee status:', err);
    }
  };

  // Employee ki poori profile (aur uska attendance/leave/expense record) hamesha ke liye hatao
  const handleDeleteEmployee = async (employeeId: string, confirmEmpId: string) => {
    await deleteEmployeeApi(employeeId, confirmEmpId);
    setEmployees((prev) => prev.filter((e) => e.id !== employeeId));
    setAttendanceRecords((prev) => prev.filter((a) => a.employeeId !== employeeId));
    setLeaves((prev) => prev.filter((l) => l.employeeId !== employeeId));
    setRegularizations((prev) => prev.filter((r) => r.employeeId !== employeeId));
    setExpenses((prev) => prev.filter((x) => x.employeeId !== employeeId));
  };

  // ---- Office locations (admin) ----

  const handleAddOffice = async (data: OfficeInput) => {
    const created = await addOfficeApi(data);
    setOffices((prev) => [...prev, created]);
  };

  const handleUpdateOffice = async (id: string, data: OfficeInput) => {
    const updated = await updateOfficeApi(id, data);
    setOffices((prev) => prev.map((o) => (o.id === id ? updated : o)));
  };

  const handleDeleteOffice = async (id: string, moveToOfficeId?: string) => {
    await deleteOfficeApi(id, moveToOfficeId);
    const destination = offices.find((o) => o.id === moveToOfficeId);
    setOffices((prev) => prev.filter((o) => o.id !== id));
    // Us office ke employees: dusre office me ya (moveTo na ho to) bina office ke
    setEmployees((prev) =>
      prev.map((e) =>
        e.officeId === id
          ? { ...e, officeId: moveToOfficeId || '', branch: destination ? destination.city : e.branch }
          : e
      )
    );
  };


  // ---- Real-time: employee office me aate hi (ya late/absent hote hi) turant yahan dikhe ----
  const attendanceRef = useRef(attendanceRecords);
  attendanceRef.current = attendanceRecords;
  const employeesRef = useRef(employees);
  employeesRef.current = employees;
  const [toasts, setToasts] = useState<LiveToast[]>([]);

  const pushToast = (t: Omit<LiveToast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 7000);
  };

  const live = useLiveEvents('admin', authed && !isLoading && !loadError, async (event, data) => {
    if (event === 'reconnected') {
      // Net toot kar wapas aaya: beech me jo miss hua wo ek baar me le lo
      try {
        const [att, emps] = await Promise.all([getAttendance(), getEmployees()]);
        setAttendanceRecords(att);
        setEmployees(emps);
      } catch {
        // agli baar
      }
      return;
    }
    if (event !== 'attendance' || !data || !data.record) return;

    const rec = data.record as AttendanceRecord;
    const prev = attendanceRef.current.find((r) => r.id === rec.id);
    const emp = employeesRef.current.find((e) => e.id === rec.employeeId);
    const name = emp ? emp.fullName : 'Employee';

    setAttendanceRecords((list) =>
      list.some((r) => r.id === rec.id) ? list.map((r) => (r.id === rec.id ? rec : r)) : [...list, rec]
    );
    if (data.location) {
      const loc = data.location;
      setEmployees((list) =>
        list.map((e) =>
          e.id === loc.employeeId
            ? { ...e, currentLat: loc.latitude, currentLng: loc.longitude, accuracyMeters: loc.accuracy }
            : e
        )
      );
    }

    if (data.reason === 'EXIT_WARNING') {
      pushToast({
        kind: 'absent',
        title: `${name} ${rec.outsideSince ? Math.max(1, Math.round((Date.now() - new Date(rec.outsideSince).getTime()) / 60000)) : ''} min se office radius ke bahar hai`,
        detail: 'Roster me "📞 Call karo" ka button aa gaya hai. Wapas nahi aaye to HALF DAY lagega.',
      });
      try {
        const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext });
        const ctx = new (AC.AudioContext || AC.webkitAudioContext!)();
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.connect(g);
        g.connect(ctx.destination);
        o.frequency.value = 880;
        g.gain.value = 0.15;
        o.start();
        setTimeout(() => { o.stop(); ctx.close(); }, 450);
      } catch { /* sound band ho to chalta hai */ }
    } else if (data.reason === 'SIGNAL_LOST') {
      pushToast({
        kind: 'absent',
        title: `${name} ki location nahi aa rahi`,
        detail: 'App band ya phone ki location off ho sakti hai. Roster me NO SIGNAL dikhega.',
      });
    } else if (data.reason === 'SIGNAL_RESTORED') {
      pushToast({ kind: 'present', title: `${name} ki location wapas aa gayi` });
    } else if (data.reason === 'CLIENT_VISIT') {
      const v = rec.clientVisit;
      pushToast({
        kind: 'present',
        title: `${name} client visit par: ${v ? v.clientName : ''}`,
        detail: v ? `${v.clientLocation} · Field Visits me photos dekho` : undefined,
      });
    } else if (data.reason === 'SHIFT_COMPLETE' && rec.shiftCompleted) {
      const wm = rec.workingMinutes || 0;
      pushToast({
        kind: 'present',
        title: `${name} ki shift poori hui: ghar ja raha hai`,
        detail: `Check-out ${rec.checkOutTime || ''} · Kaam ${Math.floor(wm / 60)}h ${String(wm % 60).padStart(2, '0')}m. Koi action nahi.`,
      });
    } else if (data.reason === 'LATE_MARK') {
      pushToast({ kind: 'late', title: `${name} abhi tak office nahi aaya`, detail: 'Shift time nikal gaya: LATE mark ho gaya' });
    } else if (rec.status === 'PRESENT' && prev?.status !== 'PRESENT') {
      pushToast(
        rec.isLate
          ? { kind: 'late', title: `${name} office me aaya: LATE`, detail: `Check-in ${rec.checkInTime || ''}` }
          : { kind: 'present', title: `${name} office me aaya: PRESENT`, detail: `Check-in ${rec.checkInTime || ''}` }
      );
    } else if (rec.status === 'HALF_DAY' && prev?.status !== 'HALF_DAY') {
      pushToast({ kind: 'late', title: `${name} shift ke beech me office se chala gaya: HALF DAY`, detail: 'Radius ke bahar grace time se zyada raha' });
    } else if (rec.status === 'ABSENT' && data.reason === 'AUTO_ABSENT') {
      pushToast({ kind: 'absent', title: `${name} aaj nahi aaya: ABSENT`, detail: 'Shift khatam: na office aaya, na field work kiya' });
    } else if (rec.status === 'ABSENT' && prev?.status !== 'ABSENT') {
      pushToast({ kind: 'absent', title: `${name} office se bahar gaya: ABSENT`, detail: 'Radius ke bahar grace time se zyada raha' });
    }
  });

  const { name: companyName, logoUrl: companyLogo } = useCompany();
  const [showCompany, setShowCompany] = useState(false);

  // Login nahi hai to sirf login page
  if (!authed) {
    return (
      <>
        <UpdateBanner />
        <AdminLoginGate
          onLoggedIn={() => {
            setIsLoading(true);
            setLoadError(null);
            setAuthed(true);
          }}
        />
      </>
    );
  }

  if (isLoading) {
    return <AdminLoadingScreen progress={loadProgress} ready={loadReady} onFinished={() => setIsLoading(false)} />;
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-2">
          <div className="text-rose-600 font-bold text-sm">Backend se connect nahi ho paaya</div>
          <p className="text-xs text-slate-500">{loadError}</p>
          <p className="text-xs text-slate-500">
            Check karo ki backend server chal raha hai (`npm run dev` in the server folder),
            aur `.env` mein `VITE_API_URL` sahi hai.
          </p>
          <button
            onClick={handleLogout}
            className="mt-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl"
          >
            Logout / dobara login
          </button>
        </div>
      </div>
    );
  }

  if (noAccess) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-3 bg-white border border-slate-200 rounded-2xl p-8 shadow-sm">
          <Lock className="w-10 h-10 mx-auto text-slate-300" />
          <div className="text-sm font-bold text-slate-900">Abhi aapko koi hissa nahi diya gaya</div>
          <p className="text-xs text-slate-500">Admin ne aapke login ko abhi kisi section ka access nahi diya. Admin se "Role & Access" me access dene ko kaho.</p>
          <button onClick={handleLogout} className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-xl">Logout</button>
        </div>
      </div>
    );
  }

  if (!policy || !payrollRun) return null;

  // ---- ADMIN VIEW (default, web) ----
  return (
    <AccessProvider value={access}>
    <div className="min-h-screen bg-gradient-to-b from-blue-50 via-white to-slate-50 text-slate-800 flex flex-col font-sans">
      <UpdateBanner />
      {/* Locked Clean Web Header - No Mode Switchers / No Simulators */}
      <header className="sticky top-0 z-50 bg-white/90 backdrop-blur-md border-b border-slate-200 shadow-sm px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div
          className="flex items-center gap-3 cursor-pointer rounded-xl hover:bg-slate-50 -ml-2 pl-2 pr-3 py-1 transition-colors"
          onClick={() => access.role === 'owner' && setShowCompany(true)}
          title={access.role === 'owner' ? 'Company profile (naam, logo, Company Code)' : companyName}
          role="button"
        >
          {companyLogo ? (
            <img src={companyLogo} alt={companyName} className="h-9 max-w-[120px] object-contain" />
          ) : (
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-cyan-500 flex items-center justify-center font-black text-white text-base shadow-lg shadow-indigo-600/30">
              {(companyName || 'G').charAt(0).toUpperCase()}
            </div>
          )}
          <div>
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-slate-900 text-base tracking-tight">{companyName ? `${companyName} · HRMS Console` : 'GeoAttend HRMS Console'}</span>
              <span className="hidden sm:inline-block text-[10px] font-mono text-cyan-600 bg-cyan-50 border border-cyan-200 px-1.5 py-0.2 rounded font-bold">
                MANAGEMENT
              </span>
            </div>
            <p className="text-[10px] text-slate-500 hidden sm:block">
              Enterprise Control Centre - Live Geofence Radar & Automated Payroll
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`flex items-center gap-1.5 px-2.5 py-2 rounded-xl border text-[11px] font-bold ${
              live ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-slate-50 border-slate-200 text-slate-500'
            }`}
            title={live ? 'Real-time connection chalu hai' : 'Live connection nahi hai, har 30 sec me refresh hota rahega'}
          >
            <Radio className={`w-3.5 h-3.5 ${live ? 'animate-pulse' : ''}`} />
            <span>{live ? 'LIVE' : 'Offline'}</span>
          </div>
          <div className="hidden sm:flex items-center bg-slate-50 p-2 rounded-xl border border-slate-200 text-xs text-indigo-700 font-semibold gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>{access.role === 'owner' ? 'Super Admin Access Active' : `${access.position} Access`}</span>
          </div>
        </div>
      </header>

      {/* Direct Original Admin Portal Area */}
      <main className="flex-1">
        <AdminDashboard
          offices={offices}
          employees={employees}
          attendanceRecords={attendanceRecords}
          shifts={shifts}
          leaves={leaves}
          regularizations={regularizations}
          expenses={expenses}
          payrollRun={payrollRun}
          policy={policy}
          auditLogs={auditLogs}
          onUpdateOfficeRadius={handleUpdateOfficeRadius}
          onAddOffice={handleAddOffice}
          onUpdateOffice={handleUpdateOffice}
          onDeleteOffice={handleDeleteOffice}
          onActionLeave={handleActionLeave}
          onActionRegularization={handleActionRegularization}
          onActionExpense={handleActionExpense}
          pendingRecoveryCount={pendingRecoveries}
          onRecoveryReviewed={refreshPendingRecoveries}
          onLockPayroll={handleLockPayroll}
          onSavePolicy={handleSavePolicy}
          onAddEmployee={handleAddEmployee}
          onTransferEmployee={handleTransferEmployee}
          onEmployeeUpdated={handleEmployeeUpdated}
          onToggleEmployeeStatus={handleToggleEmployeeStatus}
          onDeleteEmployee={handleDeleteEmployee}
          onLogout={handleLogout}
        />
      </main>
      {showCompany && <CompanyProfileModal onClose={() => setShowCompany(false)} onEmployeesChanged={() => getEmployees().then(setEmployees).catch(() => {})} />}
      <LiveToasts toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))} />
    </div>
    </AccessProvider>
  );
}