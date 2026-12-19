import { useBackClose } from '../../lib/backStack';
import { useEffect, useMemo, useState } from 'react';
import { HandCoins, Plus, X, CheckCircle, Clock, XCircle, Loader2, AlertCircle } from 'lucide-react';
import type { Recovery } from '../../types';
import { getMyRecoveriesApi, submitRecoveryApi } from '../../lib/api';
import { formatINR } from '../../utils/payroll';
import { ProtectedImage } from '../ProtectedImage';
import { PhotoPicker, PickedPhoto } from './PhotoPicker';
import { useCompany } from '../../lib/useCompany';

const todayStr = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const fmtDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

const STATUS = {
  PENDING: { label: 'Approval baaki', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: Clock },
  APPROVED: { label: 'Record ho gayi', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle },
  REJECTED: { label: 'Reject hui', cls: 'bg-rose-50 text-rose-700 border-rose-200', Icon: XCircle },
} as const;

// Field work wale employee ki recovery: kitne 500 / 200 / 100 ke note mile (ya cheque), receipt ki photo. Admin approve kare to record hoti hai.
export function RecoveryModule({ onClose, employeeName, employeeCode }: { onClose: () => void; employeeName?: string; employeeCode?: string }) {
  useBackClose(onClose);
  const { name: companyName } = useCompany();
  const [tab, setTab] = useState<'list' | 'new'>('list');
  const [items, setItems] = useState<Recovery[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [partyName, setPartyName] = useState('');
  const [mode, setMode] = useState<'CASH' | 'CHEQUE'>('CASH');
  const [n500, setN500] = useState('');
  const [n200, setN200] = useState('');
  const [n100, setN100] = useState('');
  const [chequeAmount, setChequeAmount] = useState('');
  const [chequeNumber, setChequeNumber] = useState('');
  const [chequeBank, setChequeBank] = useState('');
  const [date, setDate] = useState(todayStr());
  const [remarks, setRemarks] = useState('');
  const [receipt, setReceipt] = useState<PickedPhoto | null>(null);
  const [chequePhoto, setChequePhoto] = useState<PickedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');

  useEffect(() => {
    getMyRecoveriesApi().then(setItems).catch((e) => setLoadError(e instanceof Error ? e.message : 'Recovery load nahi hui'));
  }, []);

  const month = todayStr().slice(0, 7);
  const summary = useMemo(() => {
    const m = (items || []).filter((r) => r.date.startsWith(month));
    const sum = (st: string) => m.filter((r) => r.status === st).reduce((s, r) => s + r.totalAmount, 0);
    return { approved: sum('APPROVED'), pending: sum('PENDING'), count: m.length };
  }, [items, month]);

  // Note ki ginti: khali nahi chhod sakte (nahi hain to 0 likho)
  const isCount = (v: string) => v.trim() !== '' && /^\d+$/.test(v.trim());
  const cashTotal = (isCount(n500) ? Number(n500) * 500 : 0) + (isCount(n200) ? Number(n200) * 200 : 0) + (isCount(n100) ? Number(n100) * 100 : 0);
  const chequeAmt = Number(chequeAmount);

  const missing: string[] = [];
  if (partyName.trim().length < 2) missing.push('kisse recovery ki (party ka naam)');
  if (mode === 'CASH') {
    if (!isCount(n500)) missing.push('500 ke notes');
    if (!isCount(n200)) missing.push('200 ke notes');
    if (!isCount(n100)) missing.push('100 ke notes');
    if (isCount(n500) && isCount(n200) && isCount(n100) && cashTotal <= 0) missing.push('kam se kam ek note 0 se zyada');
  } else {
    if (!(chequeAmt > 0)) missing.push('cheque ki rakam');
    if (!/^[A-Za-z0-9\- ]{3,30}$/.test(chequeNumber.trim())) missing.push('cheque number');
    if (!chequePhoto) missing.push('cheque ki photo');
  }
  if (!receipt) missing.push('receipt ki photo');
  const canSubmit = missing.length === 0 && !saving;
  const total = mode === 'CASH' ? cashTotal : chequeAmt > 0 ? chequeAmt : 0;

  const submit = async () => {
    if (!canSubmit || !receipt) return;
    setSaving(true);
    setError('');
    try {
      const saved = await submitRecoveryApi({
        partyName: partyName.trim(),
        mode,
        date,
        remarks: remarks.trim(),
        receipt: { base64: receipt.base64, mime: receipt.mime },
        ...(mode === 'CASH'
          ? { notes500: Number(n500), notes200: Number(n200), notes100: Number(n100) }
          : { chequeAmount: chequeAmt, chequeNumber: chequeNumber.trim(), chequeBank: chequeBank.trim(), chequePhoto: chequePhoto ? { base64: chequePhoto.base64, mime: chequePhoto.mime } : undefined }),
      });
      setItems((l) => [saved, ...(l || [])]);
      setPartyName(''); setN500(''); setN200(''); setN100(''); setChequeAmount(''); setChequeNumber(''); setChequeBank(''); setRemarks('');
      setReceipt(null); setChequePhoto(null); setDate(todayStr());
      setDone('Recovery admin ko bhej di. Approve hote hi record me aa jayegi.');
      setTab('list');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Recovery save nahi hui');
    } finally {
      setSaving(false);
    }
  };

  const inputCls = 'w-full bg-white border border-teal-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-teal-500';
  const noteField = (value: string, set: (v: string) => void, face: number) => (
    <div className="bg-teal-50/60 border border-teal-100 rounded-xl p-2.5 text-center">
      <div className="text-[11px] font-bold text-teal-800">₹{face} ke note *</div>
      <input type="number" inputMode="numeric" min={0} value={value} onChange={(e) => set(e.target.value)} placeholder="0" className="mt-1 w-full text-center text-lg font-bold bg-white border border-teal-200 rounded-lg py-1.5 focus:outline-none focus:border-teal-500" />
      <div className="text-[10px] text-slate-500 mt-0.5">{isCount(value) ? formatINR(Number(value) * face) : '—'}</div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 backdrop-blur-sm kb-pad px-4 pt-20 pb-32 overflow-y-auto">
      <div className="bg-white border border-white/80 rounded-[30px] w-full max-w-lg shadow-[0_25px_60px_-12px_rgba(79,70,229,0.45)] ring-1 ring-black/5 overflow-hidden flex flex-col kb-card max-h-[calc(100dvh-13rem)]">
        <div className="flex items-center justify-between px-5 py-4 bg-gradient-to-br from-teal-400 via-emerald-500 to-sky-500 shadow-md">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-white/25 text-white flex items-center justify-center"><HandCoins className="w-4 h-4" /></div>
            <div>
              <h3 className="font-bold text-white text-sm">Meri Recovery</h3>
              <p className="text-[11px] text-teal-50">Client se wasooli ka poora hisaab</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 text-white/80 hover:text-white rounded-lg hover:bg-white/20"><X className="w-4 h-4" /></button>
        </div>

        <div className="flex gap-1 border-b border-teal-100 bg-teal-50 p-1.5 text-xs">
          {([['list', 'Meri Recovery'], ['new', 'Nayi Recovery']] as const).map(([id, label]) => (
            <button key={id} onClick={() => { setTab(id); setDone(''); }} className={`flex-1 py-2 font-medium rounded-lg transition-colors ${tab === id ? 'bg-white text-teal-700 font-semibold shadow-md ring-1 ring-black/5' : 'text-teal-700/70'}`}>
              {label}
            </button>
          ))}
        </div>

        <div className="overflow-y-auto p-4 space-y-3 text-xs">
          {tab === 'list' && (
            <>
              {done && <div className="flex items-start gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl p-3"><CheckCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{done}</span></div>}
              <div className="bg-gradient-to-br from-teal-50 to-emerald-50 border border-teal-200 rounded-2xl p-4">
                <div className="text-[10px] font-bold uppercase tracking-wide text-teal-700">Is mahine ki recovery</div>
                <div className="text-2xl font-extrabold text-slate-900 mt-0.5">{formatINR(summary.approved)}</div>
                <div className="flex gap-4 mt-2 text-[11px]">
                  <span className="text-emerald-700 font-semibold">Record hui {formatINR(summary.approved)}</span>
                  <span className="text-amber-700 font-semibold">Approval baaki {formatINR(summary.pending)}</span>
                </div>
              </div>
              <button onClick={() => { setTab('new'); setDone(''); }} className="w-full py-2.5 bg-gradient-to-r from-teal-400 to-emerald-500 text-white font-bold rounded-xl shadow-lg shadow-emerald-500/40 active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5">
                <Plus className="w-4 h-4" /> Nayi recovery jodo
              </button>
              {loadError && <div className="flex items-start gap-2 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{loadError}</span></div>}
              {!items && !loadError && <div className="flex justify-center py-8 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>}
              {items && items.length === 0 && <div className="text-center text-slate-400 py-8">Abhi koi recovery nahi jodi</div>}
              {items?.map((r) => {
                const st = STATUS[r.status];
                return (
                  <div key={r.id} className="border border-slate-200 rounded-2xl p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-slate-900 text-[13px]">{r.partyName}</div>
                        <div className="text-slate-500">{fmtDate(r.date)} · {r.mode === 'CASH' ? 'Cash' : `Cheque ${r.chequeNumber || ''}`}</div>
                      </div>
                      <div className="text-right">
                        <div className="font-extrabold text-slate-900 text-sm">{formatINR(r.totalAmount)}</div>
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-bold ${st.cls}`}><st.Icon className="w-3 h-3" />{st.label}</span>
                      </div>
                    </div>
                    {r.mode === 'CASH' && <div className="text-slate-500">₹500 × {r.notes500} · ₹200 × {r.notes200} · ₹100 × {r.notes100}</div>}
                    <div className="flex gap-2">
                      <ProtectedImage path={`/api/me/recoveries/${r.id}/photo/receipt`} alt="Receipt" label="Receipt" className="w-20 h-16 rounded-lg" />
                      {r.mode === 'CHEQUE' && <ProtectedImage path={`/api/me/recoveries/${r.id}/photo/cheque`} alt="Cheque" label="Cheque" className="w-20 h-16 rounded-lg" />}
                    </div>
                    {r.status === 'REJECTED' && r.reviewNote && <div className="text-rose-600">Wajah: {r.reviewNote}</div>}
                  </div>
                );
              })}
            </>
          )}

          {tab === 'new' && (
            <>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kisse recovery ki (party / client ka naam) *</label>
                <input value={partyName} onChange={(e) => setPartyName(e.target.value)} placeholder="Jaise: Sharma Traders" className={inputCls} maxLength={150} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['CASH', 'CHEQUE'] as const).map((m) => (
                  <button key={m} type="button" onClick={() => setMode(m)} className={`py-2.5 rounded-xl border font-bold ${mode === m ? 'bg-teal-500 text-white border-teal-500' : 'bg-white text-slate-700 border-slate-200'}`}>
                    {m === 'CASH' ? 'Cash (Nakad)' : 'Cheque'}
                  </button>
                ))}
              </div>

              {mode === 'CASH' ? (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-700">Kitne note mile? (nahi hain to 0 likho)</div>
                  <div className="grid grid-cols-3 gap-2">
                    {noteField(n500, setN500, 500)}
                    {noteField(n200, setN200, 200)}
                    {noteField(n100, setN100, 100)}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Cheque ki rakam (₹) *</label>
                      <input type="number" inputMode="decimal" min={0} value={chequeAmount} onChange={(e) => setChequeAmount(e.target.value)} className={inputCls} />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Cheque number *</label>
                      <input value={chequeNumber} onChange={(e) => setChequeNumber(e.target.value)} placeholder="004521" className={inputCls} maxLength={30} />
                    </div>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Bank ka naam (optional)</label>
                    <input value={chequeBank} onChange={(e) => setChequeBank(e.target.value)} className={inputCls} maxLength={80} />
                  </div>
                  <PhotoPicker title="Cheque ki photo" hint="Cheque ka saaf photo lo (aage ki taraf)" photo={chequePhoto} onPick={setChequePhoto} stamp={{ label: `Recovery Cheque${partyName.trim() ? ` - ${partyName.trim()}` : ''}`, employeeName, employeeCode, companyName }} />
                </div>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex items-center justify-between">
                <span className="font-semibold text-slate-600">Kul recovery</span>
                <span className="text-lg font-extrabold text-teal-700">{formatINR(total)}</span>
              </div>

              <PhotoPicker title="Recovery ki receipt ki photo" hint="Jo receipt client ko di ya liya uski photo" photo={receipt} onPick={setReceipt} stamp={{ label: `Recovery Receipt${partyName.trim() ? ` - ${partyName.trim()}` : ''}`, employeeName, employeeCode, companyName }} />

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Date</label>
                  <input type="date" value={date} max={todayStr()} onChange={(e) => setDate(e.target.value)} className={inputCls} />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Note (optional)</label>
                  <input value={remarks} onChange={(e) => setRemarks(e.target.value)} className={inputCls} maxLength={300} />
                </div>
              </div>

              {error && <div className="flex items-start gap-2 text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3"><AlertCircle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{error}</span></div>}
              {missing.length > 0 && <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">Submit karne se pehle bharo: <b>{missing.join(', ')}</b></div>}
              <button onClick={submit} disabled={!canSubmit} className="w-full py-3 bg-gradient-to-r from-teal-400 to-emerald-500 disabled:bg-none disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none text-white font-bold rounded-xl shadow-lg shadow-emerald-500/40 active:scale-[0.98] transition-transform flex items-center justify-center gap-1.5">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle className="w-4 h-4" />}
                {saving ? 'Bhej raha hai…' : 'Recovery Submit Karo'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
