// ID Card: canvas par banta hai (preview aur PDF dono isi se, isliye bilkul same dikhte hain, Hindi naam bhi sahi aate hain).
// Card size: CR80 (54 x 85.6 mm, portrait), 300 DPI.
import { jsPDF } from 'jspdf';
const API_BASE = (import.meta as any).env?.VITE_API_URL || 'https://jasmine-edition-panning.ngrok-free.dev';

export const CARD_W_MM = 54;
export const CARD_H_MM = 85.6;
const PX_PER_MM = 300 / 25.4;
const FONT = "'Segoe UI', 'Noto Sans Devanagari', 'Mangal', Arial, sans-serif";

export interface IdCardData {
  companyName: string;
  name: string;
  designation: string;
  department: string;
  empId: string;
  office: string;
  officeAddress: string;
  phone: string;
  bloodGroup: string;
  dob: string; // DD/MM/YYYY
  emergency: string;
  address: string;
  joining: string; // DD/MM/YYYY
  validTill: string; // DD/MM/YYYY
  signatory: string;
  accent: string; // #rrggbb
}

export interface IdCardAssets {
  photo: HTMLImageElement | null;
  logo: HTMLImageElement | null;
}

// Photo / logo ko image banao (ngrok warning header ke saath, taaki canvas par dikhe)
export async function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null;
  try {
    let src = url;
    if (!url.startsWith('data:') && !url.startsWith('blob:')) {
      const full = url.startsWith('http') ? url : API_BASE + (url.startsWith('/') ? '' : '/') + url;
      const token = localStorage.getItem('geoattend_admin_token') || localStorage.getItem('token') || '';
      const res = await fetch(full, {
        headers: {
          'ngrok-skip-browser-warning': 'true',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (!res.ok) return null;
      src = URL.createObjectURL(await res.blob());
    }
    return await new Promise<HTMLImageElement | null>((resolve) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => resolve(null);
      el.src = src;
    });
  } catch {
    return null;
  }
}

const mm = (v: number) => v * PX_PER_MM;
const pt = (v: number) => v * (300 / 72); // font size (pt) -> px

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setFont(ctx: CanvasRenderingContext2D, sizePt: number, bold = false) {
  ctx.font = `${bold ? '700' : '400'} ${pt(sizePt)}px ${FONT}`;
}

// Text ko width me fit karo: pehle font chhota karte hain (min tak), phir bhi na aaye to ... laga dete hain
function fitText(ctx: CanvasRenderingContext2D, text: string, maxW: number, startPt: number, minPt: number, bold: boolean): string {
  let size = startPt;
  setFont(ctx, size, bold);
  while (ctx.measureText(text).width > maxW && size > minPt) {
    size -= 0.25;
    setFont(ctx, size, bold);
  }
  let t = text;
  while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -1);
  return t === text ? t : t.trimEnd() + '…';
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxW || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    let last = kept[maxLines - 1];
    while (ctx.measureText(last + '…').width > maxW && last.length > 1) last = last.slice(0, -1);
    kept[maxLines - 1] = last.trimEnd() + '…';
    return kept;
  }
  return lines;
}

function drawCover(ctx: CanvasRenderingContext2D, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale;
  const sh = h / scale;
  const sx = (img.width - sw) / 2;
  const sy = (img.height - sh) / 2;
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function newCanvas() {
  const c = document.createElement('canvas');
  c.width = Math.round(mm(CARD_W_MM));
  c.height = Math.round(mm(CARD_H_MM));
  const ctx = c.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.textBaseline = 'alphabetic';
  return { c, ctx };
}

function initials(name: string) {
  return (name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0).toUpperCase())
    .join('');
}

export function renderFront(d: IdCardData, a: IdCardAssets): HTMLCanvasElement {
  const { c, ctx } = newCanvas();
  const W = c.width;
  const cx = W / 2;
  const accent = d.accent || '#4338ca';

  // Upar ka header
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, mm(20));
  // Header ke neeche halka curve
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, mm(20));
  ctx.quadraticCurveTo(cx, mm(25), W, mm(20));
  ctx.closePath();
  ctx.fill();

  // Logo + company naam
  const hasLogo = Boolean(a.logo);
  if (hasLogo && a.logo) {
    const box = mm(11);
    const bx = mm(4);
    const by = mm(4.5);
    ctx.fillStyle = '#ffffff';
    roundRect(ctx, bx, by, box, box, mm(1.5));
    ctx.fill();
    const pad = mm(0.8);
    const iw = box - pad * 2;
    const scale = Math.min(iw / a.logo.width, iw / a.logo.height);
    const dw = a.logo.width * scale;
    const dh = a.logo.height * scale;
    ctx.drawImage(a.logo, bx + (box - dw) / 2, by + (box - dh) / 2, dw, dh);
  }
  ctx.fillStyle = '#ffffff';
  const nameX = hasLogo ? mm(17) : cx;
  const nameW = hasLogo ? W - mm(17) - mm(3) : W - mm(8);
  ctx.textAlign = hasLogo ? 'left' : 'center';
  setFont(ctx, 9, true);
  const company = d.companyName || 'Company';
  const lines = wrapLines(ctx, company, nameW, 2);
  const lineH = pt(9) * 1.15;
  const blockH = lines.length * lineH;
  let ty = mm(10) - blockH / 2 + pt(9) * 0.85;
  for (const ln of lines) {
    ctx.fillText(ln, nameX, ty);
    ty += lineH;
  }
  ctx.font = `400 ${pt(5.5)}px ${FONT}`;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillText('EMPLOYEE IDENTITY CARD', nameX, mm(17.3));

  // Photo
  const pw = mm(28);
  const ph = mm(34);
  const px = cx - pw / 2;
  const py = mm(23);
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, px - mm(0.9), py - mm(0.9), pw + mm(1.8), ph + mm(1.8), mm(2.4));
  ctx.fill();
  ctx.save();
  roundRect(ctx, px, py, pw, ph, mm(1.8));
  ctx.clip();
  if (a.photo) {
    drawCover(ctx, a.photo, px, py, pw, ph);
  } else {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = '#64748b';
    ctx.textAlign = 'center';
    setFont(ctx, 22, true);
    ctx.fillText(initials(d.name), cx, py + ph / 2 + pt(22) * 0.35);
  }
  ctx.restore();
  ctx.strokeStyle = accent;
  ctx.lineWidth = mm(0.5);
  roundRect(ctx, px - mm(0.9), py - mm(0.9), pw + mm(1.8), ph + mm(1.8), mm(2.4));
  ctx.stroke();

  // Naam, designation, department
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  const maxW = W - mm(6);
  ctx.fillText(fitText(ctx, d.name || '-', maxW, 12, 7.5, true), cx, mm(63.2));
  ctx.fillStyle = accent;
  ctx.fillText(fitText(ctx, d.designation || '', maxW, 8, 5.5, true), cx, mm(68.2));
  ctx.fillStyle = '#475569';
  ctx.fillText(fitText(ctx, d.department || '', maxW, 7, 5, false), cx, mm(72.4));

  // Neeche ID band
  ctx.fillStyle = accent;
  ctx.fillRect(0, mm(76), W, mm(9.6));
  ctx.fillStyle = '#ffffff';
  ctx.font = `400 ${pt(5)}px ${FONT}`;
  ctx.fillText('EMPLOYEE ID', cx, mm(79.4));
  ctx.fillText(fitText(ctx, d.empId || '-', maxW, 10, 6, true), cx, mm(83.6));
  return c;
}

export function renderBack(d: IdCardData, a: IdCardAssets): HTMLCanvasElement {
  const { c, ctx } = newCanvas();
  const W = c.width;
  const cx = W / 2;
  const accent = d.accent || '#4338ca';

  // Upar patli band
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, mm(9));
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  setFont(ctx, 7.5, true);
  ctx.fillText(fitText(ctx, d.companyName || 'Company', W - mm(6), 7.5, 5, true), cx, mm(5.9));

  // Details: label + value
  const rows: [string, string][] = [
    ['Blood Group', d.bloodGroup],
    ['DOB', d.dob],
    ['Mobile', d.phone],
    ['Emergency', d.emergency],
    ['Joining', d.joining],
    ['Valid Till', d.validTill],
  ];
  const left = mm(4.5);
  const labelW = mm(16);
  const valW = W - left - labelW - mm(3.5);
  let y = mm(14.5);
  ctx.textAlign = 'left';
  for (const [label, val] of rows) {
    if (!val) continue;
    ctx.fillStyle = '#64748b';
    setFont(ctx, 6, true);
    ctx.fillText(label, left, y);
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 6.5, false);
    ctx.fillText(fitText(ctx, val, valW, 6.5, 5, false), left + labelW, y);
    y += mm(4.3);
  }

  const block = (title: string, text: string, maxLines: number) => {
    if (!text) return;
    y += mm(1.2);
    ctx.fillStyle = accent;
    setFont(ctx, 6, true);
    ctx.fillText(title.toUpperCase(), left, y);
    y += mm(3.5);
    ctx.fillStyle = '#0f172a';
    setFont(ctx, 6.3, false);
    for (const ln of wrapLines(ctx, text, W - left * 2, maxLines)) {
      ctx.fillText(ln, left, y);
      y += mm(3.2);
    }
  };
  block('Address', d.address, 3);
  block(d.office ? `Office: ${d.office}` : 'Office', d.officeAddress, 3);

  // Signature
  const sigY = mm(72);
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = mm(0.2);
  ctx.beginPath();
  ctx.moveTo(W - mm(26), sigY);
  ctx.lineTo(W - mm(4.5), sigY);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  setFont(ctx, 5.8, true);
  ctx.fillText(fitText(ctx, d.signatory || 'Authorised Signatory', mm(23), 5.8, 4.5, true), W - mm(15.25), sigY + mm(3));
  ctx.fillStyle = '#64748b';
  ctx.font = `400 ${pt(4.8)}px ${FONT}`;
  ctx.fillText('Authorised Signatory', W - mm(15.25), sigY + mm(5.8));

  // Neeche band
  ctx.fillStyle = accent;
  ctx.fillRect(0, mm(79), W, mm(6.6));
  ctx.fillStyle = '#ffffff';
  ctx.font = `400 ${pt(5)}px ${FONT}`;
  ctx.fillText('Agar mile to kripya', cx, mm(82));
  ctx.fillText(fitText(ctx, `${d.companyName || 'company'} me wapas karein`, W - mm(5), 5, 3.8, false), cx, mm(84.5));
  return c;
}

export type IdCardPrintLayout = 'a4' | 'card';

// PDF: a4 = ek A4 page par front + back (asli size, kaat kar use karo); card = har side ek card-size page (card printer ke liye)
export function buildIdCardPdf(d: IdCardData, a: IdCardAssets, layout: IdCardPrintLayout): Blob {
  const front = renderFront(d, a).toDataURL('image/jpeg', 0.95);
  const back = renderBack(d, a).toDataURL('image/jpeg', 0.95);

  if (layout === 'card') {
    const pdf = new jsPDF({ unit: 'mm', format: [CARD_W_MM, CARD_H_MM], orientation: 'portrait' });
    pdf.addImage(front, 'JPEG', 0, 0, CARD_W_MM, CARD_H_MM);
    pdf.addPage([CARD_W_MM, CARD_H_MM], 'portrait');
    pdf.addImage(back, 'JPEG', 0, 0, CARD_W_MM, CARD_H_MM);
    return pdf.output('blob');
  }

  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const gap = 12;
  const x1 = (210 - (CARD_W_MM * 2 + gap)) / 2;
  const x2 = x1 + CARD_W_MM + gap;
  const y0 = 30;
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(11);
  pdf.setTextColor(30, 41, 59);
  pdf.text(`ID Card - ${d.empId || ''}`, 105, 16, { align: 'center' });
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(100, 116, 139);
  pdf.text('Asli size (54 x 85.6 mm). Print karte time "Actual size / 100%" chuno, phir dotted line par kaat lo.', 105, 22, { align: 'center' });
  pdf.addImage(front, 'JPEG', x1, y0, CARD_W_MM, CARD_H_MM);
  pdf.addImage(back, 'JPEG', x2, y0, CARD_W_MM, CARD_H_MM);
  pdf.setDrawColor(148, 163, 184);
  pdf.setLineWidth(0.2);
  pdf.setLineDashPattern([1.2, 1.2], 0);
  pdf.rect(x1, y0, CARD_W_MM, CARD_H_MM);
  pdf.rect(x2, y0, CARD_W_MM, CARD_H_MM);
  pdf.setLineDashPattern([], 0);
  pdf.setFontSize(8);
  pdf.text('FRONT', x1 + CARD_W_MM / 2, y0 + CARD_H_MM + 6, { align: 'center' });
  pdf.text('BACK', x2 + CARD_W_MM / 2, y0 + CARD_H_MM + 6, { align: 'center' });
  return pdf.output('blob');
}
