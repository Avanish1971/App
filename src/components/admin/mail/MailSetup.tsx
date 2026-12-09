import { useState } from 'react';
import { Mail, Loader2, CheckCircle2, AlertTriangle, ChevronDown, Trash2 } from 'lucide-react';
import type { MailAccountInfo } from '../../../lib/mailTypes';
import { saveMailAccountApi, deleteMailAccountApi } from '../../../lib/api';
import { MAIL_PRESETS } from './mailUtils';

interface Props {
  account: MailAccountInfo | null; // null = abhi koi account nahi
  defaultName: string;
  defaultEmail?: string; // jaise employee ka apna email (pehle se bhara dikhe)
  onSaved: (a: MailAccountInfo) => void;
  onDisconnected?: () => void;
  onCancel?: () => void;
}

const inputCls =
  'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-indigo-500';
const labelCls = 'block text-[11px] font-semibold text-slate-600 mb-1';

export function MailSetup({ account, defaultName, defaultEmail, onSaved, onDisconnected, onCancel }: Props) {
  const configured = Boolean(account?.configured);
  const guess = () => {
    if (!account?.configured) return 'gmail';
    const p = MAIL_PRESETS.find((x) => x.imapHost === account.imapHost && x.smtpHost === account.smtpHost);
    return p ? p.id : 'custom';
  };
  const [presetId, setPresetId] = useState(guess());
  const preset = MAIL_PRESETS.find((p) => p.id === presetId) || MAIL_PRESETS[0];
  const [email, setEmail] = useState(account?.email || defaultEmail || '');
  const [displayName, setDisplayName] = useState(account?.displayName || defaultName);
  const [password, setPassword] = useState('');
  const [signature, setSignature] = useState(account?.signature || '');
  const [imapHost, setImapHost] = useState(account?.imapHost || preset.imapHost);
  const [imapPort, setImapPort] = useState(account?.imapPort || preset.imapPort);
  const [imapSecure, setImapSecure] = useState(account ? account.imapSecure : preset.imapSecure);
  const [smtpHost, setSmtpHost] = useState(account?.smtpHost || preset.smtpHost);
  const [smtpPort, setSmtpPort] = useState(account?.smtpPort || preset.smtpPort);
  const [smtpSecure, setSmtpSecure] = useState(account ? account.smtpSecure : preset.smtpSecure);
  const [advanced, setAdvanced] = useState(presetId === 'custom');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pickPreset = (id: string) => {
    const p = MAIL_PRESETS.find((x) => x.id === id)!;
    setPresetId(id);
    setImapHost(p.imapHost);
    setImapPort(p.imapPort);
    setImapSecure(p.imapSecure);
    setSmtpHost(p.smtpHost);
    setSmtpPort(p.smtpPort);
    setSmtpSecure(p.smtpSecure);
    setAdvanced(id === 'custom');
  };

  const save = async () => {
    setError('');
    if (!email.trim()) return setError('Email address likho');
    if (!password && !account?.hasPassword) return setError('Password (ya App Password) likho');
    if (!imapHost.trim() || !smtpHost.trim()) return setError('IMAP aur SMTP server ka address likho');
    setBusy(true);
    try {
      const saved = await saveMailAccountApi({
        email: email.trim(),
        displayName: displayName.trim(),
        password,
        imapHost: imapHost.trim(),
        imapPort: Number(imapPort),
        imapSecure,
        smtpHost: smtpHost.trim(),
        smtpPort: Number(smtpPort),
        smtpSecure,
        signature,
      });
      onSaved(saved);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Account save nahi hua');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!window.confirm('Mail account hata dein? Portal se inbox band ho jayega (aapki asli mail safe rehti hai).')) return;
    setBusy(true);
    try {
      await deleteMailAccountApi();
      onDisconnected?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Account hata nahi paaye');
      setBusy(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-6 py-5 border-b border-slate-200 bg-indigo-50/60 flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
          <Mail className="w-5 h-5" />
        </div>
        <div>
          <h3 className="font-extrabold text-slate-900">{configured ? 'Aapka mail account' : 'Apne email se login karo'}</h3>
          <p className="text-xs text-slate-500">Apna khud ka email connect karo. Inbox aur mail bhejna aapke apne email se hoga, aur sirf aapko dikhega. Phir Gmail kholne ki zaroorat nahi.</p>
        </div>
      </div>

      <div className="p-6 space-y-4">
        <div>
          <label className={labelCls}>Email provider</label>
          <select value={presetId} onChange={(e) => pickPreset(e.target.value)} className={inputCls}>
            {MAIL_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <div className="mt-2 text-[11px] text-slate-600 bg-amber-50 border border-amber-200 rounded-xl p-2.5">{preset.help}</div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelCls}>Email address</label>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="hr@company.com" className={inputCls} autoComplete="off" />
          </div>
          <div>
            <label className={labelCls}>Bhejne wale ka naam</label>
            <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Jaise: Rajashi HR" className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Password / App Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={configured && account?.hasPassword ? '•••••••• (khali chhodo to purana rahega)' : 'App Password'}
              className={inputCls}
              autoComplete="new-password"
            />
            <div className="text-[10px] text-slate-500 mt-1">Password server par encrypt hokar save hota hai, kabhi screen par wapas nahi dikhta.</div>
          </div>
          <div className="sm:col-span-2">
            <label className={labelCls}>Signature (har mail ke neeche, optional)</label>
            <textarea value={signature} onChange={(e) => setSignature(e.target.value)} rows={3} placeholder={'HR Department\nCompany Name\n+91 98xxxxxx'} className={inputCls} />
          </div>
        </div>

        <button type="button" onClick={() => setAdvanced((v) => !v)} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-700">
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${advanced ? 'rotate-180' : ''}`} /> Server settings (advanced)
        </button>
        {advanced && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3">
            <div>
              <label className={labelCls}>IMAP server (inbox padhne ke liye)</label>
              <input value={imapHost} onChange={(e) => setImapHost(e.target.value)} className={inputCls} />
              <div className="flex gap-2 mt-2 items-center">
                <input type="number" value={imapPort} onChange={(e) => { setImapPort(Number(e.target.value)); setImapSecure(Number(e.target.value) === 993); }} className={`${inputCls} w-24`} />
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input type="checkbox" checked={imapSecure} onChange={(e) => setImapSecure(e.target.checked)} /> SSL
                </label>
              </div>
            </div>
            <div>
              <label className={labelCls}>SMTP server (mail bhejne ke liye)</label>
              <input value={smtpHost} onChange={(e) => setSmtpHost(e.target.value)} className={inputCls} />
              <div className="flex gap-2 mt-2 items-center">
                <input type="number" value={smtpPort} onChange={(e) => { setSmtpPort(Number(e.target.value)); setSmtpSecure(Number(e.target.value) === 465); }} className={`${inputCls} w-24`} />
                <label className="flex items-center gap-1.5 text-[11px] text-slate-600">
                  <input type="checkbox" checked={smtpSecure} onChange={(e) => setSmtpSecure(e.target.checked)} /> SSL
                </label>
              </div>
            </div>
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            onClick={save}
            disabled={busy}
            className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {busy ? 'Connect ho raha hai…' : configured ? 'Save karo' : 'Connect karo'}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100">
              Wapas
            </button>
          )}
          {configured && onDisconnected && (
            <button type="button" onClick={disconnect} disabled={busy} className="ml-auto flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-semibold text-rose-700 hover:bg-rose-50">
              <Trash2 className="w-3.5 h-3.5" /> Account hatao
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
