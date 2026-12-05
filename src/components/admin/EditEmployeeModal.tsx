import { useMemo, useState } from 'react';
import { useBackClose } from '../../lib/backStack';
import { DEPARTMENTS, STANDARD_SHIFT_IDS, standardShiftOptions } from '../../data/departments';
import { Employee, Office, Shift } from '../../types';
import { Pencil, X, Loader2, Plus, Trash2, AlertTriangle } from 'lucide-react';

interface EditEmployeeModalProps {
  employee: Employee;
  offices: Office[];
  shifts: Shift[];
  onSave: (employeeId: string, patch: Record<string, unknown>) => Promise<void>;
  onClose: () => void;
}

interface EduRow {
  degree: string;
  institute: string;
  year: string;
}

const inputCls =
  'w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500';
const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="text-[10px] uppercase tracking-wider font-bold text-indigo-600 border-b border-slate-200 pb-1">{title}</div>
      {children}
    </div>
  );
}

// Admin: employee ki koi bhi detail badlo (naam, post, shift, department, salary, bank...)
export function EditEmployeeModal({ employee, offices, shifts, onSave, onClose }: EditEmployeeModalProps) {
  useBackClose(onClose);

  const initial = useMemo(
    () => ({
      fullName: employee.fullName || '',
      email: employee.email || '',
      phone: employee.phone || '',
      empId: employee.empId || '',
      joiningDate: (employee.joiningDate || '').slice(0, 10),
      designation: employee.designation || '',
      department: employee.department || '',
      shiftId: employee.shiftId || '',
      reportingManager: employee.reportingManager || '',
      workType: (employee.workType || 'IN_OFFICE') as 'IN_OFFICE' | 'FIELD_WORK',
      basicMonthly: employee.basicMonthly ?? 0,
      casual: employee.leaveQuota?.CASUAL ?? 12,
      sick: employee.leaveQuota?.SICK ?? 10,
      earned: employee.leaveQuota?.EARNED ?? 15,
      aadhaar: employee.aadhaar || '',
      pan: employee.pan || '',
      uan: employee.uan || '',
      bankName: employee.bankName || '',
      bankAccount: employee.bankAccount || '',
      ifsc: employee.ifsc || '',
      education: (employee.education || []).map((r) => ({ degree: r.degree || '', institute: r.institute || '', year: r.year || '' })) as EduRow[],
    }),
    [employee]
  );

  const [f, setF] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof typeof initial>(k: K, v: (typeof initial)[K]) => setF((x) => ({ ...x, [k]: v }));
  const text = (k: keyof typeof initial) => ({
    value: String(f[k] ?? ''),
    onChange: (e: { target: { value: string } }) => set(k, e.target.value as never),
    className: inputCls,
  });

  const office = offices.find((o) => o.id === employee.officeId);
  const departmentOptions = DEPARTMENTS.includes(initial.department) || !initial.department ? DEPARTMENTS : [initial.department, ...DEPARTMENTS];
  const shiftOptions = [
    // Employee ki abhi ki shift purani/alag ho to wo bhi (current) dikhegi
    ...shifts.filter((s) => s.id === employee.shiftId && !STANDARD_SHIFT_IDS.includes(s.id)),
    ...standardShiftOptions(shifts),
  ];

  const basic = Number(f.basicMonthly) || 0;
  const hra = Math.round(basic * 0.5);
  const special = Math.round(basic * 0.4);
  const gross = basic + hra + special;

  const validate = (): string | null => {
    if (!f.fullName.trim()) return 'Naam khali nahi ho sakta';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return 'Email sahi nahi hai';
    if (!f.designation.trim()) return 'Post (Designation) khali nahi ho sakti';
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(f.empId.trim())) return 'Employee ID me sirf akshar, number, - ya _ ho sakte hain';
    if (!(basic >= 0)) return 'Basic salary sahi likho';
    for (const n of [f.casual, f.sick, f.earned]) if (!(Number(n) >= 0 && Number(n) <= 365)) return 'Leave ke din 0 se 365 ke beech likho';
    if (f.aadhaar && !/^\d{12}$/.test(f.aadhaar.replace(/\s/g, ''))) return 'Aadhaar number 12 ank ka hona chahiye';
    if (f.pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(f.pan.trim().toUpperCase())) return 'PAN sahi nahi hai (jaise ABCDE1234F)';
    if (f.ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(f.ifsc.trim().toUpperCase())) return 'IFSC code sahi nahi hai (jaise HDFC0001234)';
    if (f.bankAccount && !/^\d{6,18}$/.test(f.bankAccount.trim())) return 'Bank account number sahi nahi hai (6-18 ank)';
    return null;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const problem = validate();
    if (problem) return setError(problem);

    // Sirf wahi fields bhejo jo badli hain
    const patch: Record<string, unknown> = {};
    const textKeys = ['fullName', 'email', 'phone', 'empId', 'joiningDate', 'designation', 'department', 'shiftId', 'reportingManager', 'workType', 'aadhaar', 'pan', 'uan', 'bankName', 'bankAccount', 'ifsc'] as const;
    for (const k of textKeys) {
      const now = String(f[k]).trim();
      if (now !== String(initial[k]).trim()) patch[k] = now;
    }
    if (Number(f.basicMonthly) !== Number(initial.basicMonthly)) patch.basicMonthly = Number(f.basicMonthly);
    if (Number(f.casual) !== initial.casual || Number(f.sick) !== initial.sick || Number(f.earned) !== initial.earned) {
      patch.leaveQuota = { CASUAL: Number(f.casual), SICK: Number(f.sick), EARNED: Number(f.earned) };
    }
    const cleanEdu = (rows: EduRow[]) => rows.map((r) => ({ degree: r.degree.trim(), institute: r.institute.trim(), year: r.year.trim() })).filter((r) => r.degree || r.institute || r.year);
    if (JSON.stringify(cleanEdu(f.education)) !== JSON.stringify(cleanEdu(initial.education))) patch.education = cleanEdu(f.education);

    if (Object.keys(patch).length === 0) return setError('Koi badlav nahi kiya');
    setSaving(true);
    setError(null);
    try {
      await onSave(employee.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Details save nahi hui');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[92vh] my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-indigo-50 rounded-t-2xl shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <Pencil className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">Employee ki details badlo</h3>
              <p className="text-[11px] text-slate-500">
                {employee.fullName} · {employee.empId}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={submit} className="flex flex-col min-h-0 flex-1">
          <div className="overflow-y-auto p-5 space-y-5 flex-1">
            <Section title="Basic details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Poora naam *</label>
                  <input {...text('fullName')} />
                </div>
                <div>
                  <label className={labelCls}>Email *</label>
                  <input type="email" {...text('email')} />
                </div>
                <div>
                  <label className={labelCls}>Phone</label>
                  <input {...text('phone')} />
                </div>
                <div>
                  <label className={labelCls}>Joining date</label>
                  <input type="date" {...text('joiningDate')} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Employee ID</label>
                  <input {...text('empId')} className={`${inputCls} font-mono`} />
                  {f.empId.trim() !== initial.empId && (
                    <div className="flex items-start gap-1.5 text-[10px] text-amber-700 mt-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>Employee ID badalne par agar employee isi ID se login karta hai to ab nayi ID se karega (Login ID wahi rehti hai).</span>
                    </div>
                  )}
                </div>
              </div>
            </Section>

            <Section title="Kaam ki details">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Post (Designation) *</label>
                  <input {...text('designation')} />
                </div>
                <div>
                  <label className={labelCls}>Department</label>
                  <select value={f.department} onChange={(e) => set('department', e.target.value)} className={inputCls}>
                    {!f.department && <option value="">— chuno —</option>}
                    {departmentOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Shift</label>
                  <select value={f.shiftId} onChange={(e) => set('shiftId', e.target.value)} className={inputCls}>
                    {shiftOptions.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} ({s.startTime} - {s.endTime})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Reporting Manager</label>
                  <input {...text('reportingManager')} />
                </div>
                <div>
                  <label className={labelCls}>Work type</label>
                  <select value={f.workType} onChange={(e) => set('workType', e.target.value as 'IN_OFFICE' | 'FIELD_WORK')} className={inputCls}>
                    <option value="IN_OFFICE">Office me (WFO)</option>
                    <option value="FIELD_WORK">Field work</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Branch / Office</label>
                  <div className="bg-slate-100 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-700">{office?.name || employee.branch || '—'}</div>
                  <div className="text-[10px] text-slate-500 mt-1">Branch badalne ke liye "Transfer" button use karo (purana record bana rehta hai).</div>
                </div>
              </div>
            </Section>

            <Section title="Salary aur Leave">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Basic salary (₹ mahina)</label>
                  <input type="number" min={0} value={f.basicMonthly} onChange={(e) => set('basicMonthly', Number(e.target.value))} className={inputCls} />
                  <div className="text-[10px] text-slate-500 mt-1">
                    Gross ₹{gross.toLocaleString('en-IN')} / mahina · CTC ₹{(gross * 12).toLocaleString('en-IN')} / saal (HRA 50% + Special 40% apne aap jodte hain)
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {([['casual', 'Casual'], ['sick', 'Sick'], ['earned', 'Earned']] as const).map(([k, label]) => (
                    <div key={k}>
                      <label className={labelCls}>{label} leave</label>
                      <input type="number" min={0} max={365} value={f[k]} onChange={(e) => set(k, Number(e.target.value))} className={inputCls} />
                    </div>
                  ))}
                </div>
              </div>
            </Section>

            <Section title="Pehchan aur Bank">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>Aadhaar</label>
                  <input {...text('aadhaar')} inputMode="numeric" />
                </div>
                <div>
                  <label className={labelCls}>PAN</label>
                  <input {...text('pan')} className={`${inputCls} uppercase`} />
                </div>
                <div>
                  <label className={labelCls}>UAN (PF)</label>
                  <input {...text('uan')} />
                </div>
                <div>
                  <label className={labelCls}>Bank ka naam</label>
                  <input {...text('bankName')} />
                </div>
                <div>
                  <label className={labelCls}>Account number</label>
                  <input {...text('bankAccount')} inputMode="numeric" />
                </div>
                <div>
                  <label className={labelCls}>IFSC</label>
                  <input {...text('ifsc')} className={`${inputCls} uppercase`} />
                </div>
              </div>
            </Section>

            <Section title="Padhai">
              <div className="space-y-2">
                {f.education.length === 0 && <div className="text-[11px] text-slate-500">Koi padhai ki detail nahi hai.</div>}
                {f.education.map((r, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      value={r.degree}
                      placeholder="Degree"
                      onChange={(e) => set('education', f.education.map((x, idx) => (idx === i ? { ...x, degree: e.target.value } : x)))}
                      className={`${inputCls} col-span-4`}
                    />
                    <input
                      value={r.institute}
                      placeholder="College / University"
                      onChange={(e) => set('education', f.education.map((x, idx) => (idx === i ? { ...x, institute: e.target.value } : x)))}
                      className={`${inputCls} col-span-5`}
                    />
                    <input
                      value={r.year}
                      placeholder="Saal"
                      onChange={(e) => set('education', f.education.map((x, idx) => (idx === i ? { ...x, year: e.target.value } : x)))}
                      className={`${inputCls} col-span-2`}
                    />
                    <button type="button" onClick={() => set('education', f.education.filter((_, idx) => idx !== i))} className="col-span-1 p-2 text-slate-400 hover:text-rose-600" title="Hatao">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
                <button type="button" onClick={() => set('education', [...f.education, { degree: '', institute: '', year: '' }])} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
                  <Plus className="w-3.5 h-3.5" /> Padhai jodo
                </button>
              </div>
            </Section>
          </div>

          <div className="shrink-0 border-t border-slate-200 p-4 space-y-3 bg-white rounded-b-2xl">
            {error && <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-2.5">{error}</div>}
            <div className="flex gap-3">
              <button type="button" onClick={onClose} className="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-medium">
                Cancel
              </button>
              <button type="submit" disabled={saving} className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-60">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Pencil className="w-4 h-4" />}
                <span>{saving ? 'Save ho raha hai…' : 'Badlav Save Karo'}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
