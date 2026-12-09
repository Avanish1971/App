import { useEffect, useMemo, useState } from 'react';
import {
  KeyRound, Plus, X, Search, Copy, Check, Loader2, ShieldCheck, RefreshCw, Power, Trash2, AlertTriangle, Pencil, Eye, UserCheck,
} from 'lucide-react';
import type { Employee } from '../../types';
import { ACCESS_MODULES, PermissionMap, PortalUser } from '../../lib/access';
import {
  getPortalUsersApi, suggestPortalEmailApi, createPortalUserApi, updatePortalUserApi, resetPortalPasswordApi, deletePortalUserApi,
} from '../../lib/api';
import { Avatar } from './Avatar';
import { useCompany } from '../../lib/useCompany';

const inputCls =
  'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500';
const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';
const errMsg = (e: unknown, fb: string) => (e instanceof Error ? e.message : fb);
const moduleLabel = (id: string) => ACCESS_MODULES.find((m) => m.id === id)?.label || id;

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement('textarea');
    t.value = text;
    document.body.appendChild(t);
    t.select();
    document.execCommand('copy');
    t.remove();
  }
}

function CopyButton({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await copyText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
      className="flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[10px] font-semibold text-slate-700"
    >
      {done ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
      {done ? 'Copy ho gaya' : label || 'Copy'}
    </button>
  );
}

// ---- Har section ke liye "Dikhe" / "Edit kar sake" checkboxes ----
function PermissionTable({ value, onChange }: { value: PermissionMap; onChange: (v: PermissionMap) => void }) {
  const setLevel = (id: string, level: 'none' | 'view' | 'edit') => {
    const next = { ...value };
    if (level === 'none') delete next[id];
    else next[id] = level;
    onChange(next);
  };
  const groups = Array.from(new Set(ACCESS_MODULES.map((m) => m.group)));
  const preset = (kind: 'view' | 'full' | 'none') => {
    const next: PermissionMap = {};
    if (kind !== 'none') for (const m of ACCESS_MODULES) next[m.id] = kind === 'full' && m.canEdit ? 'edit' : 'view';
    onChange(next);
  };
  const count = Object.keys(value).length;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-slate-500">Jaldi chuno:</span>
        <button type="button" onClick={() => preset('view')} className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700">Sab sirf dekhne ka</button>
        <button type="button" onClick={() => preset('full')} className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700">Poora access (dekhna + edit)</button>
        <button type="button" onClick={() => preset('none')} className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700">Sab hatao</button>
        <span className="ml-auto text-[11px] font-semibold text-indigo-700">{count} hisse chune</span>
      </div>
      <div className="border border-slate-200 rounded-xl overflow-hidden">
        <div className="grid grid-cols-[1fr_72px_72px] bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <div className="px-3 py-2">Portal ka hissa</div>
          <div className="px-2 py-2 text-center">Dikhe</div>
          <div className="px-2 py-2 text-center">Edit</div>
        </div>
        {groups.map((g) => (
          <div key={g}>
            <div className="px-3 py-1.5 bg-slate-50/70 border-b border-slate-100 text-[10px] font-bold uppercase tracking-wider text-indigo-600">{g}</div>
            {ACCESS_MODULES.filter((m) => m.group === g).map((m) => {
              const lvl = value[m.id];
              const view = lvl === 'view' || lvl === 'edit';
              const edit = lvl === 'edit';
              return (
                <div key={m.id} className={`grid grid-cols-[1fr_72px_72px] items-center border-b border-slate-100 last:border-0 ${view ? 'bg-indigo-50/40' : ''}`}>
                  <div className="px-3 py-2">
                    <div className="text-xs font-semibold text-slate-900">{m.label}</div>
                    <div className="text-[10px] text-slate-500 leading-snug">
                      {m.viewHint}
                      {m.canEdit && <span className="text-slate-400"> · Edit: {m.editHint}</span>}
                    </div>
                  </div>
                  <div className="flex justify-center">
                    <input
                      type="checkbox"
                      aria-label={`${m.label} dikhe`}
                      checked={view}
                      onChange={(e) => setLevel(m.id, e.target.checked ? 'view' : 'none')}
                      className="w-4 h-4 accent-indigo-600"
                    />
                  </div>
                  <div className="flex justify-center">
                    {m.canEdit ? (
                      <input
                        type="checkbox"
                        aria-label={`${m.label} edit`}
                        checked={edit}
                        onChange={(e) => setLevel(m.id, e.target.checked ? 'edit' : 'view')}
                        className="w-4 h-4 accent-indigo-600"
                      />
                    ) : (
                      <span className="text-[10px] text-slate-300" title="Is hisse me sirf dekhna hota hai">—</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <p className="text-[10px] text-slate-500">
        "Dikhe" = us hisse ko dekh sakta hai. "Edit" = badal bhi sakta hai (Edit chunne par Dikhe apne aap lag jata hai). Jo hissa chuna nahi, wo us login ko dikhega hi nahi.
        Email ka access dene par wo employee apna khud ka email connect karke usi se inbox padhega aur mail bhejega (aapka company email use nahi hota).
        Employee delete, Company profile aur Role & Access sirf aapke (owner) paas rehte hain.
      </p>
    </div>
  );
}

function ModalShell({ title, subtitle, onClose, children, wide }: { title: string; subtitle?: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 overflow-y-auto">
      <div className={`bg-white border border-slate-200 rounded-2xl w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} shadow-2xl flex flex-col max-h-[92vh] my-auto`}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-indigo-50 rounded-t-2xl shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">{title}</h3>
              {subtitle && <p className="text-[11px] text-slate-500">{subtitle}</p>}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---- Login details (password sirf ek baar) ----
function CredentialsModal({ email, password, name, onClose }: { email: string; password: string; name: string; onClose: () => void }) {
  const text = `Portal login\nEmail: ${email}\nPassword: ${password}`;
  return (
    <ModalShell title="Login details tayyar" subtitle={name} onClose={onClose}>
      <div className="p-5 space-y-4">
        <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div>
            <div className={labelCls}>Login Email</div>
            <div className="flex items-center gap-2">
              <div className="flex-1 font-mono text-sm text-slate-900 break-all">{email}</div>
              <CopyButton text={email} />
            </div>
          </div>
          <div>
            <div className={labelCls}>Password</div>
            <div className="flex items-center gap-2">
              <div className="flex-1 font-mono text-lg font-bold text-indigo-700 tracking-wide">{password}</div>
              <CopyButton text={password} />
            </div>
          </div>
        </div>
        <div className="flex items-start gap-2 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <b>Password sirf abhi dikhega</b>, baad me dobara dekh nahi paoge (zaroorat ho to "Naya password" bana sakte ho). Ye details {name} ko bhej do.
            Wo isi admin portal ke login page par is email aur password se andar aayega aur sirf wahi hisse dekhega jo aapne diye hain.
          </span>
        </div>
        <div className="flex gap-2 justify-end">
          <CopyButton text={text} label="Sab copy karo" />
          <button type="button" onClick={onClose} className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold">Ho gaya</button>
        </div>
      </div>
    </ModalShell>
  );
}

// ---- Naya access do ----
function GrantModal({ employees, takenIds, onClose, onCreated }: { employees: Employee[]; takenIds: Set<string>; onClose: () => void; onCreated: (u: PortalUser, password: string) => void }) {
  const company = useCompany();
  const [search, setSearch] = useState('');
  const [empId, setEmpId] = useState<string | null>(null);
  const [position, setPosition] = useState('');
  const [email, setEmail] = useState('');
  const [emailEdited, setEmailEdited] = useState(false);
  const [perms, setPerms] = useState<PermissionMap>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => e.status === 'ACTIVE' && !takenIds.has(e.id))
      .filter((e) => !q || e.fullName.toLowerCase().includes(q) || e.empId.toLowerCase().includes(q) || (e.designation || '').toLowerCase().includes(q))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, takenIds, search]);
  const picked = employees.find((e) => e.id === empId) || null;

  // Position badalte hi company ke naam + position se naya email suggest karo (jab tak admin khud na badle)
  useEffect(() => {
    if (!empId || emailEdited) return;
    let active = true;
    const t = setTimeout(() => {
      suggestPortalEmailApi(position)
        .then((r) => active && setEmail(r.email))
        .catch(() => {});
    }, 350);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [empId, position, emailEdited]);

  const submit = async () => {
    setError('');
    if (!picked) return setError('Pehle employee chuno');
    if (!position.trim()) return setError('Position (role ka naam) likho');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError('Login email sahi nahi hai');
    if (Object.keys(perms).length === 0 && !window.confirm('Abhi koi hissa nahi chuna. Phir bhi login bana dein? (Is login ko kuch dikhega nahi, baad me access de sakte ho.)')) return;
    setSaving(true);
    try {
      const r = await createPortalUserApi({ employeeId: picked.id, position: position.trim(), email: email.trim().toLowerCase(), permissions: perms });
      onCreated(r.user, r.password);
    } catch (e) {
      setError(errMsg(e, 'Access nahi ban paaya'));
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Naya access do" subtitle="Admin portal ka seemit access, apne hisaab se chune hue hisse" onClose={onClose} wide>
      <div className="overflow-y-auto p-5 space-y-5 flex-1">
        <div>
          <div className="text-[10px] uppercase tracking-wider font-bold text-indigo-600 border-b border-slate-200 pb-1 mb-3">1. Kisko access dena hai</div>
          {picked ? (
            <div className="flex items-center gap-3 bg-indigo-50 border border-indigo-200 rounded-xl p-3">
              <Avatar src={picked.avatar} name={picked.fullName} className="w-10 h-10 rounded-full object-cover border border-slate-300" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-bold text-slate-900">{picked.fullName}</div>
                <div className="text-[11px] text-slate-500"><span className="font-mono">{picked.empId}</span> · {picked.designation}</div>
              </div>
              <button type="button" onClick={() => { setEmpId(null); setEmailEdited(false); setEmail(''); }} className="text-[11px] font-semibold text-indigo-700">Badlo</button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Employee ka naam, ID ya designation…" className={`${inputCls} pl-9`} />
              </div>
              <div className="max-h-48 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                {candidates.length === 0 && <div className="p-4 text-center text-xs text-slate-500">Koi employee nahi mila (jinhe access mil chuka hai wo yahan nahi dikhte)</div>}
                {candidates.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => { setEmpId(e.id); setPosition(e.designation || ''); setEmailEdited(false); }}
                    className="w-full flex items-center gap-3 p-2.5 text-left hover:bg-indigo-50"
                  >
                    <Avatar src={e.avatar} name={e.fullName} className="w-8 h-8 rounded-full object-cover border border-slate-300" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-slate-900 truncate">{e.fullName}</div>
                      <div className="text-[10px] text-slate-500 truncate"><span className="font-mono">{e.empId}</span> · {e.designation}</div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {picked && (
          <>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-indigo-600 border-b border-slate-200 pb-1 mb-3">2. Position aur login email</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Position (role ka naam)</label>
                  <input value={position} onChange={(e) => setPosition(e.target.value)} placeholder="Jaise: HR Manager" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Login email</label>
                  <input
                    value={email}
                    onChange={(e) => { setEmail(e.target.value); setEmailEdited(true); }}
                    placeholder="company ke naam se apne aap banega"
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <div className="text-[10px] text-slate-500 mt-1.5">
                Ye email <b>{company.name || 'company'}</b> ke naam aur position se apne aap bani hai. Ye sirf portal ka login ID hai (asli mailbox nahi), chaho to badal sakte ho.
              </div>
            </div>

            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-indigo-600 border-b border-slate-200 pb-1 mb-3">3. Isko kya dikhna chahiye aur kya edit kar sake</div>
              <PermissionTable value={perms} onChange={setPerms} />
            </div>
          </>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-200 p-4 space-y-3 rounded-b-2xl">
        {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</div>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium">Cancel</button>
          <button type="button" onClick={submit} disabled={saving || !picked} className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
            {saving ? 'Ban raha hai…' : 'Access do aur login banao'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

// ---- Maujooda access badlo ----
function EditModal({ user, onClose, onSaved }: { user: PortalUser; onClose: () => void; onSaved: (u: PortalUser) => void }) {
  const [position, setPosition] = useState(user.position);
  const [perms, setPerms] = useState<PermissionMap>(user.permissions || {});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setError('');
    if (!position.trim()) return setError('Position khali nahi ho sakti');
    setSaving(true);
    try {
      onSaved(await updatePortalUserApi(user.id, { position: position.trim(), permissions: perms }));
    } catch (e) {
      setError(errMsg(e, 'Save nahi hua'));
      setSaving(false);
    }
  };
  return (
    <ModalShell title="Access badlo" subtitle={`${user.name} · ${user.email}`} onClose={onClose} wide>
      <div className="overflow-y-auto p-5 space-y-4 flex-1">
        <div className="max-w-sm">
          <label className={labelCls}>Position (role ka naam)</label>
          <input value={position} onChange={(e) => setPosition(e.target.value)} className={inputCls} />
        </div>
        <PermissionTable value={perms} onChange={setPerms} />
        <div className="text-[10px] text-slate-500">Badlav save karte hi lagu ho jata hai. Agar wo abhi login hai to uske agle click par naya access dikhega.</div>
      </div>
      <div className="shrink-0 border-t border-slate-200 p-4 space-y-3 rounded-b-2xl">
        {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</div>}
        <div className="flex gap-3">
          <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium">Cancel</button>
          <button type="button" onClick={save} disabled={saving} className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60">
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />}
            {saving ? 'Save ho raha hai…' : 'Badlav Save Karo'}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}

export function RoleAccessPanel({ employees }: { employees: Employee[] }) {
  const [users, setUsers] = useState<PortalUser[] | null>(null);
  const [error, setError] = useState('');
  const [grant, setGrant] = useState(false);
  const [editing, setEditing] = useState<PortalUser | null>(null);
  const [creds, setCreds] = useState<{ email: string; password: string; name: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState('');

  const load = () => {
    setError('');
    getPortalUsersApi().then(setUsers).catch((e) => setError(errMsg(e, 'Access ki list nahi aayi')));
  };
  useEffect(load, []);
  const flash = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(''), 3000);
  };
  const replace = (u: PortalUser) => setUsers((l) => (l ? l.map((x) => (x.id === u.id ? u : x)) : l));
  const takenIds = useMemo(() => new Set((users || []).map((u) => u.employeeId)), [users]);

  const toggleStatus = async (u: PortalUser) => {
    const to = u.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE';
    if (to === 'DISABLED' && !window.confirm(`${u.name} ka login band kar dein? Wo turant portal se bahar ho jayega.`)) return;
    setBusyId(u.id);
    try {
      replace(await updatePortalUserApi(u.id, { status: to }));
      flash(to === 'ACTIVE' ? 'Login chalu ho gaya' : 'Login band ho gaya');
    } catch (e) {
      flash(errMsg(e, 'Status nahi badla'));
    } finally {
      setBusyId(null);
    }
  };
  const resetPw = async (u: PortalUser) => {
    if (!window.confirm(`${u.name} ka naya password banayein? Purana password turant band ho jayega.`)) return;
    setBusyId(u.id);
    try {
      const r = await resetPortalPasswordApi(u.id);
      setCreds({ email: u.email, password: r.password, name: u.name });
    } catch (e) {
      flash(errMsg(e, 'Password nahi badla'));
    } finally {
      setBusyId(null);
    }
  };
  const remove = async (u: PortalUser) => {
    if (!window.confirm(`${u.name} ka portal access hamesha ke liye hata dein? (Employee aur uska data waisa hi rahega.)`)) return;
    setBusyId(u.id);
    try {
      await deletePortalUserApi(u.id);
      setUsers((l) => (l ? l.filter((x) => x.id !== u.id) : l));
      flash('Access hata diya');
    } catch (e) {
      flash(errMsg(e, 'Access nahi hata'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2"><KeyRound className="w-4 h-4 text-indigo-600" /> Role & Access</h3>
          <p className="text-xs text-slate-500 max-w-2xl mt-0.5">
            Apne employee ko is portal ka seemit access do. Aap tay karte ho ki use kaunsa hissa dikhe, aur kahan sirf dekh sake ya edit bhi kar sake. Sab kuch yahin se control hota hai.
          </p>
        </div>
        <button type="button" onClick={() => setGrant(true)} className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-md shadow-indigo-600/20">
          <Plus className="w-4 h-4" /> Naya access do
        </button>
      </div>

      {error && (
        <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3 flex items-center gap-3">
          <span className="flex-1">{error}</span>
          <button onClick={load} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-semibold">Phir try karo</button>
        </div>
      )}
      {!users && !error && <div className="flex items-center justify-center py-16 text-slate-400 text-xs gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Load ho raha hai…</div>}
      {users && users.length === 0 && (
        <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center">
          <UserCheck className="w-10 h-10 mx-auto text-slate-300 mb-2" />
          <div className="text-sm font-semibold text-slate-700">Abhi kisi ko access nahi diya</div>
          <div className="text-xs text-slate-500 mt-1">"Naya access do" dabao, employee chuno, hisse chuno aur login ban jayega.</div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {users?.map((u) => {
          const emp = employees.find((e) => e.id === u.employeeId);
          const entries = ACCESS_MODULES.filter((m) => u.permissions[m.id]);
          const active = u.status === 'ACTIVE';
          return (
            <div key={u.id} className={`bg-white border rounded-2xl p-4 space-y-3 ${active ? 'border-slate-200' : 'border-slate-200 opacity-75'}`}>
              <div className="flex items-start gap-3">
                <Avatar src={emp?.avatar} name={u.name} className="w-11 h-11 rounded-full object-cover border border-slate-300" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-bold text-slate-900">{u.name}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${active ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-slate-100 text-slate-500 border border-slate-200'}`}>{active ? 'Active' : 'Band'}</span>
                  </div>
                  <div className="text-[11px] text-indigo-700 font-semibold">{u.position}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="font-mono text-[11px] text-slate-600 break-all">{u.email}</span>
                    <CopyButton text={u.email} />
                  </div>
                  <div className="text-[10px] text-slate-400 mt-1">
                    {u.lastLoginAt ? `Aakhri login: ${new Date(u.lastLoginAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}` : 'Abhi tak login nahi kiya'}
                  </div>
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase tracking-wider font-bold text-slate-400 mb-1.5">Isko ye dikhta hai</div>
                {entries.length === 0 ? (
                  <div className="text-[11px] text-amber-700">Koi hissa nahi diya gaya</div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {entries.map((m) => (
                      <span key={m.id} className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-semibold border ${u.permissions[m.id] === 'edit' ? 'bg-indigo-50 text-indigo-800 border-indigo-200' : 'bg-slate-50 text-slate-600 border-slate-200'}`}>
                        {u.permissions[m.id] === 'edit' ? <Pencil className="w-2.5 h-2.5" /> : <Eye className="w-2.5 h-2.5" />}
                        {moduleLabel(m.id)}
                        <span className="opacity-60">· {u.permissions[m.id] === 'edit' ? 'Edit' : 'View'}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {u.permissions.mail && (
                <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5">
                  <span className="font-semibold text-slate-700">Uska apna email: </span>
                  {u.mailEmail ? <span className="font-mono text-emerald-700">{u.mailEmail}</span> : <span className="text-amber-700">abhi connect nahi kiya (wo Email tab me apne email se login karega)</span>}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100">
                <button type="button" disabled={busyId === u.id} onClick={() => setEditing(u)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold disabled:opacity-60"><Pencil className="w-3 h-3" /> Access badlo</button>
                <button type="button" disabled={busyId === u.id} onClick={() => resetPw(u)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold disabled:opacity-60"><RefreshCw className="w-3 h-3" /> Naya password</button>
                <button type="button" disabled={busyId === u.id} onClick={() => toggleStatus(u)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-semibold disabled:opacity-60"><Power className="w-3 h-3" /> {active ? 'Login band karo' : 'Login chalu karo'}</button>
                <button type="button" disabled={busyId === u.id} onClick={() => remove(u)} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-rose-700 hover:bg-rose-50 text-[11px] font-semibold disabled:opacity-60"><Trash2 className="w-3 h-3" /> Hatao</button>
              </div>
            </div>
          );
        })}
      </div>

      {grant && (
        <GrantModal
          employees={employees}
          takenIds={takenIds}
          onClose={() => setGrant(false)}
          onCreated={(u, password) => {
            setUsers((l) => [u, ...(l || [])]);
            setGrant(false);
            setCreds({ email: u.email, password, name: u.name });
          }}
        />
      )}
      {editing && (
        <EditModal
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={(u) => {
            replace(u);
            setEditing(null);
            flash('Access badal gaya');
          }}
        />
      )}
      {creds && <CredentialsModal {...creds} onClose={() => setCreds(null)} />}
      {toast && <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-xl">{toast}</div>}
    </div>
  );
}
