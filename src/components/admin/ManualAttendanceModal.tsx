import { useState } from 'react';
import { useBackClose } from '../../lib/backStack';
import { Avatar } from './Avatar';
import { Employee } from '../../types';
import { markManualAttendanceApi } from '../../lib/api';
import { X, UserCheck, Loader2, AlertTriangle } from 'lucide-react';

interface ManualAttendanceModalProps {
  employee: Employee;
  onClose: () => void;
  onSaved?: () => void;
}

const REASONS = ['Mobile kharab hai', 'Mobile kho gaya / chori', 'Mobile band / battery khatam', 'App / internet chal nahi raha'];

const todayIST = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Kolkata' });
const nowHHMM = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });

// "14:05" -> "02:05 PM" (server isi format me time rakhta hai)
function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${ap}`;
}

// Admin: kisi ka mobile kharab ho to manual PRESENT lagao (karan likhna zaroori)
export function ManualAttendanceModal({ employee, onClose, onSaved }: ManualAttendanceModalProps) {
  useBackClose(onClose);
  const [date, setDate] = useState(todayIST());
  const [checkIn, setCheckIn] = useState(nowHHMM());
  const [checkOut, setCheckOut] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const why = reason.trim();
    if (why.length < 3) {
      setError('Manual present ka karan (reason) likhna zaroori hai');
      return;
    }
    if (!checkIn) {
      setError('Check-in time chuno');
      return;
    }
    if (checkOut && checkOut <= checkIn) {
      setError('Check-out time, check-in time ke baad ka hona chahiye');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await markManualAttendanceApi(employee.id, {
        reason: why,
        date,
        checkInTime: to12h(checkIn),
        ...(checkOut ? { checkOutTime: to12h(checkOut) } : {}),
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Attendance save nahi ho paayi');
      setSaving(false);
    }
  };

  const inputCls =
    'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b bg-indigo-50 border-indigo-200">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white bg-indigo-600">
              <UserCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Manual Present (Admin)</h3>
              <p className="text-[11px] text-slate-500">Mobile kharab ho to admin attendance laga sakta hai</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex items-center gap-3">
            <Avatar src={employee.avatar} name={employee.fullName} className="w-10 h-10 rounded-full border border-slate-300 object-cover" />
            <div className="flex-1 min-w-0">
              <div className="font-bold text-slate-900 text-sm truncate">{employee.fullName}</div>
              <div className="text-[11px] text-slate-500">
                {employee.designation} • <span className="font-mono text-cyan-600">{employee.empId}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="col-span-3 sm:col-span-1 text-[10px] font-semibold text-slate-500">
              Date
              <input type="date" value={date} max={todayIST()} onChange={(e) => setDate(e.target.value)} className={`${inputCls} mt-0.5`} />
            </label>
            <label className="col-span-3 sm:col-span-1 text-[10px] font-semibold text-slate-500">
              Check-in time
              <input type="time" value={checkIn} onChange={(e) => setCheckIn(e.target.value)} className={`${inputCls} mt-0.5`} />
            </label>
            <label className="col-span-3 sm:col-span-1 text-[10px] font-semibold text-slate-500">
              Check-out (optional)
              <input type="time" value={checkOut} onChange={(e) => setCheckOut(e.target.value)} className={`${inputCls} mt-0.5`} />
            </label>
          </div>

          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-1">
              Manual present kyun laga rahe ho? (Karan / Reason) <span className="text-rose-600">*</span>
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setReason(r)}
                  className={`px-2 py-1 rounded-lg border text-[10px] font-semibold transition-colors ${
                    reason === r ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={3}
              placeholder="Jaise: Mobile kharab ho gaya, employee office me tha"
              className={inputCls}
            />
          </div>

          <div className="text-[10px] text-slate-500 bg-amber-50 border border-amber-200 rounded-xl p-2.5">
            Ye attendance roster ke Verification me <b>"Admin ne lagayi"</b> dikhegi, karan ke saath, aur Audit Log me bhi save hogi.
          </div>

          {error && (
            <div className="flex items-start gap-1.5 text-rose-600 bg-rose-50 border border-rose-200 rounded-xl p-2.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-slate-200 bg-slate-50">
          <button onClick={onClose} disabled={saving} className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl">
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={saving}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UserCheck className="w-3.5 h-3.5" />}
            <span>{saving ? 'Saving…' : 'Present Lagao'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
