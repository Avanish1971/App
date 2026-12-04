import type { MailAddress } from '../../../lib/mailTypes';

export const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const addrLabel = (a?: MailAddress) => (a ? a.name?.trim() || a.address : 'Unknown');
export const addrFull = (a: MailAddress) => (a.name?.trim() ? `${a.name} <${a.address}>` : a.address);

export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// Inbox list ki date: aaj ki mail ka time, is saal ki ka "4 Dec", purani ka dd/mm/yy
export function fmtListDate(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export const fmtFullDate = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

const COLORS = ['#4f46e5', '#0891b2', '#059669', '#d97706', '#db2777', '#7c3aed', '#dc2626', '#0d9488'];
export function avatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
}
export const avatarLetter = (a?: MailAddress) => (addrLabel(a).replace(/[^\p{L}\p{N}]/gu, '').charAt(0) || '?').toUpperCase();

export const isEmail = (s: string) => /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/.test(s.trim());

export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error(`${file.name} padh nahi paaye`));
    r.readAsDataURL(file);
  });
}

export interface MailPreset {
  id: string;
  label: string;
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  help: string;
}

export const MAIL_PRESETS: MailPreset[] = [
  {
    id: 'gmail', label: 'Gmail / Google Workspace', imapHost: 'imap.gmail.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.gmail.com', smtpPort: 465, smtpSecure: true,
    help: 'Gmail me normal password nahi chalta. Google Account > Security me "2-Step Verification" ON karo, phir "App passwords" me ek 16 akshar ka App Password banao aur wahi yahan daalo.',
  },
  {
    id: 'outlook', label: 'Outlook / Microsoft 365', imapHost: 'outlook.office365.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.office365.com', smtpPort: 587, smtpSecure: false,
    help: 'Microsoft 365 me IMAP aur "Authenticated SMTP" admin ko ON karna padta hai. Do-step verification ho to App Password banao.',
  },
  {
    id: 'zoho', label: 'Zoho Mail (India)', imapHost: 'imappro.zoho.in', imapPort: 993, imapSecure: true, smtpHost: 'smtppro.zoho.in', smtpPort: 465, smtpSecure: true,
    help: 'Zoho me Settings > Mail Accounts > IMAP Access ON karo. Do-step verification ho to App Password banao.',
  },
  {
    id: 'yahoo', label: 'Yahoo Mail', imapHost: 'imap.mail.yahoo.com', imapPort: 993, imapSecure: true, smtpHost: 'smtp.mail.yahoo.com', smtpPort: 465, smtpSecure: true,
    help: 'Yahoo Account Security me "Generate app password" se App Password banao.',
  },
  {
    id: 'custom', label: 'Apna domain / Hosting (cPanel etc.)', imapHost: '', imapPort: 993, imapSecure: true, smtpHost: '', smtpPort: 465, smtpSecure: true,
    help: 'Hosting company se IMAP aur SMTP server ka address pucho (aam taur par mail.apnadomain.com). Password wahi jo is email ka hai.',
  },
];
