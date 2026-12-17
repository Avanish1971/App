import { useEffect, useMemo, useState } from 'react';
import { Search, Download, X, Loader2, FileText, Building2, AlertCircle } from 'lucide-react';
import type { Employee, EmployeeDocument, Office } from '../../types';
import { getAllEmployeeDocumentsApi, openEmployeeDocumentApi } from '../../lib/api';
import { fmtDMY } from '../../utils/salarySlipPdf';
import { downloadXLSX } from '../../utils/xlsx';
import { Avatar } from './Avatar';

interface Props {
  employees: Employee[];
  offices: Office[];
  onOpenEmployee: (emp: Employee) => void; // naam par click => us employee ki poori detail
  onClose: () => void;
}

const SHORT_DOC: Record<string, string> = {
  AADHAAR: 'Aadhaar', PAN: 'PAN', BANK_PROOF: 'Bank Proof', EDUCATION: 'Education', PHOTO: 'Photo', RESUME: 'Resume', OFFER_LETTER: 'Offer Letter', OTHER: 'Other',
};
const docName = (d: EmployeeDocument) => (d.type === 'OTHER' && d.label ? d.label : SHORT_DOC[d.type] || d.type);
const educationShort = (e: Employee) => (e.education || []).map((r) => r.degree).filter(Boolean).join(', ');
const educationFull = (e: Employee) =>
  (e.education || [])
    .filter((r) => r.degree || r.institute)
    .map((r) => `${r.degree || ''}${r.institute || r.year ? ` (${[r.institute, r.year].filter(Boolean).join(', ')})` : ''}`)
    .join('; ');

const selectCls = 'bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-indigo-500';

// Sabhi employees ki jaankari ek table me: branch se filter, Excel download, documents ke chips (click karke khulte hain)
export function AllEmployeeDetails({ employees, offices, onOpenEmployee, onClose }: Props) {
  const [branch, setBranch] = useState('ALL');
  const [search, setSearch] = useState('');
  const [docs, setDocs] = useState<EmployeeDocument[] | null>(null);
  const [docsError, setDocsError] = useState('');
  const [openError, setOpenError] = useState('');

  useEffect(() => {
    getAllEmployeeDocumentsApi()
      .then(setDocs)
      .catch((e) => setDocsError(e instanceof Error ? e.message : 'Documents nahi aaye'));
  }, []);

  const officeName = (e: Employee) => offices.find((o) => o.id === e.officeId)?.name || e.branch || '—';
  const docsByEmp = useMemo(() => {
    const m = new Map<string, EmployeeDocument[]>();
    (docs || []).forEach((d) => m.set(d.employeeId, [...(m.get(d.employeeId) || []), d]));
    return m;
  }, [docs]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((e) => branch === 'ALL' || e.officeId === branch)
      .filter((e) => !q || e.fullName.toLowerCase().includes(q) || e.empId.toLowerCase().includes(q) || (e.phone || '').includes(q))
      .sort((a, b) => a.empId.localeCompare(b.empId, undefined, { numeric: true })); // Emp ID ke order me (INOVATE-2 se pehle INOVATE-12 nahi)
  }, [employees, branch, search]);

  const branchLabel = branch === 'ALL' ? 'Sabhi branch' : offices.find((o) => o.id === branch)?.name || '';

  const openDoc = async (empId: string, d: EmployeeDocument) => {
    setOpenError('');
    try {
      await openEmployeeDocumentApi(empId, d.id);
    } catch (e) {
      setOpenError(e instanceof Error ? e.message : 'File nahi khul paayi');
    }
  };

  const exportExcel = async () => {
    const header = ['No', 'Emp Name', 'Emp Id', 'Joining Date', 'Education', 'Bank Name', 'Account No', 'Mobile No', 'Documents', 'Branch'];
    const data = rows.map((e, i) => [
      i + 1, e.fullName, e.empId, fmtDMY(e.joiningDate || ''), educationFull(e), e.bankName || '', e.bankAccount || '', e.phone || '',
      (docsByEmp.get(e.id) || []).map(docName).join(', '), officeName(e),
    ]);
    const tag = branch === 'ALL' ? 'All' : branchLabel.replace(/[^A-Za-z0-9]+/g, '_').slice(0, 30);
    await downloadXLSX(`Employee_Details_${tag}_${new Date().toISOString().slice(0, 10)}.xlsx`, 'Employees', header, data);
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 p-4 border-b border-slate-200">
        <div className="mr-auto">
          <h3 className="text-sm font-extrabold text-slate-900">All Employee Details</h3>
          <p className="text-[11px] text-slate-500">{rows.length} employee{branch !== 'ALL' ? ` · ${branchLabel}` : ''} · naam par click karo to poori detail khulegi</p>
        </div>
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
          <Building2 className="w-3.5 h-3.5" /> Branch
          <select value={branch} onChange={(e) => setBranch(e.target.value)} className={selectCls}>
            <option value="ALL">Sabhi branch</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>{o.name}</option>
            ))}
          </select>
        </label>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Naam, ID ya mobile…" className={`${selectCls} pl-8 w-48`} />
        </div>
        <button onClick={exportExcel} disabled={rows.length === 0} className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50">
          <Download className="w-3.5 h-3.5" /> Download Excel
        </button>
        <button onClick={onClose} className="flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold">
          <X className="w-3.5 h-3.5" /> Band karo
        </button>
      </div>

      {(docsError || openError) && (
        <div className="flex items-center gap-2 text-[11px] text-amber-800 bg-amber-50 border-b border-amber-200 px-4 py-2">
          <AlertCircle className="w-4 h-4 shrink-0" /> {openError || `Documents ki list nahi aayi (${docsError}). Baaki jaankari neeche hai.`}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-xs min-w-[980px]">
          <thead>
            <tr className="bg-slate-50 text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-slate-200">
              {['No', 'Emp Name', 'Emp Id', 'Joining Date', 'Education', 'Bank Name', 'Account No', 'Mobile No', 'Documents'].map((h) => (
                <th key={h} className="px-3 py-2.5 font-bold whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={9} className="text-center text-slate-400 py-10">Koi employee nahi mila</td></tr>
            )}
            {rows.map((e, i) => {
              const edu = educationShort(e);
              const eDocs = docsByEmp.get(e.id) || [];
              return (
                <tr key={e.id} className={`border-b border-slate-100 hover:bg-slate-50 ${e.status === 'INACTIVE' ? 'opacity-60' : ''}`}>
                  <td className="px-3 py-2.5 text-slate-500">{i + 1}</td>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => onOpenEmployee(e)} className="flex items-center gap-2 text-left group">
                      <Avatar src={e.avatar} name={e.fullName} className="w-8 h-8 rounded-full object-cover border border-slate-300" />
                      <span>
                        <span className="block font-semibold text-slate-900 group-hover:text-indigo-700">{e.fullName}</span>
                        <span className="block text-[10px] text-slate-400">{officeName(e)}{e.status === 'INACTIVE' ? ' · Inactive' : ''}</span>
                      </span>
                    </button>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">{e.empId}</td>
                  <td className="px-3 py-2.5 whitespace-nowrap text-slate-700">{fmtDMY(e.joiningDate || '') || '—'}</td>
                  <td className="px-3 py-2.5 text-slate-700" title={educationFull(e)}>{edu || '—'}</td>
                  <td className="px-3 py-2.5 text-slate-700">{e.bankName || '—'}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">{e.bankAccount || '—'}</td>
                  <td className="px-3 py-2.5 font-mono text-slate-700 whitespace-nowrap">{e.phone || '—'}</td>
                  <td className="px-3 py-2.5">
                    {!docs && !docsError ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-300" />
                    ) : eDocs.length === 0 ? (
                      <span className="text-slate-300">—</span>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {eDocs.map((d) => (
                          <button key={d.id} type="button" onClick={() => openDoc(e.id, d)} title={`${d.fileName} — kholne ke liye click karo`} className="flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-100 text-[10px] font-semibold">
                            <FileText className="w-3 h-3" /> {docName(d)}
                          </button>
                        ))}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
