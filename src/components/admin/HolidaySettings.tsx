import { useEffect, useState } from 'react';
import { CalendarDays, Plus, Trash2, Loader2, ChevronLeft, ChevronRight } from 'lucide-react';
import { useAccess } from '../../lib/access';
import { HolidayItem, getHolidaysApi, addHolidayApi, deleteHolidayApi } from '../../lib/api';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const fmt = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', weekday: 'short' });
const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Holiday ke din kisi ko Present / Absent nahi lagta. Portal aur mobile dono par "Holiday" dikhta hai.
export function HolidaySettings() {
  const canEdit = useAccess().can('policy', 'edit');
  const [year, setYear] = useState(todayStr().slice(0, 4));
  const [list, setList] = useState<HolidayItem[]>([]);
  const [weeklyOff, setWeeklyOff] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [date, setDate] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (y: string) => {
    setLoading(true);
    getHolidaysApi(y)
      .then((d) => {
        setList(d.holidays);
        setWeeklyOff(d.weeklyOff);
        setError(null);
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'Holiday list nahi aayi'))
      .finally(() => setLoading(false));
  };
  useEffect(() => load(year), [year]);

  const add = async () => {
    setError(null);
    if (!date) return setError('Date chuno');
    if (name.trim().length < 2) return setError('Holiday ka naam likho (jaise Diwali)');
    setBusy(true);
    try {
      await addHolidayApi(date, name.trim());
      setDate('');
      setName('');
      load(date.slice(0, 4) === year ? year : date.slice(0, 4));
      if (date.slice(0, 4) !== year) setYear(date.slice(0, 4));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Holiday add nahi hui');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (h: HolidayItem) => {
    if (!window.confirm(`"${h.name}" (${fmt(h.date)}) holiday hata dein?`)) return;
    try {
      await deleteHolidayApi(h.id);
      load(year);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Holiday delete nahi hui');
    }
  };

  const today = todayStr();

  return (
    <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-rose-400 to-amber-400 flex items-center justify-center shadow">
            <CalendarDays className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-base">Holidays (Chhutti)</h3>
            <p className="text-xs text-slate-500">
              Holiday ke din na Present lagta hai na Absent. Portal aur mobile dono par "Holiday" dikhta hai.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setYear(String(Number(year) - 1))} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50" aria-label="Pichla saal">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono font-bold text-sm w-12 text-center">{year}</span>
          <button onClick={() => setYear(String(Number(year) + 1))} className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50" aria-label="Agla saal">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="text-xs bg-indigo-50 border border-indigo-100 text-indigo-800 rounded-xl px-3 py-2">
        <strong>Weekly Off:</strong>{' '}
        {weeklyOff.length ? weeklyOff.map((d) => DAY_NAMES[d]).join(', ') : 'koi nahi'} — ye din har hafte apne aap holiday rehte hain.
      </div>

      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-[11px] font-semibold text-slate-500 space-y-1">
            <span className="block">Date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-xl text-sm bg-slate-50" />
          </label>
          <label className="text-[11px] font-semibold text-slate-500 space-y-1 flex-1 min-w-[180px]">
            <span className="block">Holiday ka naam</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              placeholder="Jaise: Diwali, Holi, 26 January"
              className="w-full px-3 py-2 border border-slate-200 rounded-xl text-sm bg-slate-50"
            />
          </label>
          <button
            onClick={add}
            disabled={busy}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 text-white text-sm font-bold shadow disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />} Add Holiday
          </button>
        </div>
      )}

      {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">{error}</div>}

      {loading ? (
        <div className="py-6 text-center text-slate-400 text-sm">
          <Loader2 className="w-4 h-4 animate-spin inline" />
        </div>
      ) : list.length === 0 ? (
        <div className="py-6 text-center text-slate-500 text-sm">{year} me abhi koi holiday nahi lagi.</div>
      ) : (
        <ul className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
          {list.map((h) => (
            <li key={h.id} className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm ${h.date < today ? 'bg-slate-50 text-slate-400' : ''}`}>
              <div className="min-w-0">
                <div className="font-semibold truncate">{h.name}</div>
                <div className="text-xs font-mono">{fmt(h.date)}</div>
              </div>
              {canEdit && (
                <button onClick={() => remove(h)} className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50" aria-label="Delete holiday">
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
