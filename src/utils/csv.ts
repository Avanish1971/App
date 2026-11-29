// CSV file banao aur laptop me download karo (Excel me seedha khulti hai, Hindi naam bhi sahi dikhte hain)
import { saveBlobToDevice } from '../lib/saveFile';

function cell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Comma, quote ya new line ho to quotes me band karo
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function downloadCSV(fileName: string, header: string[], rows: (string | number | null | undefined)[][]) {
  const lines = [header, ...rows].map((r) => r.map(cell).join(','));
  // \uFEFF (BOM) = Excel ko batata hai ki file UTF-8 hai
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  await saveBlobToDevice(blob, fileName);
}
