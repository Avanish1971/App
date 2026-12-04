import { useEffect, useMemo, useState } from 'react';
import { IdCard, Search, Download, Printer, Upload, RotateCcw, Loader2 } from 'lucide-react';
import type { Employee, Office } from '../../types';
import { Avatar } from './Avatar';
import { useCompany } from '../../lib/useCompany';
import { compressAvatar } from '../../lib/image';
import { saveBlobToDevice, openBlobInNewTab } from '../../lib/saveFile';
import { fmtDMY } from '../../utils/salarySlipPdf';
import { IdCardData, IdCardPrintLayout, renderFront, renderBack, buildIdCardPdf, loadImage } from '../../utils/idCard';

interface Props {
  employees: Employee[];
  offices: Office[];
}

interface Form {
  name: string;
  designation: string;
  department: string;
  empId: string;
  office: string;
  officeAddress: string;
  phone: string;
  bloodGroup: string;
  dob: string; // YYYY-MM-DD
  emergency: string;
  address: string;
  joining: string; // YYYY-MM-DD
  validTill: string; // YYYY-MM-DD
}

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const baseInput =
  'bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500';
const inputCls = `w-full ${baseInput}`;
const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';

// Admin ne jo extra details bhari (blood group, address...) wo isi browser me employee ke hisaab se yaad rehti hain
const lsGet = (k: string): any => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : null;
  } catch {
    return null;
  }
};
const lsSet = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // storage nahi
  }
};

export function IdCardGenerator({ employees, offices }: Props) {
  const company = useCompany();
  const [officeFilter, setOfficeFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [signatory, setSignatory] = useState<string>(() => lsGet('idcard:v1:signatory') || '');
  const [accent, setAccent] = useState<string>(() => lsGet('idcard:v1:accent') || '#4338ca');
  const [photoOverride, setPhotoOverride] = useState('');
  const [photoImg, setPhotoImg] = useState<HTMLImageElement | null>(null);
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [layout, setLayout] = useState<IdCardPrintLayout>('a4');
  const [preview, setPreview] = useState<{ front: string; back: string } | null>(null);
  const [busy, setBusy] = useState<'' | 'download' | 'print'>('');
  const [photoError, setPhotoError] = useState('');

  const selected = useMemo(() => employees.find((e) => e.id === selectedId) || null, [employees, selectedId]);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => officeFilter === 'ALL' || e.officeId === officeFilter)
      .filter(
        (e) =>
          !q ||
          e.fullName.toLowerCase().includes(q) ||
          e.empId.toLowerCase().includes(q) ||
          (e.designation || '').toLowerCase().includes(q) ||
          (e.department || '').toLowerCase().includes(q)
      )
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }, [employees, officeFilter, search]);

  const pick = (emp: Employee) => {
    const office = offices.find((o) => o.id === emp.officeId);
    const saved = lsGet(`idcard:v1:emp:${emp.id}`) || {};
    setSelectedId(emp.id);
    setPhotoOverride('');
    setPhotoError('');
    setForm({
      name: emp.fullName || '',
      designation: emp.designation || '',
      department: emp.department || '',
      empId: emp.empId || '',
      office: office?.name || emp.branch || '',
      officeAddress: office?.address || '',
      phone: emp.phone || '',
      bloodGroup: saved.bloodGroup || '',
      dob: saved.dob || '',
      emergency: saved.emergency || '',
      address: saved.address || '',
      joining: (emp.joiningDate || '').slice(0, 10),
      validTill: saved.validTill || '',
    });
  };

  const setField = (k: keyof Form) => (e: { target: { value: string } }) => setForm((f) => (f ? { ...f, [k]: e.target.value } : f));

  // Extra details yaad rakho
  useEffect(() => {
    if (!form || !selectedId) return;
    const { bloodGroup, dob, emergency, address, validTill } = form;
    lsSet(`idcard:v1:emp:${selectedId}`, { bloodGroup, dob, emergency, address, validTill });
  }, [form, selectedId]);
  useEffect(() => lsSet('idcard:v1:signatory', signatory), [signatory]);
  useEffect(() => lsSet('idcard:v1:accent', accent), [accent]);

  // Photo (employee ki ya admin ki upload ki hui)
  const avatarUrl = selected?.avatar || '';
  useEffect(() => {
    let active = true;
    setPhotoImg(null);
    loadImage(photoOverride || avatarUrl).then((img) => {
      if (active) setPhotoImg(img);
    });
    return () => {
      active = false;
    };
  }, [photoOverride, avatarUrl, selectedId]);

  // Company logo
  useEffect(() => {
    let active = true;
    loadImage(company.logoUrl).then((img) => {
      if (active) setLogoImg(img);
    });
    return () => {
      active = false;
    };
  }, [company.logoUrl]);

  const cardData = (): IdCardData | null =>
    form
      ? {
          companyName: company.name,
          name: form.name.trim(),
          designation: form.designation.trim(),
          department: form.department.trim(),
          empId: form.empId.trim(),
          office: form.office.trim(),
          officeAddress: form.officeAddress.trim(),
          phone: form.phone.trim(),
          bloodGroup: form.bloodGroup,
          dob: fmtDMY(form.dob),
          emergency: form.emergency.trim(),
          address: form.address.trim(),
          joining: fmtDMY(form.joining),
          validTill: fmtDMY(form.validTill),
          signatory: signatory.trim(),
          accent,
        }
      : null;

  // Live preview
  useEffect(() => {
    const d = cardData();
    if (!d) {
      setPreview(null);
      return;
    }
    const t = setTimeout(() => {
      const assets = { photo: photoImg, logo: logoImg };
      setPreview({
        front: renderFront(d, assets).toDataURL('image/jpeg', 0.92),
        back: renderBack(d, assets).toDataURL('image/jpeg', 0.92),
      });
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, photoImg, logoImg, company.name, signatory, accent]);

  const onPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError('');
    try {
      const out = await compressAvatar(file, 480, 0.9);
      setPhotoOverride(out.previewUrl);
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Photo khul nahi paayi');
    }
  };

  const run = async (mode: 'download' | 'print') => {
    const d = cardData();
    if (!d) return;
    setBusy(mode);
    try {
      const blob = buildIdCardPdf(d, { photo: photoImg, logo: logoImg }, layout);
      if (mode === 'print') {
        openBlobInNewTab(blob);
      } else {
        await saveBlobToDevice(blob, `ID_Card_${(d.empId || 'employee').replace(/[^A-Za-z0-9_-]/g, '_')}.pdf`);
      }
    } catch {
      alert('ID card PDF nahi ban paayi, dobara try karo');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-extrabold text-slate-900">ID Card</h3>
        <p className="text-xs text-slate-500">Office aur employee chuno, ID card par jo details chahiye bharo, phir PDF download karke print nikalo. Photo card par apne aap aati hai.</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-4 items-start">
        {/* Employee list */}
        <div className="bg-white border border-slate-200 rounded-2xl p-3 space-y-3">
          <div>
            <label className={labelCls}>Office</label>
            <select value={officeFilter} onChange={(e) => setOfficeFilter(e.target.value)} className={inputCls}>
              <option value="ALL">Sabhi offices</option>
              {offices.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              placeholder="Name, ID ya designation..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={`${inputCls} pl-9`}
            />
          </div>
          <div className="text-[10px] font-semibold text-slate-500">{list.length} employees</div>
          <div className="max-h-[520px] overflow-y-auto space-y-1 pr-0.5">
            {list.length === 0 && <div className="text-xs text-slate-500 py-6 text-center">Koi employee nahi mila</div>}
            {list.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => pick(e)}
                className={`w-full flex items-center gap-2.5 text-left p-2 rounded-xl border transition-colors ${
                  e.id === selectedId ? 'bg-indigo-50 border-indigo-300' : 'bg-white border-transparent hover:bg-slate-50'
                } ${e.status === 'INACTIVE' ? 'opacity-60' : ''}`}
              >
                <Avatar src={e.avatar} name={e.fullName} className="w-9 h-9 rounded-full border border-slate-300 object-cover" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900 truncate">{e.fullName}</div>
                  <div className="text-[10px] text-slate-500 truncate">
                    <span className="font-mono">{e.empId}</span> • {e.designation}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Form + preview */}
        {!form || !selected ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-2xl p-10 text-center text-slate-500">
            <IdCard className="w-10 h-10 mx-auto mb-3 text-slate-300" />
            <div className="text-sm font-semibold text-slate-700">Employee chuno</div>
            <div className="text-xs mt-1">Left se employee par click karo, uska ID card yahan banega.</div>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_440px] gap-4 items-start">
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Name</label>
                  <input value={form.name} onChange={setField('name')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Employee ID</label>
                  <input value={form.empId} onChange={setField('empId')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Designation</label>
                  <input value={form.designation} onChange={setField('designation')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Department</label>
                  <input value={form.department} onChange={setField('department')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Blood Group</label>
                  <select value={form.bloodGroup} onChange={setField('bloodGroup')} className={inputCls}>
                    <option value="">— (card par nahi aayega)</option>
                    {BLOOD_GROUPS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Date of Birth</label>
                  <input type="date" value={form.dob} onChange={setField('dob')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Mobile</label>
                  <input value={form.phone} onChange={setField('phone')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Emergency Contact</label>
                  <input value={form.emergency} onChange={setField('emergency')} placeholder="Naam / number" className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Joining Date</label>
                  <input type="date" value={form.joining} onChange={setField('joining')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Valid Till</label>
                  <input type="date" value={form.validTill} onChange={setField('validTill')} className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Residential Address</label>
                  <textarea value={form.address} onChange={setField('address')} rows={2} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Office / Branch</label>
                  <input value={form.office} onChange={setField('office')} className={inputCls} />
                </div>
                <div>
                  <label className={labelCls}>Authorised Signatory (naam)</label>
                  <input value={signatory} onChange={(e) => setSignatory(e.target.value)} placeholder="Jaise: HR Manager" className={inputCls} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Office Address</label>
                  <textarea value={form.officeAddress} onChange={setField('officeAddress')} rows={2} className={inputCls} />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 border-t border-slate-200 pt-4">
                <div className="flex items-center gap-3">
                  {photoImg ? (
                    <img src={photoOverride || photoImg.src} alt="Photo" className="w-12 h-14 rounded-lg object-cover border border-slate-300" />
                  ) : (
                    <div className="w-12 h-14 rounded-lg border border-dashed border-slate-300 flex items-center justify-center text-[9px] text-slate-400 text-center">No photo</div>
                  )}
                  <div className="space-y-1">
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-semibold text-slate-700 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" /> Photo badlo
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          onPhotoFile(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {photoOverride && (
                      <button type="button" onClick={() => setPhotoOverride('')} className="flex items-center gap-1 text-[10px] font-semibold text-slate-500 hover:text-slate-800">
                        <RotateCcw className="w-3 h-3" /> Employee ki original photo
                      </button>
                    )}
                  </div>
                </div>
                <label className="text-[11px] font-semibold text-slate-600 flex items-center gap-2">
                  Card ka rang
                  <input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="w-9 h-8 p-0.5 bg-white border border-slate-300 rounded-lg cursor-pointer" />
                </label>
              </div>
              {!photoImg && <div className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-2.5">Is employee ki photo nahi mili. "Photo badlo" se photo daalo, nahi to card par naam ke akshar dikhenge.</div>}
              {photoError && <div className="text-[11px] text-rose-600">{photoError}</div>}
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4 xl:sticky xl:top-4">
              <div className="flex gap-4 justify-center">
                {(['front', 'back'] as const).map((side) => (
                  <div key={side} className="text-center">
                    {preview ? (
                      <img src={preview[side]} alt={`ID card ${side}`} className="w-[190px] rounded-xl shadow-lg border border-slate-200" />
                    ) : (
                      <div className="w-[190px] h-[301px] rounded-xl bg-slate-100 animate-pulse" />
                    )}
                    <div className="text-[10px] font-semibold text-slate-500 mt-1.5 uppercase tracking-wide">{side === 'front' ? 'Front' : 'Back'}</div>
                  </div>
                ))}
              </div>

              <div>
                <label className={labelCls}>Print kaise karna hai</label>
                <select value={layout} onChange={(e) => setLayout(e.target.value as IdCardPrintLayout)} className={inputCls}>
                  <option value="a4">A4 sheet (front + back ek page par, kaat kar use karo)</option>
                  <option value="card">Card size 54 x 85.6 mm (card printer ke liye, 2 page)</option>
                </select>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => run('download')}
                  disabled={busy !== ''}
                  className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
                >
                  {busy === 'download' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => run('print')}
                  disabled={busy !== ''}
                  className="flex-1 flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold disabled:opacity-60"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Print
                </button>
              </div>
              <p className="text-[10px] text-slate-500">Print dabane par PDF naye tab me khulti hai, wahan se Ctrl+P karo aur "Actual size / 100%" chuno.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
