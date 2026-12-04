import { useBackClose } from '../../lib/backStack';
import { useRef, useState } from 'react';
import { Building2, ImagePlus, Trash2, Save, Loader2, CheckCircle2, X, Copy, Check, KeyRound } from 'lucide-react';
import { saveCompanyApi } from '../../lib/api';
import { compressLogo } from '../../lib/image';
import { useCompany, setCompanyCache } from '../../lib/useCompany';

// Header ke company naam/logo par click karne se khulta hai: naam/logo badlo aur Company Code dekho
export function CompanyProfileModal({ onClose, onEmployeesChanged }: { onClose: () => void; onEmployeesChanged?: () => void }) {
  useBackClose(onClose); // back dabane par ye popup band ho (app/portal nahi)
  const { name: savedName, logoUrl: savedLogo, code, empPrefix: savedPrefix } = useCompany();
  const [prefix, setPrefix] = useState<string | null>(null);
  const [renameExisting, setRenameExisting] = useState(true);
  const [renamedInfo, setRenamedInfo] = useState('');
  const [fixing, setFixing] = useState(false);
  const [fixMsg, setFixMsg] = useState('');
  const [name, setName] = useState<string | null>(null);
  const [newLogo, setNewLogo] = useState<{ base64: string; mime: string; previewUrl: string } | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const shownName = name ?? savedName;
  const shownPrefix = prefix ?? savedPrefix;
  const prefixChanged = prefix !== null && prefix !== savedPrefix;
  const shownLogo = removeLogo ? null : newLogo ? newLogo.previewUrl : savedLogo;

  const pick = async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type)) return setError('Logo PNG, JPG ya WEBP hona chahiye');
    try {
      setNewLogo(await compressLogo(f));
      setRemoveLogo(false);
      setSaved(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Logo nahi khul paaya');
    }
  };

  const save = async () => {
    if (!shownName.trim()) return setError('Company ka naam likho');
    if (!/^[A-Z0-9]{2,10}$/.test(shownPrefix)) return setError('Short name 2 se 10 akshar/number ka hona chahiye (jaise RAJASHI)');
    setSaving(true);
    setError(null);
    setSaved(false);
    setRenamedInfo('');
    try {
      const updated = await saveCompanyApi({
        name: shownName.trim(),
        empPrefix: shownPrefix,
        ...(prefixChanged && renameExisting ? { renameExisting: true } : {}),
        ...(newLogo ? { logoBase64: newLogo.base64, logoMime: newLogo.mime } : {}),
        ...(removeLogo ? { removeLogo: true } : {}),
      });
      setCompanyCache(updated);
      setNewLogo(null);
      setRemoveLogo(false);
      setName(null);
      setPrefix(null);
      if (updated.renamedEmployees) {
        setRenamedInfo(`${updated.renamedEmployees} employees ki ID badal gayi${updated.skippedEmployees ? ` (${updated.skippedEmployees} ki same number ke kaaran nahi badli)` : ''}.`);
        onEmployeesChanged?.();
      }
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save nahi ho paaya');
    } finally {
      setSaving(false);
    }
  };

  // Purani galat IDs (undefined-1002, ACME-1001, EMP-1002...) ko company ke short name me badlo
  const fixIds = async () => {
    const nm = (savedName || '').trim();
    if (!nm || !/^[A-Z0-9]{2,10}$/.test(savedPrefix)) return setError('Company ki jaankari abhi load nahi hui, thodi der baad try karo');
    setFixing(true);
    setError(null);
    setFixMsg('');
    try {
      const updated = await saveCompanyApi({ name: nm, empPrefix: savedPrefix, renameExisting: true });
      setCompanyCache(updated);
      const n = updated.renamedEmployees || 0;
      setFixMsg(n ? `${n} employees ki ID ${savedPrefix}-xxxx me badal gayi${updated.skippedEmployees ? ` (${updated.skippedEmployees} ki same number ke kaaran nahi badli)` : ''}.` : 'Sabhi employees ki ID pehle se theek hain.');
      if (n) onEmployeesChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'ID theek nahi ho paayi');
    } finally {
      setFixing(false);
    }
  };

  const copyCode = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-[65] flex items-start justify-center bg-slate-900/40 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl my-8 overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-100 text-indigo-600 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
            <h3 className="font-bold text-slate-900 text-sm">Company Profile</h3>
          </div>
          <button onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100" aria-label="Close">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Company code */}
          {code && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-1.5 text-[10px] uppercase font-bold text-indigo-500 tracking-wide">
                  <KeyRound className="w-3.5 h-3.5" /> Company Code
                </div>
                <div className="font-mono font-extrabold text-xl text-indigo-800 tracking-widest">{code}</div>
                <div className="text-[10px] text-indigo-600">Employees app me login karte waqt ye code daalenge</div>
              </div>
              <button onClick={copyCode} className="px-2.5 py-1.5 bg-white border border-indigo-200 rounded-lg text-indigo-700 text-[11px] font-semibold flex items-center gap-1">
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Company ka naam</label>
            <input
              type="text"
              value={shownName}
              maxLength={120}
              onChange={(e) => {
                setName(e.target.value);
                setSaved(false);
              }}
              className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:border-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Company short name (Employee ID ka shuruaat)</label>
            <input
              type="text"
              value={shownPrefix}
              maxLength={10}
              onChange={(e) => {
                setPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                setSaved(false);
              }}
              placeholder="Jaise: RAJASHI"
              className="w-full bg-slate-100 border border-slate-300 rounded-xl px-3 py-2.5 text-sm font-mono tracking-wide text-slate-900 focus:outline-none focus:border-indigo-500"
            />
            <div className="text-[11px] text-slate-500 mt-1">
              Naye employee ki ID aisi banegi: <span className="font-mono font-semibold text-slate-700">{shownPrefix || 'XXXX'}-1001</span>
            </div>
            {!prefixChanged && (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={fixIds}
                  disabled={fixing || !savedName}
                  className="px-3 py-1.5 text-[11px] font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-lg disabled:opacity-60"
                >
                  {fixing ? 'Theek ho rahi hai…' : `Sabhi employees ki ID ${savedPrefix}-xxxx me theek karo`}
                </button>
                <div className="text-[10px] text-slate-500 mt-1">undefined-1002, ACME-1001 jaisi galat ID ko company ke short name me badal deta hai (number wahi rehta hai).</div>
                {fixMsg && <div className="text-[11px] text-emerald-700 mt-1">{fixMsg}</div>}
              </div>
            )}
            {prefixChanged && (              <label className="flex items-start gap-2 mt-2 text-[11px] text-slate-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5 cursor-pointer">
                <input type="checkbox" checked={renameExisting} onChange={(e) => setRenameExisting(e.target.checked)} className="mt-0.5" />
                <span>
                  Purane employees ki ID bhi badlo (jaise <span className="font-mono">{savedPrefix}-1001</span> → <span className="font-mono">{shownPrefix || 'XXXX'}-1001</span>). Number wahi rehta hai.
                  Employee agar Employee ID se login karta hai to ab nayi ID se karega; Login ID wahi chalegi.
                </span>
              </label>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-2">Company Logo</label>
            <div className="flex items-center gap-4">
              <div className="w-24 h-24 rounded-2xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center overflow-hidden">
                {shownLogo ? <img src={shownLogo} alt="Logo" className="max-w-full max-h-full object-contain p-2" /> : <ImagePlus className="w-7 h-7 text-slate-300" />}
              </div>
              <div className="space-y-2">
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
                <button onClick={() => fileRef.current?.click()} className="px-3.5 py-2 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 rounded-xl flex items-center gap-1.5">
                  <ImagePlus className="w-3.5 h-3.5" /> {shownLogo ? 'Logo badlo' : 'Logo upload karo'}
                </button>
                {(savedLogo || newLogo) && !removeLogo && (
                  <button
                    onClick={() => {
                      setRemoveLogo(true);
                      setNewLogo(null);
                      setSaved(false);
                    }}
                    className="px-3.5 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Logo hatao
                  </button>
                )}
              </div>
            </div>
          </div>

          {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</div>}
          {saved && (
            <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl p-2.5 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" /> Save ho gaya. Employees ke app me yehi naam aur logo dikhega. {renamedInfo}
            </div>
          )}

          <button onClick={save} disabled={saving} className="w-full py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save karo
          </button>
        </div>
      </div>
    </div>
  );
}
