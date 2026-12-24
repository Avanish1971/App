import { useState, useEffect, useRef } from 'react';
import { Avatar } from '../admin/Avatar';
import {
  Employee,
  Office,
  AttendanceRecord,
  AttendanceEvent,
  LeaveRequest,
  RegularizationRequest,
  IndianPayrollItem,
  LeaveBalance,
} from '../../types';
import { validateGeofence, formatDistance } from '../../utils/geo';
import { ProfileModule } from './ProfileModule';
import { useCompany } from '../../lib/useCompany';
import { openLocationSettings } from './useGeofenceTracking';
import { LeaveModule } from './LeaveModule';
import { RegularizationModal } from './RegularizationModal';
import { OfflineQueueModal } from './OfflineQueueModal';
import { ClientCheckInModal } from './ClientCheckInModal';
import { ExpenseModule } from './ExpenseModule';
import { greetingFor } from '../../utils/greeting';
import { RecoveryModule } from './RecoveryModule';
import {
  ShieldCheck,
  MapPin,
  Clock,
  Coffee,
  Calendar,
  FileText,
  Wifi,
  WifiOff,
  AlertTriangle,
  ChevronRight,
  Building,
  Briefcase,
  User as UserIcon,
  Lock,
  Wallet,
  HandCoins,
} from 'lucide-react';

interface MobileAppSimulatorProps {
  employee: Employee;
  office: Office;
  attendance: AttendanceRecord;
  payrollItem: IndianPayrollItem;
  leaves: LeaveRequest[];
  onUpdateAttendance: (newRecord: AttendanceRecord) => void;
  leaveBalance?: LeaveBalance | null;
  onApplyLeave: (leave: Omit<LeaveRequest, 'id' | 'appliedAt' | 'status'>) => Promise<void>;
  onApplyRegularization: (reg: Omit<RegularizationRequest, 'id' | 'appliedAt' | 'status'>) => void;
  onClientVisitSaved: (record: AttendanceRecord) => void;
  onLogout: () => void;
  // Phone ki live GPS location (None ho to abhi location nahi mili)
  livePosition?: { latitude: number; longitude: number; accuracy: number } | null;
  locationStatus?: 'idle' | 'requesting' | 'granted' | 'denied' | 'gpsoff' | 'unavailable';
  // Aaj holiday / weekly off hai? (holiday par na present lagta hai na absent)
  holiday?: { isHoliday: boolean; type?: 'HOLIDAY' | 'WEEKLY_OFF'; name?: string; date?: string } | null;
  upcomingHolidays?: { id: string; date: string; name: string }[];
  // Employee ki apni shift (admin ne Add Employee me jo chuni)
  shift?: { name: string; startTime: string; endTime: string; isOvernight?: boolean } | null;
  // Office radius se bahar rehne par chetavani / half day kitne min baad
  exitPolicy?: { warnMinutes: number; halfDayMinutes: number } | null;
}

export function MobileAppSimulator({
  employee,
  office,
  attendance,
  payrollItem,
  leaves,
  leaveBalance,
  onUpdateAttendance,
  onApplyLeave,
  onApplyRegularization,
  onClientVisitSaved,
  livePosition,
  locationStatus,
  holiday,
  upcomingHolidays = [],
  shift,
  exitPolicy,
  onLogout,
}: MobileAppSimulatorProps) {
  // Ab location asli GPS se aati hai. GPS nahi mila to hasFix = false.
  const hasFix = !!livePosition;
  const userLat = livePosition ? livePosition.latitude : office.latitude;
  const userLng = livePosition ? livePosition.longitude : office.longitude;
  const accuracy = livePosition ? livePosition.accuracy : 0;
  const isMock = false;

  // Modals
  const [showProfile, setShowProfile] = useState(false);
  const { name: companyName, logoUrl } = useCompany();

  // Kaam ka asli time (check-in se ab tak, break hata kar). Har 30 sec me naya.
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 3000);
    return () => clearInterval(t);
  }, []);
  const fmtMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}h ${String(m % 60).padStart(2, '0')}m`;
  const workedLabel = () => {
    if ((attendance.status === 'HALF_DAY' || attendance.status === 'CHECKED_OUT') && attendance.workingMinutes) {
      return fmtMinutes(attendance.workingMinutes);
    }
    const m = String(attendance.checkInTime || '').match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return '--';
    const inMin = (Number(m[1]) % 12 + (m[3].toUpperCase() === 'PM' ? 12 : 0)) * 60 + Number(m[2]);
    const [hh, mm] = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).split(':').map(Number);
    return fmtMinutes(Math.max(0, hh * 60 + mm - inMin - (attendance.breakMinutes || 0)));
  };
  const [showLeave, setShowLeave] = useState(false);
  const [showRegularization, setShowRegularization] = useState(false);
  const [showOfflineModal, setShowOfflineModal] = useState(false);
  const [showClientCheckIn, setShowClientCheckIn] = useState(false);
  const [showExpense, setShowExpense] = useState(false);
  // Greeting time ke hisaab se badalta hai (app khuli rahe tab bhi har minute check)
  const [greeting, setGreeting] = useState(() => greetingFor());
  useEffect(() => {
    const t = setInterval(() => setGreeting(greetingFor()), 60000);
    return () => clearInterval(t);
  }, []);
  const [showRecovery, setShowRecovery] = useState(false);
  const isFieldWork = employee.workType === 'FIELD_WORK'; // Expense aur Recovery sirf field work wale ko

  // Offline queue simulation
  const [isOffline, setIsOffline] = useState(false);
  const [offlineEvents, setOfflineEvents] = useState<AttendanceEvent[]>([]);

  // Break timer state
  const [breakTimerSeconds, setBreakTimerSeconds] = useState(0);

  const locationMessage =
    locationStatus === 'denied'
      ? 'Location permission band hai. Phone Settings me is app ko Location allow karo.'
      : locationStatus === 'gpsoff'
        ? 'Phone ki Location (GPS) band hai. Upar se screen neeche kheench kar Location ON karo.'
      : locationStatus === 'unavailable'
        ? 'GPS available nahi hai. Location (GPS) ON karo.'
        : 'Thodi der ruko, aapki location dhoondh rahe hain…';

  // Geofence check
  const geoResult = validateGeofence(userLat, userLng, accuracy, office.latitude, office.longitude, office.radiusMeters, 50, isMock);

  // Live timer for break
  useEffect(() => {
    let interval: any = null;
    if (attendance.status === 'ON_BREAK') {
      interval = setInterval(() => {
        setBreakTimerSeconds((prev) => prev + 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [attendance.status]);

  // Check-In Action: sirf office ke radius ke andar. Bahar se check-in nahi hota (koi WFH nahi).
  const [checkInMsg, setCheckInMsg] = useState<string | null>(null);
  const handleCheckIn = () => {
    if (beforeShift && shift) {
      setCheckInMsg(`Aapki shift ${shift.startTime} se shuru hoti hai. Shift shuru hone se thoda pehle check-in hoga.`);
      return;
    }
    if (!(hasFix && geoResult.isInside)) {
      setCheckInMsg(
        hasFix
          ? 'Aap office ke radius ke bahar ho. Office me aate hi attendance apne aap lag jayegi.'
          : 'Abhi aapki location nahi mil rahi. Phone ki Location (GPS) ON karo.'
      );
      return;
    }
    setCheckInMsg(null);
    const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const newRecord: AttendanceRecord = {
      ...attendance,
      status: 'PRESENT',
      checkInTime: nowTime,
      checkInLat: userLat,
      checkInLng: userLng,
      checkInAccuracy: accuracy,
      source: 'AUTO_GEOFENCE',
      verificationStatus: 'VERIFIED',
      events: [
        ...attendance.events,
        {
          id: `ev_${Date.now()}`,
          timestamp: nowTime,
          eventType: 'CHECK_IN',
          latitude: userLat,
          longitude: userLng,
          accuracy,
          note: `Geo-verified check-in at ${office.name}`,
        },
      ],
    };
    onUpdateAttendance(newRecord);
  };

  // Toggle Break Action
  const handleToggleBreak = () => {
    const nowTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    if (attendance.status === 'ON_BREAK') {
      const updated: AttendanceRecord = {
        ...attendance,
        status: 'PRESENT',
        events: [
          ...attendance.events,
          {
            id: `ev_${Date.now()}`,
            timestamp: nowTime,
            eventType: 'BREAK_END',
            latitude: userLat,
            longitude: userLng,
            accuracy,
            note: 'Break ended.',
          },
        ],
      };
      setBreakTimerSeconds(0);
      onUpdateAttendance(updated);
    } else {
      const updated: AttendanceRecord = {
        ...attendance,
        status: 'ON_BREAK',
        events: [
          ...attendance.events,
          {
            id: `ev_${Date.now()}`,
            timestamp: nowTime,
            eventType: 'BREAK_START',
            latitude: userLat,
            longitude: userLng,
            accuracy,
            note: 'Break initiated',
          },
        ],
      };
      onUpdateAttendance(updated);
    }
  };

  const handleSyncOfflineEvents = () => {
    if (offlineEvents.length === 0) return;
    const newEvents = [...attendance.events, ...offlineEvents];
    setOfflineEvents([]);
    setIsOffline(false);
    onUpdateAttendance({ ...attendance, events: newEvents });
  };

  // Keyboard khulte hi (kuch type karte time) bottom bar chhupa do, taaki popup chhota na ho
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const isTextField = (el: EventTarget | null) => {
      const t = el as HTMLInputElement | null;
      if (!t || !t.tagName) return false;
      if (t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') return true;
      return t.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(t.type);
    };
    let focused = false;
    let vvSmall = false;
    const apply = () => {
      const v = focused || vvSmall;
      setTyping(v);
      document.documentElement.dataset.typing = v ? '1' : '0';
    };
    const onIn = (e: FocusEvent) => {
      if (isTextField(e.target)) {
        focused = true;
        apply();
      }
    };
    const onOut = () => {
      setTimeout(() => {
        focused = isTextField(document.activeElement);
        apply();
      }, 120);
    };
    const vv = window.visualViewport;
    const onVv = () => {
      if (!vv) return;
      vvSmall = vv.height < window.innerHeight * 0.75;
      apply();
    };
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    vv?.addEventListener('resize', onVv);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
      vv?.removeEventListener('resize', onVv);
      document.documentElement.dataset.typing = '0';
    };
  }, []);

  // ===== Chetavani: office radius se bahar / net-location band =====
  // (Ye tab chalta hai jab app khula ho. Phone lock ho tab awaaz ke liye naya APK chahiye.)
  const [alertNow, setAlertNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setAlertNow(Date.now()), 10000);
    return () => clearInterval(t);
  }, []);
  const speakAlert = (text: string) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'hi-IN';
      u.rate = 0.95;
      u.volume = 1;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch { /* awaaz na chale to bhi banner dikhta hai */ }
    try {
      navigator.vibrate?.([600, 200, 600, 200, 600]);
    } catch { /* vibrate nahi */ }
  };
  const outsideMin =
    attendance.outsideSince && !attendance.checkOutTime && attendance.status === 'PRESENT' && employee.workType !== 'FIELD_WORK'
      ? Math.max(0, Math.floor((alertNow - new Date(attendance.outsideSince).getTime()) / 60000))
      : null;
  const warnMin = exitPolicy?.warnMinutes ?? 15;
  const halfDayMin = exitPolicy?.halfDayMinutes ?? 25;
  const exitWarned = outsideMin !== null && (Boolean(attendance.exitWarnedAt) || outsideMin >= warnMin);
  const outsideMinRef = useRef<number | null>(null);
  outsideMinRef.current = outsideMin;
  useEffect(() => {
    if (!exitWarned) return;
    const say = () =>
      speakAlert(`Aap ${outsideMinRef.current ?? ''} minute se office radius ke bahar hain. Kripya turant office me aayein, varna half day lag jayega.`);
    say();
    const t = setInterval(say, 60000);
    return () => clearInterval(t);
  }, [exitWarned]);
  // Net ya location band (shift ke beech): 2 min baad awaaz, phir har 3 min
  const trackingBad = locationStatus === 'gpsoff' || locationStatus === 'denied' || locationStatus === 'unavailable';
  const offSinceRef = useRef<number | null>(null);
  const lastSpokeRef = useRef(0);
  useEffect(() => {
    const onShift = attendance.checkInTime && !attendance.checkOutTime && ['PRESENT', 'ON_DUTY', 'ON_BREAK'].includes(attendance.status);
    const bad = Boolean(onShift) && (trackingBad || !navigator.onLine);
    if (!bad) {
      offSinceRef.current = null;
      return;
    }
    if (offSinceRef.current === null) offSinceRef.current = alertNow;
    const downFor = alertNow - offSinceRef.current;
    if (downFor >= 120000 && alertNow - lastSpokeRef.current >= 180000) {
      lastSpokeRef.current = alertNow;
      speakAlert(!navigator.onLine ? 'Aapka internet band hai. Kripya internet chalu karein.' : 'Aapki location band hai. Kripya location chalu karein.');
    }
  }, [alertNow, trackingBad, attendance.status, attendance.checkInTime, attendance.checkOutTime]);

  const navTabs = ([
    { id: 'attendance', label: 'Attendance', Icon: Clock, idle: 'text-slate-500', show: true },
    { id: 'expense', label: 'Expense', Icon: Wallet, idle: 'text-emerald-600', show: isFieldWork },
    { id: 'recovery', label: 'Recovery', Icon: HandCoins, idle: 'text-orange-500', show: isFieldWork },
    { id: 'leaves', label: 'Leaves', Icon: Calendar, idle: 'text-sky-500', show: true },
    { id: 'profile', label: 'Profile', Icon: UserIcon, idle: 'text-violet-500', show: true },
  ] as const).filter((t) => t.show);

  // Bottom tab: jo screen khuli hai wahi tab blue dikhta hai. Tab badalne par pichhli screen band ho jati hai.
  const activeTab = showProfile ? 'profile' : showLeave ? 'leaves' : showExpense ? 'expense' : showRecovery ? 'recovery' : 'attendance';
  const goTab = (t: 'attendance' | 'expense' | 'recovery' | 'leaves' | 'profile') => {
    setShowProfile(t === 'profile');
    setShowLeave(t === 'leaves');
    setShowExpense(t === 'expense');
    setShowRecovery(t === 'recovery');
  };
  // Holiday: jab tak admin ne manually present na lagayi ho, poori screen par Holiday dikhta hai
  const isHoliday = Boolean(holiday?.isHoliday) && !attendance.checkInTime;
  const fmtHolidayDate = (d: string) =>
    new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', weekday: 'short' });
  // Shift ka time (employee ki apni shift). Shift shuru hone se 60 min pehle se check-in hota hai.
  const EARLY_MIN = 60;
  const clockToMin = (str?: string) => {
    const m = String(str || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
    if (!m) return null;
    let h = Number(m[1]);
    const ap = (m[3] || '').toUpperCase();
    if (ap === 'PM' && h < 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + Number(m[2]);
  };
  const shiftStartMin = shift && !shift.isOvernight ? clockToMin(shift.startTime) : null;
  const nowMinIST = (() => {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date());
    return Number(parts.find((x) => x.type === 'hour')?.value) * 60 + Number(parts.find((x) => x.type === 'minute')?.value);
  })();
  const beforeShift = shiftStartMin !== null && nowMinIST < shiftStartMin - EARLY_MIN && !attendance.checkInTime;
  const workTypeLabel = employee.workType === 'FIELD_WORK' ? 'Field Work' : 'WFO (Office)';
  const geoOk = hasFix && geoResult.verdict === 'VERIFIED';
  const statusPillCls =
    attendance.status === 'PRESENT' || attendance.status === 'ON_DUTY' || attendance.status === 'CHECKED_OUT'
      ? 'from-emerald-500 to-green-500'
      : attendance.status === 'HALF_DAY'
      ? 'from-orange-500 to-amber-500'
      : 'from-amber-500 to-yellow-500';
  const primaryBtnCls = 'bg-gradient-to-r from-blue-600 via-violet-600 to-teal-500';
  const cardCls = 'bg-white/95 border border-white rounded-[26px] shadow-[0_10px_30px_-8px_rgba(79,70,229,0.22)]';

  return (
    <div className="flex-1 min-h-screen flex flex-col relative text-slate-800 font-sans antialiased bg-[#f3f5fb]">
      {/* ===== Top bar: company logo + naam (bell MessageInbox se isi bar par aati hai) ===== */}
      <div
        className="fixed top-0 left-0 right-0 z-40 bg-gradient-to-r from-[#4f63e6] to-[#7a4fe4] border-b border-white/20 shadow-md shadow-indigo-900/10"
        style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}
      >
        <div className="h-14 pl-4 pr-28 flex items-center gap-3">
          {logoUrl ? (
            <img src={logoUrl} alt={companyName} className="w-9 h-9 rounded-xl bg-white object-contain p-1 shadow" />
          ) : (
            <div className="w-9 h-9 rounded-xl bg-white/90 text-indigo-600 font-black flex items-center justify-center shadow">
              {(companyName || 'S').charAt(0).toUpperCase()}
            </div>
          )}
          <span className="text-white font-bold text-[15px] truncate">{companyName || 'Smart Attendance'}</span>
        </div>
        <button
          onClick={onLogout}
          title="Logout"
          className="absolute right-16 w-10 h-10 rounded-full bg-white/15 border border-white/25 backdrop-blur flex items-center justify-center active:scale-95"
          style={{ top: 'calc(env(safe-area-inset-top, 0px) + 8px)' }}
        >
          <Lock className="w-4 h-4 text-white" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto pb-32 text-sm">
        {/* ===== Hero: gradient + profile ===== */}
        <div
          className="relative text-center text-white pb-16 rounded-b-[40px] overflow-hidden"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 56px + 22px)',
            background: 'linear-gradient(165deg, #3f6cf0 0%, #7b3fe4 52%, #19b8a6 115%)',
          }}
        >
          <div className="absolute -top-10 -left-10 w-48 h-48 rounded-full bg-white/10 blur-2xl" />
          <div className="absolute bottom-0 -right-10 w-56 h-56 rounded-full bg-teal-300/20 blur-3xl" />

          <div className="relative flex flex-col items-center">
            <div
              className="p-[5px] rounded-full shadow-2xl shadow-indigo-900/40"
              style={{ background: 'conic-gradient(from 200deg, #34d399, #38bdf8, #a78bfa, #fb923c, #34d399)' }}
            >
              <div className="p-1 rounded-full bg-white">
                <Avatar src={employee.avatar} name={employee.fullName} className="w-28 h-28 rounded-full object-cover" />
              </div>
            </div>

            <div className="mt-4 text-[26px] leading-tight font-extrabold tracking-tight px-6">
              <div>{greeting} 👋</div>
              <div className="break-words">{employee.fullName}</div>
            </div>
            <div className="mt-1.5 text-xs text-white/70 font-mono tracking-wide">ID: {employee.loginId}</div>
            <span
              className={`mt-2.5 px-4 py-1 rounded-full text-[11px] font-mono font-bold text-white shadow-lg ${
                employee.workType === 'FIELD_WORK'
                  ? 'bg-gradient-to-r from-rose-400 to-orange-400 shadow-orange-900/30'
                  : 'bg-gradient-to-r from-sky-400 to-indigo-400 shadow-indigo-900/30'
              }`}
            >
              {workTypeLabel}
            </span>
            {isHoliday && (
              <span className="mt-2 px-4 py-1 rounded-full text-[11px] font-extrabold text-white bg-gradient-to-r from-pink-500 to-amber-400 shadow-lg shadow-pink-900/30">
                🎉 HOLIDAY
              </span>
            )}
          </div>
        </div>

        <div className="px-4 -mt-9 space-y-4 relative">
          {outsideMin !== null && (
            <div
              className={`rounded-[22px] border p-4 text-center shadow-lg ${
                exitWarned ? 'bg-gradient-to-br from-rose-500 to-red-600 border-rose-300 text-white animate-pulse' : 'bg-amber-50 border-amber-300 text-amber-900'
              }`}
            >
              <div className="text-2xl">{exitWarned ? '📞' : '⚠️'}</div>
              <div className="font-extrabold text-[15px] mt-1">
                {exitWarned ? 'Turant office aao!' : 'Aap office radius se bahar ho'}
              </div>
              <div className={`text-sm mt-1 ${exitWarned ? 'text-rose-50' : 'text-amber-800'}`}>
                <strong>{outsideMin} min</strong> se bahar.{' '}
                {exitWarned
                  ? `${Math.max(1, halfDayMin - outsideMin)} min me office me nahi aaye to HALF DAY lagega.`
                  : `${Math.max(1, warnMin - outsideMin)} min me wapas nahi aaye to chetavani jayegi.`}
              </div>
            </div>
          )}

          {isHoliday ? (
            <div className={`${cardCls} overflow-hidden`}>
              <div className="relative text-center text-white px-5 py-6 bg-gradient-to-br from-pink-500 via-rose-500 to-amber-400">
                <div className="absolute -top-6 -right-6 w-28 h-28 rounded-full bg-white/20 blur-2xl" />
                <div className="absolute -bottom-8 -left-6 w-28 h-28 rounded-full bg-yellow-200/30 blur-2xl" />
                <div className="relative">
                  <div className="text-4xl drop-shadow">🎉</div>
                  <div className="mt-1 text-xl font-extrabold tracking-tight">Aaj Holiday hai</div>
                  <div className="mt-2 inline-block px-3.5 py-1 rounded-full bg-white/25 border border-white/40 text-[13px] font-bold backdrop-blur">
                    {holiday?.name || 'Holiday'}
                  </div>
                </div>
              </div>
              <div className="px-4 py-3.5 text-[13px] text-slate-600 leading-relaxed text-center">
                Aaj attendance nahi lagegi: na <strong className="text-emerald-600">Present</strong>, na <strong className="text-rose-600">Absent</strong>. Aaram karo!
              </div>
              {upcomingHolidays.length > 0 && (
                <div className="px-4 pb-4 pt-1 border-t border-slate-100">
                  <div className="text-[11px] font-bold uppercase tracking-wide text-slate-400 mt-3 mb-2">Aane wali holidays</div>
                  <div className="space-y-1.5">
                    {upcomingHolidays.slice(0, 3).map((h) => (
                      <div key={h.id} className="flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 text-[13px]">
                        <span className="font-semibold text-slate-800 truncate">{h.name}</span>
                        <span className="font-mono text-xs text-amber-700 shrink-0">{fmtHolidayDate(h.date)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
          <>
          {/* ===== Office + Geofence ===== */}
          <div className={`${cardCls} p-4 space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-indigo-800 font-bold text-[15px] min-w-0">
                <Building className="w-4 h-4 text-indigo-500 shrink-0" />
                <span className="truncate">{office.name}</span>
              </div>
              {(shift || office.workingHours) && (
                <span className="shrink-0 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-[11px] text-slate-600 font-mono">
                  {shift ? `${shift.startTime} – ${shift.endTime}` : office.workingHours}
                </span>
              )}
            </div>
            {shift && (
              <div className="-mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                <Clock className="w-3.5 h-3.5 text-indigo-400" />
                Aapki shift: <strong className="text-slate-700">{shift.name}</strong>
              </div>
            )}
            <div
              className={`p-3.5 rounded-2xl border flex items-start gap-3 ${
                geoOk ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-orange-50 border-orange-200 text-orange-700'
              }`}
            >
              <ShieldCheck className={`w-5 h-5 shrink-0 mt-0.5 ${geoOk ? 'text-emerald-500' : 'text-orange-500'}`} />
              <div className="min-w-0">
                <div className="font-bold text-[15px]">
                  {!hasFix ? 'Location detect ho rahi hai…' : geoResult.isInside ? 'Location Verified Inside Geofence' : 'Office geofence ke bahar'}
                </div>
                <div className="text-xs text-slate-600 mt-0.5 leading-relaxed">{hasFix ? geoResult.message : locationMessage}</div>
                {!hasFix && (locationStatus === 'denied' || locationStatus === 'gpsoff' || locationStatus === 'unavailable') && (
                  <button onClick={() => openLocationSettings()} className="mt-2 text-xs font-bold text-indigo-700 underline">
                    Settings kholo
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* ===== Today's Status ===== */}
          <div className={`${cardCls} p-4 space-y-3.5`}>
            <div className="flex items-center justify-between">
              <span className="text-[15px] font-bold text-slate-800">Today's Status</span>
              <span className={`px-3.5 py-1 rounded-full font-bold text-[11px] tracking-wide text-white shadow bg-gradient-to-r ${statusPillCls}`}>
                {attendance.status === 'ON_DUTY'
                  ? 'PRESENT (On-Duty)'
                  : attendance.status === 'HALF_DAY'
                  ? 'HALF DAY'
                  : attendance.status === 'CHECKED_OUT'
                  ? 'CHECKED OUT'
                  : attendance.status}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 flex items-center gap-2.5">
                <Clock className="w-5 h-5 text-blue-500 shrink-0" />
                <div>
                  <div className="text-[11px] text-slate-500">Check-In Time</div>
                  <div className="text-[15px] font-extrabold text-slate-900">{attendance.checkInTime || '--:--'}</div>
                </div>
              </div>
              <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 flex items-center gap-2.5">
                <Coffee className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <div className="text-[11px] text-slate-500">
                    {attendance.status === 'ON_BREAK' ? 'Break Elapsed' : 'Working Time'}
                  </div>
                  <div className="text-[15px] font-extrabold text-slate-900">
                    {attendance.status === 'ON_BREAK'
                      ? `${Math.floor(breakTimerSeconds / 60)}m ${breakTimerSeconds % 60}s`
                      : workedLabel()}
                  </div>
                </div>
              </div>
            </div>

            {beforeShift && shift && (
              <div className="w-full py-2.5 px-3 rounded-2xl text-xs font-medium text-center bg-indigo-50 border border-indigo-200 text-indigo-800 leading-relaxed">
                Aapki shift <strong>{shift.startTime}</strong> se shuru hogi. Attendance shift se thoda pehle se lagna shuru hogi.
              </div>
            )}

            {(attendance.totalOutMinutes || 0) > 0 && (
              <div className="w-full py-2.5 px-3 rounded-2xl text-xs font-medium text-center bg-amber-50 border border-amber-200 text-amber-800">
                Aaj office se bahar: {attendance.totalOutMinutes} min ({(attendance.outings || []).length} baar)
              </div>
            )}

            {employee.workType === 'FIELD_WORK' && attendance.locationType && attendance.status !== 'SCHEDULED' && (
              <div
                className={`w-full py-3 px-3 rounded-2xl text-[13px] font-semibold text-center border ${
                  attendance.locationType === 'OFFICE' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-cyan-50 border-cyan-200 text-cyan-700'
                }`}
              >
                {attendance.locationType === 'OFFICE' ? '✓ Abhi aap office me kaam kar rahe ho (PRESENT)' : 'Abhi aap field par ho (ON-DUTY)'}
              </div>
            )}

            {attendance.status === 'ABSENT' && (
              <div className="w-full py-3 px-3.5 border text-xs font-medium rounded-2xl text-center bg-rose-50 border-rose-200 text-rose-700 leading-relaxed">
                Aaj working hours me aap na office aaye, na field work kiya, isliye attendance ABSENT hai. Working hours ke baad aane par attendance nahi lagti. Galti ho to Regularize karo.
              </div>
            )}

            {attendance.status === 'HALF_DAY' || attendance.status === 'CHECKED_OUT' ? (
              <div
                className={`w-full py-3 px-3.5 border text-xs font-medium rounded-2xl text-center leading-relaxed ${
                  attendance.status === 'HALF_DAY' ? 'bg-orange-50 border-orange-200 text-orange-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
              >
                {attendance.status === 'HALF_DAY'
                  ? 'Aap shift ke beech me office se bahar chale gaye, isliye aaj ka attendance HALF DAY hai. Galti ho to Regularize karo.'
                  : attendance.shiftCompleted
                  ? `✅ Aapki shift poori hui${shift ? ` (${shift.startTime} – ${shift.endTime})` : ''}. Check-out: ${attendance.checkOutTime || '--'} · Kaam ${Math.floor((attendance.workingMinutes || 0) / 60)}h ${String((attendance.workingMinutes || 0) % 60).padStart(2, '0')}m`
                  : `Aaj ka kaam poora. Check-out: ${attendance.checkOutTime || '--'}`}
              </div>
            ) : employee.workType === 'FIELD_WORK' ? (
              attendance.status === 'SCHEDULED' || attendance.status === 'OUTSIDE_GEOFENCE' ? (
                <div className="w-full py-3 px-3.5 bg-blue-50 border border-blue-200 text-blue-700 text-xs font-medium rounded-2xl text-center leading-relaxed">
                  Office me aate hi hazri <strong>apne aap</strong> lagegi. Client ke paas ho to neeche <strong>Client Site Check-In</strong> karo
                </div>
              ) : (
                <button
                  onClick={handleToggleBreak}
                  className={`w-full py-3.5 rounded-2xl font-bold text-[15px] text-white shadow-lg active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5 ${
                    attendance.status === 'ON_BREAK' ? 'bg-emerald-500 shadow-emerald-500/30' : `${primaryBtnCls} shadow-indigo-500/30`
                  }`}
                >
                  {attendance.status === 'ON_BREAK' ? 'Resume Work' : 'Take Break'}
                </button>
              )
            ) : attendance.status === 'SCHEDULED' || attendance.status === 'OUTSIDE_GEOFENCE' ? (
              <>
                <button
                  onClick={handleCheckIn}
                  className={`w-full py-3.5 ${primaryBtnCls} text-white font-bold text-[15px] rounded-2xl flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/30 active:scale-[0.98] transition-transform`}
                >
                  <MapPin className="w-4 h-4" />
                  Check-In (Office Geofence)
                </button>
                {checkInMsg && (
                  <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-2xl p-3 text-center leading-relaxed">{checkInMsg}</div>
                )}
              </>
            ) : (
              <button
                onClick={handleToggleBreak}
                className={`w-full py-3.5 rounded-2xl font-bold text-[15px] text-white shadow-lg active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5 ${
                  attendance.status === 'ON_BREAK' ? 'bg-emerald-500 shadow-emerald-500/30' : `${primaryBtnCls} shadow-indigo-500/30`
                }`}
              >
                {attendance.status === 'ON_BREAK' ? 'Resume Work' : 'Take Break'}
              </button>
            )}
          </div>

          </>
          )}

          {/* ===== Quick Actions (side me scroll hota hai) ===== */}
          <div className="space-y-2.5">
            <span className="text-[15px] font-bold text-slate-800 px-1 block">Quick Actions</span>
            <div className="flex gap-3 overflow-x-auto snap-x -mx-4 px-4 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <button
                onClick={() => setShowLeave(true)}
                className="snap-start shrink-0 w-[165px] bg-emerald-50 border border-emerald-200 rounded-3xl p-3.5 text-left shadow-md shadow-emerald-500/10 active:scale-95 transition-transform"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center shadow">
                    <Calendar className="w-5 h-5 text-white" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
                <div className="font-bold text-sm text-slate-900">Apply Leave</div>
                <div className="text-[11px] text-slate-500">Request Time Off</div>
              </button>

              <button
                onClick={() => setShowRegularization(true)}
                className="snap-start shrink-0 w-[165px] bg-violet-50 border border-violet-200 rounded-3xl p-3.5 text-left shadow-md shadow-violet-500/10 active:scale-95 transition-transform"
              >
                <div className="flex items-center justify-between mb-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-violet-400 to-violet-600 flex items-center justify-center shadow">
                    <AlertTriangle className="w-5 h-5 text-white" />
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </div>
                <div className="font-bold text-sm text-slate-900">Regularize</div>
                <div className="text-[11px] text-slate-500">Fix Missed Punch</div>
              </button>

              {employee.workType === 'FIELD_WORK' && !isHoliday && (
                <button
                  onClick={() => setShowClientCheckIn(true)}
                  className="snap-start shrink-0 w-[200px] bg-sky-50 border border-sky-200 rounded-3xl p-3.5 text-left shadow-md shadow-sky-500/10 active:scale-95 transition-transform"
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow">
                      <Briefcase className="w-5 h-5 text-white" />
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                  <div className="font-bold text-sm text-slate-900">Client Site Check-In</div>
                  <div className="text-[11px] text-slate-500">Location, selfie & visit details</div>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ===== Floating Bottom Bar (modals ke upar bhi saaf; keyboard khulte hi chhup jata hai) ===== */}
      {!showRegularization && !showClientCheckIn && !typing && (
        <div
          className="fixed left-2.5 right-2.5 z-[65] bg-white border border-white rounded-[26px] shadow-[0_12px_40px_-8px_rgba(79,70,229,0.4)] grid gap-1 p-1.5"
          style={{
            bottom: 'calc(env(safe-area-inset-bottom, 0px) + 10px)',
            gridTemplateColumns: `repeat(${navTabs.length}, minmax(0, 1fr))`,
          }}
        >
          {navTabs.map((t) => (
            <button
              key={t.id}
              onClick={() => goTab(t.id)}
              className={`min-w-0 flex flex-col items-center justify-center gap-0.5 px-0.5 py-2 rounded-2xl transition-all text-[10px] min-[380px]:text-[11px] leading-tight ${
                activeTab === t.id
                  ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white font-semibold shadow-lg shadow-indigo-500/40'
                  : `${t.idle} font-medium`
              }`}
            >
              <t.Icon className="w-5 h-5 shrink-0" />
              <span className="w-full text-center truncate">{t.label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Modals Containers */}
      {showProfile && <ProfileModule employee={employee} office={office} onClose={() => setShowProfile(false)} />}
      {showLeave && <LeaveModule
          leaves={leaves}
          leaveBalance={leaveBalance || null}
          employeeId={employee.id}
          employeeName={employee.fullName}
          onApplyLeave={onApplyLeave}
          onClose={() => setShowLeave(false)}
        />}
      {showRegularization && (
        <RegularizationModal onApplyRegularization={onApplyRegularization} onClose={() => setShowRegularization(false)} />
      )}
      {showOfflineModal && (
        <OfflineQueueModal
          isOffline={isOffline}
          onToggleOffline={() => setIsOffline(!isOffline)}
          queuedEvents={offlineEvents}
          onSyncEvents={handleSyncOfflineEvents}
          onClose={() => setShowOfflineModal(false)}
        />
      )}
      {isFieldWork && showExpense && <ExpenseModule onClose={() => setShowExpense(false)} />}
      {isFieldWork && showRecovery && <RecoveryModule onClose={() => setShowRecovery(false)} employeeName={employee.fullName} employeeCode={employee.loginId} />}
      {showClientCheckIn && (
        <ClientCheckInModal onSaved={onClientVisitSaved} onClose={() => setShowClientCheckIn(false)} employeeName={employee.fullName} employeeCode={employee.loginId} />
      )}
    </div>
  );
}