import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Send, Paperclip, Bold, Italic, Underline, List, ListOrdered, Link2, RemoveFormatting, Loader2, AlertTriangle, FileText, Minus } from 'lucide-react';
import type { MailAttachmentMeta, MailAccountInfo } from '../../../lib/mailTypes';
import { sendMailApi } from '../../../lib/api';
import { fmtSize, isEmail, readFileBase64 } from './mailUtils';

export interface MailContact {
  name: string;
  email: string;
}

export interface ComposeInit {
  title: string;
  to: string[];
  cc: string[];
  subject: string;
  bodyHtml: string; // pehle se likha (quote / signature wala hissa)
  inReplyTo?: string;
  references?: string[];
  replyTo?: { folder: string; uid: number };
  forward?: { folder: string; uid: number; attachments: MailAttachmentMeta[] };
}

interface Props {
  account: MailAccountInfo;
  init: ComposeInit;
  contacts: MailContact[];
  onClose: () => void;
  onSent: () => void;
}

const MAX_TOTAL = 20 * 1024 * 1024;

// To / Cc / Bcc: email chips + employees ke suggestions
function RecipientInput({ label, value, onChange, contacts, autoFocus }: { label: string; value: string[]; onChange: (v: string[]) => void; contacts: MailContact[]; autoFocus?: boolean }) {
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);

  const add = (raw: string) => {
    const parts = raw.split(/[;,\s]+/).map((s) => s.trim()).filter(Boolean);
    const next = [...value];
    for (const p of parts) if (isEmail(p) && !next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
    if (next.length !== value.length) onChange(next);
    const invalid = parts.filter((p) => !isEmail(p));
    setText(invalid.join(' '));
  };

  const q = text.trim().toLowerCase();
  const suggestions = useMemo(
    () =>
      q.length === 0
        ? []
        : contacts
            .filter((c) => !value.some((v) => v.toLowerCase() === c.email.toLowerCase()) && (c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q)))
            .slice(0, 6),
    [q, contacts, value]
  );

  return (
    <div className="relative flex items-start gap-2 border-b border-slate-200 px-4 py-1.5">
      <span className="text-xs text-slate-500 w-8 pt-2 shrink-0">{label}</span>
      <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
        {value.map((e) => (
          <span key={e} className="flex items-center gap-1 bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-full pl-2.5 pr-1 py-0.5 text-xs">
            {e}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== e))} className="p-0.5 rounded-full hover:bg-indigo-100" aria-label={`${e} hatao`}>
              <X className="w-3 h-3" />
            </button>
          </span>
        ))}
        <input
          value={text}
          autoFocus={autoFocus}
          onChange={(e) => {
            const v = e.target.value;
            if (/[,;]$/.test(v) || /\s$/.test(v)) add(v);
            else setText(v);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Tab') {
              if (text.trim()) {
                e.preventDefault();
                add(suggestions[0] && !isEmail(text) ? suggestions[0].email : text);
              }
            } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1));
          }}
          onPaste={(e) => {
            const t = e.clipboardData.getData('text');
            if (/[,;\s]/.test(t.trim())) {
              e.preventDefault();
              add(t);
            }
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (text.trim()) add(text);
          }}
          className="flex-1 min-w-[140px] py-1.5 text-sm text-slate-900 bg-transparent focus:outline-none"
          placeholder={value.length === 0 ? 'Email ya employee ka naam' : ''}
        />
      </div>
      {focused && suggestions.length > 0 && (
        <div className="absolute left-12 top-full z-20 mt-0.5 w-80 max-w-[85%] bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
          {suggestions.map((c) => (
            <button
              key={c.email}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                add(c.email);
              }}
              className="w-full text-left px-3 py-2 hover:bg-indigo-50"
            >
              <div className="text-xs font-semibold text-slate-900">{c.name}</div>
              <div className="text-[11px] text-slate-500">{c.email}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Att {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  base64: string;
}

export function MailCompose({ account, init, contacts, onClose, onSent }: Props) {
  const [to, setTo] = useState<string[]>(init.to);
  const [cc, setCc] = useState<string[]>(init.cc);
  const [bcc, setBcc] = useState<string[]>([]);
  const [showCc, setShowCc] = useState(init.cc.length > 0);
  const [showBcc, setShowBcc] = useState(false);
  const [subject, setSubject] = useState(init.subject);
  const [atts, setAtts] = useState<Att[]>([]);
  const [fwd, setFwd] = useState<MailAttachmentMeta[]>(init.forward?.attachments || []);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [minimized, setMinimized] = useState(false);
  const [dragging, setDragging] = useState(false);
  const editorRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editorRef.current) editorRef.current.innerHTML = init.bodyHtml;
    // Reply me cursor mail ke upar (body me), nayi mail / forward me "To" me
    if (init.to.length > 0) editorRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const totalSize = atts.reduce((s, a) => s + a.size, 0) + fwd.reduce((s, a) => s + a.size, 0);

  const addFiles = async (files: FileList | File[]) => {
    setError('');
    const list = Array.from(files);
    let size = totalSize;
    const added: Att[] = [];
    for (const f of list) {
      if (size + f.size > MAX_TOTAL) {
        setError('Attachments ka total size 20 MB se kam hona chahiye');
        break;
      }
      try {
        added.push({ id: `${f.name}-${f.size}-${Math.random().toString(36).slice(2, 7)}`, filename: f.name, contentType: f.type || 'application/octet-stream', size: f.size, base64: await readFileBase64(f) });
        size += f.size;
      } catch (e) {
        setError(e instanceof Error ? e.message : 'File padh nahi paaye');
      }
    }
    if (added.length) setAtts((a) => [...a, ...added]);
  };

  const cmd = (command: string, value?: string) => {
    editorRef.current?.focus();
    document.execCommand(command, false, value);
  };
  const tool = (command: string, title: string, Icon: typeof Bold, value?: string) => (
    <button type="button" title={title} onMouseDown={(e) => e.preventDefault()} onClick={() => cmd(command, value)} className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100">
      <Icon className="w-4 h-4" />
    </button>
  );

  const send = async () => {
    setError('');
    const html = editorRef.current?.innerHTML || '';
    const hasBody = (editorRef.current?.innerText || '').trim().length > 0;
    if (to.length + cc.length + bcc.length === 0) return setError('Kam se kam ek email address (To) daalo');
    if (!subject.trim() && !window.confirm('Subject khali hai. Phir bhi bhejein?')) return;
    if (!hasBody && atts.length === 0 && fwd.length === 0 && !subject.trim()) return setError('Mail khali hai');
    setSending(true);
    try {
      await sendMailApi({
        to, cc, bcc, subject: subject.trim(), html,
        attachments: atts.map((a) => ({ filename: a.filename, contentType: a.contentType, base64: a.base64 })),
        inReplyTo: init.inReplyTo,
        references: init.references,
        replyTo: init.replyTo,
        forward: init.forward ? { folder: init.forward.folder, uid: init.forward.uid, attachmentIndexes: fwd.map((f) => f.index) } : undefined,
      });
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Mail nahi ja paayi');
      setSending(false);
    }
  };

  const close = () => {
    const dirty = (editorRef.current?.innerText || '').trim().length > 0 || atts.length > 0;
    if (dirty && !window.confirm('Ye mail abhi bheji nahi gayi. Band karne par hat jayegi. Band karein?')) return;
    onClose();
  };

  if (minimized) {
    return (
      <div className="fixed bottom-0 right-4 sm:right-8 z-50 w-72 bg-slate-800 text-white rounded-t-xl shadow-2xl">
        <div className="flex items-center justify-between px-4 py-2.5 cursor-pointer" onClick={() => setMinimized(false)}>
          <span className="text-xs font-semibold truncate">{subject.trim() || init.title}</span>
          <button type="button" onClick={(e) => { e.stopPropagation(); close(); }} className="p-1 hover:bg-slate-700 rounded"><X className="w-4 h-4" /></button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/40 backdrop-blur-sm p-0 sm:p-4">
      <div
        className={`relative bg-white w-full sm:max-w-3xl h-[92vh] sm:h-[80vh] sm:rounded-2xl rounded-t-2xl shadow-2xl flex flex-col overflow-hidden ${dragging ? 'ring-4 ring-indigo-300' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files); }}
      >
        <div className="flex items-center justify-between px-4 py-3 bg-slate-800 text-white">
          <span className="text-sm font-semibold">{init.title}</span>
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => setMinimized(true)} className="p-1.5 hover:bg-slate-700 rounded" title="Chhota karo"><Minus className="w-4 h-4" /></button>
            <button type="button" onClick={close} className="p-1.5 hover:bg-slate-700 rounded" title="Band karo"><X className="w-4 h-4" /></button>
          </div>
        </div>

        <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-2 text-xs text-slate-500">
          <span className="w-8 shrink-0">From</span>
          <span className="text-slate-800">{account.displayName ? `${account.displayName} <${account.email}>` : account.email}</span>
        </div>
        <div className="relative">
          <RecipientInput label="To" value={to} onChange={setTo} contacts={contacts} autoFocus={to.length === 0} />
          <div className="absolute right-4 top-2 flex gap-2 text-[11px] font-semibold text-indigo-700">
            {!showCc && <button type="button" onClick={() => setShowCc(true)}>Cc</button>}
            {!showBcc && <button type="button" onClick={() => setShowBcc(true)}>Bcc</button>}
          </div>
        </div>
        {showCc && <RecipientInput label="Cc" value={cc} onChange={setCc} contacts={contacts} />}
        {showBcc && <RecipientInput label="Bcc" value={bcc} onChange={setBcc} contacts={contacts} />}
        <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Subject" className="px-4 py-2.5 text-sm font-medium text-slate-900 border-b border-slate-200 focus:outline-none" />

        <div className="flex items-center gap-0.5 px-3 py-1 border-b border-slate-200 bg-slate-50">
          {tool('bold', 'Bold', Bold)}
          {tool('italic', 'Italic', Italic)}
          {tool('underline', 'Underline', Underline)}
          <span className="w-px h-5 bg-slate-300 mx-1" />
          {tool('insertUnorderedList', 'Bullets', List)}
          {tool('insertOrderedList', 'Numbering', ListOrdered)}
          <button
            type="button"
            title="Link"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const url = window.prompt('Link ka address (https://...)');
              if (url && /^(https?:\/\/|mailto:)/i.test(url.trim())) cmd('createLink', url.trim());
            }}
            className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100"
          >
            <Link2 className="w-4 h-4" />
          </button>
          {tool('removeFormat', 'Formatting hatao', RemoveFormatting)}
        </div>

        <div ref={editorRef} contentEditable suppressContentEditableWarning className="flex-1 overflow-y-auto px-4 py-3 text-sm text-slate-900 focus:outline-none [&_a]:text-indigo-700 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:list-decimal [&_ol]:pl-6" />

        {(atts.length > 0 || fwd.length > 0) && (
          <div className="flex flex-wrap gap-2 px-4 py-2 border-t border-slate-200 bg-slate-50 max-h-28 overflow-y-auto">
            {fwd.map((f) => (
              <span key={`f${f.index}`} className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg pl-2 pr-1 py-1 text-xs text-slate-700">
                <FileText className="w-3.5 h-3.5 text-slate-500" /> {f.filename} <span className="text-slate-400">{fmtSize(f.size)}</span>
                <button type="button" onClick={() => setFwd(fwd.filter((x) => x.index !== f.index))} className="p-0.5 hover:bg-slate-100 rounded"><X className="w-3 h-3" /></button>
              </span>
            ))}
            {atts.map((a) => (
              <span key={a.id} className="flex items-center gap-1.5 bg-white border border-slate-300 rounded-lg pl-2 pr-1 py-1 text-xs text-slate-700">
                <Paperclip className="w-3.5 h-3.5 text-slate-500" /> {a.filename} <span className="text-slate-400">{fmtSize(a.size)}</span>
                <button type="button" onClick={() => setAtts(atts.filter((x) => x.id !== a.id))} className="p-0.5 hover:bg-slate-100 rounded"><X className="w-3 h-3" /></button>
              </span>
            ))}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border-t border-rose-200 px-4 py-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{error}</span>
          </div>
        )}

        <div className="flex items-center gap-2 px-4 py-3 border-t border-slate-200">
          <button type="button" onClick={send} disabled={sending} className="flex items-center gap-1.5 px-5 py-2 rounded-full bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold disabled:opacity-60">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            {sending ? 'Bhej raha hai…' : 'Send'}
          </button>
          <input ref={fileRef} type="file" multiple className="hidden" onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ''; }} />
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold text-slate-700 hover:bg-slate-100" title="File jodo">
            <Paperclip className="w-4 h-4" /> Attach
          </button>
          <span className="text-[11px] text-slate-400 ml-auto">{totalSize > 0 ? `${fmtSize(totalSize)} / 20 MB` : 'Files yahan kheench kar bhi daal sakte ho'}</span>
        </div>
      </div>
    </div>
  );
}
