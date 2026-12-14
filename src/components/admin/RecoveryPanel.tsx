import { useCallback, useEffect, useMemo, useState } from 'react';
import { HandCoins, Check, X, Loader2, RefreshCw, Download, CheckCircle, Clock, XCircle, Banknote, FileText } from 'lucide-react';
import type { Employee, Recovery } from '../../types';
import { getRecoveriesApi, actionRecoveryApi } from '../../lib/api';
import { useAccess } from '../../lib/access';
import { formatINR } from '../../utils/payroll';
import { downloadXLSX } from '../../utils/xlsx';
import { Avatar } from './Avatar';
import { ProtectedImage } from '../ProtectedImage';

type StatusTab = 'PENDING' | 'APPROVED' | 'REJECTED';
const TABS: { id: StatusTab; label: string; hint: string; Icon: typeof Clock }[] = [
  { id: 'PENDING', label: 'Requests', hint: 'Approval baaki', Icon: Clock },
  { id: 'APPROVED', label: 'Recorded', hint: 'Approve hui (record me)', Icon: CheckCircle },
  { id: 'REJECTED', label: 'Rejected', hint: 'Reject hui', Icon: XCircle },
];
const errMsg = (e: unknown, fb: string) => (e instanceof Error ? e.message : fb);
const fmtDT = (iso?: string) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const inputCls = 'bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500';

// Field staff ki recovery: pehle request aati hai, admin approve kare to "Recorded" me pakka record ho jati hai (database me).
export function RecoveryPanel({ employees, onReviewed }: { employees: Employee[]; onReviewed?: () => void }) {
  const canAct = useAccess().can('recovery', 'edit'); // view-only ko approve / reject nahi
  const [tab, setTab] = useState<StatusTab>('PENDING');
  const [empFilter, setEmpFilter] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [list, setList] = useState<Recovery[] | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3000);
  };

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setError('');
      try {
        setList(await getRecoveriesApi({ employeeId: empFilter, ...(from && to ? { from, to } : {}) }));
      } catch (e) {
        setError(errMsg(e, 'Recovery ki list nahi aayi'));
      } finally {
        setLoading(false);
      }
    },
    [empFilter, from, to]
  );
  useEffect(() => {
    load();
    const t = setInterval(() => !document.hidden && load(true), 30000);
    return () => clearInterval(t);
  }, [load]);

  const fieldEmployees = useMemo(() => employees.filter((e) => e.workType === 'FIELD_WORK'), [employees]);
  const counts = useMemo(() => {
    const c = { PENDING: 0, APPROVED: 0, REJECTED: 0 };
    (list || []).forEach((r) => (c[r.status] += 1));
    return c;
  }, [list]);
  const shown = useMemo(() => (list || []).filter((r) => r.status === tab), [list, tab]);
  const totals = useMemo(() => {
    const t = { amount: 0, cash: 0, cheque: 0, n500: 0, n200: 0, n100: 0, cheques: 0 };
    shown.forEach((r) => {
      t.amount += r.totalAmount;
      if (r.mode === 'CASH') {
        t.cash += r.cashAmount;
        t.n500 += r.notes500;
        t.n200 += r.notes200;
        t.n100 += r.notes100;
      } else {
        t.cheque += r.chequeAmount;
        t.cheques += 1;
      }
    });
    return t;
  }, [shown]);

  const act = async (r: Recovery, status: 'APPROVED' | 'REJECTED') => {
    let note: string | undefined;
    if (status === 'REJECTED') {
      const v = window.prompt('Reject karne ki wajah (employee ko dikhegi):');
      if (v === null) return;
      if (v.trim().length < 3) return flash('Reject karne ki wajah likhna zaroori hai');
      note = v.trim();
    } else if (!window.confirm(`${r.employeeName} ki ${formatINR(r.totalAmount)} ki recovery approve karke record me daalein?`)) {
      return;
    }
    setBusyId(r.id);
    try {
      const updated = await actionRecoveryApi(r.id, status, note);
      setList((l) => (l ? l.map((x) => (x.id === r.id ? updated : x)) : l));
      flash(status === 'APPROVED' ? 'Recovery approve hui aur record me darj ho gayi' : 'Recovery reject kar di');
      onReviewed?.();
    } catch (e) {
      flash(errMsg(e, 'Update nahi hua'));
      load(true);
    } finally {
      setBusyId(null);
    }
  };

  const exportExcel = async () => {
    const header = ['Date', 'Time', 'Employee', 'Party / Client', 'Mode', '₹500 notes', '₹200 notes', '₹100 notes', 'Cash Amount', 'Cheque No', 'Cheque Bank', 'Cheque Amount', 'Total', 'Status', 'Reviewed By', 'Reviewed At', 'Remarks'];
    const rows = shown.map((r) => [
      r.date, r.time || '', r.employeeName, r.partyName, r.mode === 'CASH' ? 'Cash' : 'Cheque', r.notes500, r.notes200, r.notes100, r.cashAmount,
      r.chequeNumber || '', r.chequeBank || '', r.chequeAmount, r.totalAmount, r.status, r.reviewedBy || '', fmtDT(r.reviewedAt), r.remarks || '',
    ]);
    try {
      await downloadXLSX(`Recovery_${TABS.find((t) => t.id === tab)?.label}_${new Date().toISOString().slice(0, 10)}.xlsx`, 'Recovery', header, rows);
    } catch {
      flash('Excel download nahi ho paayi');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2"><HandCoins className="w-4 h-4 text-teal-600" /> Recovery</h3>
          <p className="text-xs text-slate-500 max-w-2xl mt-0.5">Field staff ki recovery yahan request ban kar aati hai (notes ki ginti, cheque, receipt ki photo ke saath). Approve karte hi wo "Recorded" me pakka record ho jati hai.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => load()} className="p-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-600" title="Refresh"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          <button onClick={exportExcel} disabled={shown.length === 0} className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"><Download className="w-3.5 h-3.5" /> Download Excel</button>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} title={t.hint} className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors ${tab === t.id ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              <t.Icon className="w-3.5 h-3.5" /> {t.label}
              <span className={`px-1.5 rounded-full text-[10px] ${t.id === 'PENDING' && counts.PENDING > 0 ? 'bg-rose-500 text-white' : 'bg-slate-200 text-slate-600'}`}>{counts[t.id]}</span>
            </button>
          ))}
        </div>
        <select value={empFilter} onChange={(e) => setEmpFilter(e.target.value)} className={inputCls}>
          <option value="">Sab field employees</option>
          {fieldEmployees.map((e) => <option key={e.id} value={e.id}>{e.fullName}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-500">Se <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></label>
        <label className="flex items-center gap-1.5 text-[11px] text-slate-500">Tak <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></label>
        {(from || to || empFilter) && <button onClick={() => { setFrom(''); setTo(''); setEmpFilter(''); }} className="text-[11px] font-semibold text-indigo-700 px-2 py-2">Filter hatao</button>}
        {(from && !to) || (!from && to) ? <span className="text-[10px] text-amber-700">Date ke liye "Se" aur "Tak" dono chuno</span> : null}
      </div>

      {shown.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-2xl p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Kul rakam</div><div className="text-lg font-extrabold text-slate-900">{formatINR(totals.amount)}</div><div className="text-[10px] text-slate-500">{shown.length} recovery</div></div>
          <div className="bg-white border border-slate-200 rounded-2xl p-3"><div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><Banknote className="w-3 h-3" /> Cash</div><div className="text-lg font-extrabold text-emerald-700">{formatINR(totals.cash)}</div><div className="text-[10px] text-slate-500">₹500×{totals.n500} · ₹200×{totals.n200} · ₹100×{totals.n100}</div></div>
          <div className="bg-white border border-slate-200 rounded-2xl p-3"><div className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1"><FileText className="w-3 h-3" /> Cheque</div><div className="text-lg font-extrabold text-indigo-700">{formatINR(totals.cheque)}</div><div className="text-[10px] text-slate-500">{totals.cheques} cheque</div></div>
          <div className="bg-white border border-slate-200 rounded-2xl p-3"><div className="text-[10px] font-bold uppercase text-slate-400">Kul notes</div><div className="text-lg font-extrabold text-slate-900">{totals.n500 + totals.n200 + totals.n100}</div><div className="text-[10px] text-slate-500">500 + 200 + 100 ke</div></div>
        </div>
      )}

      {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center gap-3"><span className="flex-1">{error}</span><button onClick={() => load()} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-semibold">Phir try karo</button></div>}
      {!list && !error && <div className="flex items-center justify-center py-16 text-slate-400 text-xs gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Load ho raha hai…</div>}
      {list && shown.length === 0 && !error && (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center text-xs text-slate-500">
          {tab === 'PENDING' ? '✓ Koi recovery request baaki nahi.' : tab === 'APPROVED' ? 'Abhi koi recovery record nahi hui.' : 'Koi rejected recovery nahi.'}
        </div>
      )}

      <div className="space-y-3">
        {shown.map((r) => (
          <div key={r.id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap gap-4 items-start justify-between text-xs">
            <div className="space-y-2 flex-1 min-w-[280px]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2"><Avatar name={r.employeeName} employeeId={r.employeeId} className="w-8 h-8 rounded-full object-cover border border-slate-300" /><span className="font-bold text-slate-900 text-sm">{r.employeeName}</span></span>
                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${r.mode === 'CASH' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-indigo-50 text-indigo-700 border-indigo-200'}`}>{r.mode === 'CASH' ? 'Cash' : 'Cheque'}</span>
                <span className="font-mono font-extrabold text-sm text-slate-900">{formatINR(r.totalAmount)}</span>
              </div>
              <div className="text-slate-700"><span className="text-slate-400">Party:</span> <b>{r.partyName}</b> · <span className="text-slate-500">{r.date}{r.time ? `, ${r.time}` : ''}</span></div>
              {r.mode === 'CASH' ? (
                <div className="flex flex-wrap gap-1.5">
                  {([[500, r.notes500], [200, r.notes200], [100, r.notes100]] as const).map(([face, n]) => (
                    <span key={face} className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 font-mono">₹{face} × {n} = {formatINR(face * n)}</span>
                  ))}
                </div>
              ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 inline-block">Cheque No. <b className="font-mono">{r.chequeNumber}</b>{r.chequeBank ? ` · ${r.chequeBank}` : ''}</div>
              )}
              {r.remarks && <p className="text-slate-600 italic">"{r.remarks}"</p>}
              {r.status !== 'PENDING' && (
                <div className={r.status === 'APPROVED' ? 'text-emerald-700' : 'text-rose-600'}>
                  {r.status === 'APPROVED' ? 'Record hui' : 'Reject hui'} · {r.reviewedBy || 'Admin'} · {fmtDT(r.reviewedAt)}
                  {r.status === 'REJECTED' && r.reviewNote ? ` · Wajah: ${r.reviewNote}` : ''}
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <ProtectedImage path={`/api/recoveries/${r.id}/photo/receipt`} alt="Receipt" label="Receipt" className="w-28 h-24 rounded-xl" />
              {r.mode === 'CHEQUE' && <ProtectedImage path={`/api/recoveries/${r.id}/photo/cheque`} alt="Cheque" label="Cheque" className="w-28 h-24 rounded-xl" />}
            </div>
            {canAct && r.status === 'PENDING' && (
              <div className="flex flex-col gap-2 w-full sm:w-auto">
                <button disabled={busyId === r.id} onClick={() => act(r, 'APPROVED')} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-60">
                  {busyId === r.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} Approve
                </button>
                <button disabled={busyId === r.id} onClick={() => act(r, 'REJECTED')} className="px-4 py-2 bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-800 border border-slate-200 rounded-xl flex items-center justify-center gap-1.5 disabled:opacity-60">
                  <X className="w-4 h-4" /> Reject
                </button>
              </div>
            )}
          </div>
        ))}
      </div>
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-xl">{toast}</div>}
    </div>
  );
}
