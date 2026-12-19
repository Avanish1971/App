import { useBackClose } from '../../lib/backStack';
import { useEffect, useMemo, useState } from 'react';
import { Wallet, Plus, X, CheckCircle, Clock, XCircle, Loader2, AlertCircle, Receipt } from 'lucide-react';
import type { ExpenseClaim } from '../../types';
import { getMyExpensesApi, submitExpenseApi } from '../../lib/api';
import { EXPENSE_CATEGORIES, expenseLabel } from '../../utils/expenseCategories';
import { formatINR } from '../../utils/payroll';
import { ProtectedImage } from '../ProtectedImage';
import { PhotoPicker, PickedPhoto } from './PhotoPicker';

const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const STATUS = {
  PENDING: { label: 'Approval baaki', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Clock },
  APPROVED: { label: 'Approved', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle },
  REJECTED: { label: 'Reject hua', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
} as const;

// Field work wale employee ka kharcha: kitna kharcha hua, kis par, photo / receipt ke saath. Admin ke paas approval ke liye jata hai.
export function ExpenseModule({ onClose }: { onClose: () => void }) {
  useBackClose(onClose);
  const [tab, setTab] = useState<'list' | 'new'>('list');
  const [items, setItems] = useState<ExpenseClaim[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [category, setCategory] = useState<ExpenseClaim['category'] | ''>('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayStr());
  const [description, setDescription] = useState('');
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    getMyExpensesApi().then(setItems).catch((e) => setLoadError(e instanceof Error ? e.message : 'Kharche load nahi hue'));
  }, []);

  const month = todayStr().slice(0, 7);
  const summary = useMemo(() => {
    const m = (items || []).filter((e) => e.date.startsWith(month));
    const sum = (st: string) => m.filter((e) => e.status === st).reduce((s, e) => s + e.amount, 0);
    return { total: sum('PENDING') + sum('APPROVED'), approved: sum('APPROVED'), pending: sum('PENDING'), count: m.length };
  }, [items, month]);

  const amt = Number(amount);
  const missing: string[] = [];
  if (!category) missing.push('kharche ka type');
  if (!(amt > 0)) missing.push('rakam');
  if (!photo) missing.push('photo / receipt');
  const canSubmit = missing.length === 0 && !saving;

  const submit = async () => {
    if (!canSubmit || !category || !photo) return;
    setSaving(true);
    setError('');
    try {
      const saved = await submitExpenseApi({ category, amount: amt, date, description: description.trim(), receipt: { base64: photo.base64, mime: photo.mime } });
      setItems((l) => [saved, ...(l || [])]);
      setCategory('');
      setAmount('');
      setDescription('');
      setPhoto(null);
      setDate(todayStr());
      setDone('Kharcha bhej diya. Admin approve karega to yahan "Approved" dikhega.');
      setTab('list');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kharcha save nahi hua');
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full bg-white border border-amber-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-amber-500';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-sm kb-pad px-4 pt-20 pb-32 overflow-y-auto">
      <div className="bg-white border border-white/80 rounded-[30px] w-full max-w-lg shadow-[0_25px_60px_-12px_rgba(79,70,229,0.45)] ring-1 ring-black/5 overflow-hidden flex flex-col kb-card max-h-[calc(100dvh-13rem)]">
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 shadow-md">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white/25 text-white flex items-center justify-center"><Wallet className="w-4 h-4" /></div>
            <div>
              <h3 className="font-bold text-white text-sm">Mera Kharcha (Expense)</h3>
              <p className="text-[11px] text-amber-50">Field ka kharcha photo ke saath jodo</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-white/80 hover:text-white rounded-lg hover:bg-white/20"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex gap-1 border-b border-amber-100 bg-amber-50 p-1.5 text-xs">
          {([['list', 'Mera Kharcha'], ['new', 'Naya Kharcha']] as const).map(([id, label]) => (
            <button key={id} onClick={() => { setTab(id); setDone(''); }} className={`flex-1 py-2 font-medium rounded-lg transition-colors ${tab === id ? 'bg-white text-amber-700 font-semibold shadow-md ring-1 ring-black/5' : 'text-amber-700/70'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto p-4 space-y-3 text-xs">
          {tab === 'list' && (
            <>
              {done && <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3"><CheckCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{done}</span></div>}
              <div className="bg-gradient-to-br from-amber-50 to-orange-50 border border-amber-200 rounded-2xl p-4">
                <div className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Is mahine ka kharcha</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-0.5">{formatINR(summary.total)}</div>
                <div className="flex gap-4 mt-2 text-[11px]">
                  <span className="text-emerald-700 font-semibold">Approved {formatINR(summary.approved)}</span>
                  <span className="text-amber-700 font-semibold">Baaki {formatINR(summary.pending)}</span>
                  <span className="text-slate-500">{summary.count} entry</span>
                </div>
              </div>
              <button onClick={() => { setTab('new'); setDone(''); }} className="w-full py-2.5 bg-gradient-to-r from-amber-400 to-orange-500 text-white font-bold rounded-xl shadow-lg shadow-orange-500/40 active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5">
                <Plus className="w-4 h-4" /> Naya kharcha jodo
              </button>
              {loadError && <div className="flex items-start gap-2 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{loadError}</span></div>}
              {!items && !loadError && <div className="flex justify-center py-8 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>}
              {items && items.length === 0 && <div className="text-center text-slate-400 py-8">Abhi koi kharcha nahi jodha</div>}
              {items?.map((e) => {
                const st = STATUS[e.status];
                return (
                  <div key={e.id} className="border border-slate-200 rounded-2xl p-3 flex gap-3">
                    {e.hasReceipt ? (
                      <ProtectedImage path={`/api/me/expenses/${e.id}/photo`} alt="Kharche ki photo" className="w-16 h-16 rounded-xl shrink-0" />
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-slate-100 flex items-center justify-center shrink-0"><Receipt className="w-5 h-5 text-slate-300" /></div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-bold text-slate-900 text-[13px]">{formatINR(e.amount)}</div>
                        <span className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${st.cls}`}><st.Icon className="w-3 h-3" />{st.label}</span>
                      </div>
                      <div className="text-slate-600 font-medium">{expenseLabel(e.category)} · {fmtDate(e.date)}</div>
                      {e.description && <div className="text-slate-500 truncate">{e.description}</div>}
                      {e.status === 'REJECTED' && e.reviewNote && <div className="text-rose-600 mt-0.5">Wajah: {e.reviewNote}</div>}
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {tab === 'new' && (
            <>
              <div>
                <div className="font-semibold text-slate-700 mb-1.5">Kharcha kis par hua? *</div>
                <div className="flex flex-wrap gap-1.5">
                  {EXPENSE_CATEGORIES.map((c) => (
                    <button key={c.id} type="button" onClick={() => setCategory(c.id)} className={`px-3 py-1.5 rounded-full border text-[11px] font-semibold ${category === c.id ? 'bg-amber-500 text-white border-amber-500' : 'bg-white text-slate-700 border-slate-200'}`}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Rakam (₹) *</label>
                  <input type="number" inputMode="decimal" min={0} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="450" className={inputCls} />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Details (optional)</label>
                <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Jaise: Bike me petrol, Sharma ji ke yahan jaane ke liye" className={inputCls} maxLength={300} />
              </div>
              <PhotoPicker
                title="Kharche ki photo / receipt"
                hint={EXPENSE_CATEGORIES.find((c) => c.id === category)?.hint || 'Petrol bharwane ki photo ya bill / receipt'}
                photo={photo}
                onPick={setPhoto}
              />
              {error && <div className="flex items-start gap-2 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{error}</span></div>}
              {missing.length > 0 && <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">Submit karne se pehle bharo: <b>{missing.join(', ')}</b></div>}
              <button onClick={submit} disabled={!canSubmit} className="w-full py-3 bg-gradient-to-r from-amber-400 to-orange-500 disabled:bg-none disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none text-white font-bold rounded-xl shadow-lg shadow-orange-500/40 active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                {saving ? 'Bhej raha hai…' : 'Kharcha Submit Karo'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
