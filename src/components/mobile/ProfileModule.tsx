import { useBackClose } from '../../lib/backStack';
import { useEffect, useState } from 'react';
import { Avatar } from '../admin/Avatar';
import { X, User, FileText, Download, Loader2, Briefcase, Building, Phone, Mail, CalendarDays, UserCog, BadgeCheck } from 'lucide-react';
import { Employee, Office, SalarySlip } from '../../types';
import { getMySalarySlipsApi, fetchMySalarySlipBlob, getMySalarySlipLinkApi } from '../../lib/api';
import { saveBlobToDevice, canSaveNatively } from '../../lib/saveFile';
import { useCompany } from '../../lib/useCompany';

interface ProfileModuleProps {
  employee: Employee;
  office: Office;
  onClose: () => void;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (m: string) => {
  const [y, mm] = m.split('-');
  return `${MONTHS[Number(mm) - 1] || mm} ${y}`;
};
const fmtDate = (iso?: string) => {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};
const extFor = (mime: string) => (mime === 'application/pdf' ? 'pdf' : mime === 'image/png' ? 'png' : 'jpg');

function Row({ icon: Icon, label, value }: { icon: typeof User; label: string; value?: string | null }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-slate-100 last:border-0">
      <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-50 to-sky-100 border border-indigo-100 flex items-center justify-center shrink-0 shadow-sm">
        <Icon className="w-4 h-4 text-indigo-500" />
      </div>
      <div className="min-w-0">
        <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wide">{label}</div>
        <div className="text-sm font-semibold text-slate-900 break-words">{value || '—'}</div>
      </div>
    </div>
  );
}

// Profile: 2 tab — Information aur Salary Slip (slip tabhi dikhti hai jab admin upload kare)
export function ProfileModule({ employee, office, onClose }: ProfileModuleProps) {
  const [tab, setTab] = useState<'info' | 'slips'>('info');
  useBackClose(onClose); // back = Profile band
  useBackClose(() => setTab('info'), tab !== 'info'); // Salary Slip tab se back = Information tab
  const [slips, setSlips] = useState<SalarySlip[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { name: companyName, logoUrl } = useCompany();

  const loadSlips = () =>
    getMySalarySlipsApi()
      .then((d) => {
        setSlips(d);
        setError(null);
      })
      .catch((e) => {
        setSlips([]);
        setError(e instanceof Error ? e.message : 'Salary slips load nahi hui');
      });

  useEffect(() => {
    loadSlips();
  }, []);

  // Phone ke browser me kholo (3 minute ka link) — file-save plugin na ho tab bhi download ho jata hai
  const openInBrowser = async (s: SalarySlip) => {
    const url = await getMySalarySlipLinkApi(s.id);
    window.open(url, '_blank');
  };

  const download = async (s: SalarySlip) => {
    setBusyId(s.id);
    setError(null);
    try {
      if (!canSaveNatively()) {
        // Purana APK: Filesystem/Share plugin nahi hai
        await openInBrowser(s);
        return;
      }
      try {
        const blob = await fetchMySalarySlipBlob(s.id);
        await saveBlobToDevice(blob, `SalarySlip-${s.month}.${extFor(s.mimeType)}`);
      } catch (e) {
        const msg = e instanceof Error ? e.message : '';
        if (/not implemented|unimplemented|not available/i.test(msg)) await openInBrowser(s);
        else throw e;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      // Share sheet band kar di to error nahi hai
      if (!/cancel/i.test(msg)) setError(msg || 'Download nahi ho paaya');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#f3f5fb] flex flex-col">
      {/* Header + profile (gradient, taaki bell saaf dikhe) */}
      <div
        className="relative text-white rounded-b-[32px] shadow-lg shadow-indigo-900/20 overflow-hidden"
        style={{
          paddingTop: 'env(safe-area-inset-top, 0px)',
          background: 'linear-gradient(165deg, #3f6cf0 0%, #7b3fe4 55%, #19b8a6 130%)',
        }}
      >
        <div className="absolute -top-8 -left-8 w-40 h-40 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute bottom-0 -right-8 w-44 h-44 rounded-full bg-teal-300/20 blur-3xl" />
        <div className="relative flex items-center justify-between px-4 h-14 pr-16">
          <div className="font-extrabold text-lg">Profile</div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 border border-white/25 flex items-center justify-center active:scale-95" aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="relative px-4 pt-1 pb-6 flex items-center gap-4">
          <div className="p-[4px] rounded-full shadow-xl shadow-indigo-900/40 shrink-0" style={{ background: 'conic-gradient(from 200deg, #34d399, #38bdf8, #a78bfa, #fb923c, #34d399)' }}>
            <div className="p-[3px] rounded-full bg-white">
              <Avatar src={employee.avatar} name={employee.fullName} className="w-20 h-20 rounded-full object-cover" />
            </div>
          </div>
          <div className="min-w-0">
            <div className="font-extrabold text-xl truncate">{employee.fullName}</div>
            <div className="text-xs text-white/80 truncate">
              {employee.designation} · <span className="font-mono">{employee.empId}</span>
            </div>
            {companyName && (
              <div className="flex items-center gap-1.5 mt-1.5 text-[11px] text-white/90">
                {logoUrl && <img src={logoUrl} alt="" className="w-4 h-4 rounded bg-white object-contain" />}
                <span className="truncate">{companyName}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 pt-4">
        <div className="grid grid-cols-2 gap-1 bg-white border border-slate-200 p-1 rounded-2xl shadow-md shadow-indigo-500/10">
          {(
            [
              { id: 'info', label: 'Information', icon: User },
              { id: 'slips', label: 'Salary Slip', icon: FileText },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                tab === t.id ? 'bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-lg shadow-indigo-500/40' : 'text-slate-500'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 pb-32">
        {tab === 'info' && (
          <div className="bg-white border border-white rounded-[26px] px-4 py-1 shadow-[0_10px_30px_-8px_rgba(79,70,229,0.25)]">
            <Row icon={BadgeCheck} label="Employee ID" value={employee.empId} />
            <Row icon={Briefcase} label="Post / Designation" value={employee.designation} />
            <Row icon={Building} label="Department" value={employee.department} />
            <Row icon={Building} label="Branch" value={`${office.name}${office.city ? ` (${office.city})` : ''}`} />
            <Row icon={CalendarDays} label="Joining Date" value={fmtDate(employee.joiningDate)} />
            <Row icon={UserCog} label="Reporting Manager" value={employee.reportingManager} />
            <Row icon={Briefcase} label="Work Type" value={employee.workType === 'FIELD_WORK' ? 'Field Work' : 'WFO (Office)'} />
            {employee.workMode === 'TRAINING' && (
              <Row icon={CalendarDays} label="Training Period" value={`${employee.trainingMonths} mahine · ${fmtDate(employee.trainingEndDate)} tak`} />
            )}
            <Row icon={Phone} label="Phone" value={employee.phone} />
            <Row icon={Mail} label="Email" value={employee.email} />
          </div>
        )}

        {tab === 'slips' && (
          <div className="space-y-2.5">
            {error && <div className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</div>}
            {slips === null ? (
              <div className="text-xs text-slate-500 text-center py-10">Loading…</div>
            ) : slips.length === 0 ? (
              <div className="text-center bg-white border border-dashed border-slate-300 rounded-2xl py-10 px-5 space-y-2">
                <FileText className="w-8 h-8 mx-auto text-slate-300" />
                <div className="text-xs font-semibold text-slate-700">Abhi koi salary slip nahi hai</div>
                <div className="text-[11px] text-slate-500">Jab HR/Admin aapki salary slip upload karega tabhi yahan dikhegi.</div>
              </div>
            ) : (
              slips.map((s) => (
                <div key={s.id} className="bg-white border border-white rounded-2xl p-3.5 flex items-center gap-3 shadow-[0_8px_24px_-8px_rgba(79,70,229,0.25)]">
                  <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-bold text-slate-900">{monthLabel(s.month)}</div>
                    <div className="text-[10px] text-slate-500 truncate">
                      Salary Slip · {s.mimeType === 'application/pdf' ? 'PDF' : 'Photo'}
                    </div>
                  </div>
                  <button
                    onClick={() => download(s)}
                    disabled={busyId === s.id}
                    className="px-3 py-2 bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-lg shadow-indigo-500/30 rounded-xl text-[11px] font-bold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {busyId === s.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                    Download
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
}
