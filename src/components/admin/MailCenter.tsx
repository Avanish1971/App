import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Inbox, Star, Send, FileText, OctagonAlert, Trash2, Archive, Mail, Tag, Pencil, RefreshCw, Search, X, ChevronLeft, ChevronRight,
  Reply, ReplyAll, Forward, Paperclip, Download, Settings, Loader2, MailOpen, MailX, ArrowLeft, ImageIcon, Check,
} from 'lucide-react';
import type { Employee } from '../../types';
import type { MailAccountInfo, MailDetail, MailFolder, MailListItem, MailListResponse } from '../../lib/mailTypes';
import {
  getMailAccountApi, getMailFoldersApi, getMailMessagesApi, getMailMessageApi, setMailFlagsApi, deleteMailApi, downloadMailAttachmentApi,
} from '../../lib/api';
import { saveBlobToDevice } from '../../lib/saveFile';
import { useCompany } from '../../lib/useCompany';
import { useAccess } from '../../lib/access';
import { MailSetup } from './mail/MailSetup';
import { MailCompose, ComposeInit, MailContact } from './mail/MailCompose';
import { MailBody } from './mail/MailBody';
import { addrFull, addrLabel, avatarColor, avatarLetter, escapeHtml, fmtFullDate, fmtListDate, fmtSize } from './mail/mailUtils';

const ICONS: Record<string, typeof Inbox> = {
  '\\Inbox': Inbox, '\\Flagged': Star, '\\Sent': Send, '\\Drafts': FileText, '\\Junk': OctagonAlert, '\\Trash': Trash2, '\\Archive': Archive, '\\All': Mail, '\\Important': Tag,
};
const folderIcon = (f: MailFolder) => ICONS[f.specialUse] || Tag;
const errMsg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

export function MailCenter({ employees }: { employees: Employee[] }) {
  const company = useCompany();
  const { access, can } = useAccess();
  const canSend = can('mail', 'edit'); // view-only ko sirf padhna: compose / reply / delete / star nahi
  // Har insaan apna khud ka email connect karta hai. Staff ho to uske employee record ka naam / email pehle se bhara dikhe.
  const myEmployee = access.role === 'staff' ? employees.find((e) => e.id === access.employeeId) : undefined;
  const [account, setAccount] = useState<MailAccountInfo | null>(null);
  const [accountLoading, setAccountLoading] = useState(true);
  const [accountError, setAccountError] = useState('');
  const [showSetup, setShowSetup] = useState(false);

  const [folders, setFolders] = useState<MailFolder[]>([]);
  const [folder, setFolder] = useState('INBOX');
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [query, setQuery] = useState('');
  const [list, setList] = useState<MailListResponse | null>(null);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState('');

  const [openUid, setOpenUid] = useState<number | null>(null);
  const [detail, setDetail] = useState<MailDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [showImages, setShowImages] = useState(false);
  const [downloading, setDownloading] = useState<number | null>(null);

  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [toast, setToast] = useState('');
  const listReq = useRef(0);
  const detailReq = useRef(0);
  const toastTimer = useRef<number | undefined>(undefined);

  const flash = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3500);
  };

  const contacts: MailContact[] = useMemo(
    () => employees.filter((e) => e.email && e.email.includes('@')).map((e) => ({ name: e.fullName, email: e.email })),
    [employees]
  );

  const currentFolder = folders.find((f) => f.path === folder);
  const isSentLike = currentFolder?.specialUse === '\\Sent' || currentFolder?.specialUse === '\\Drafts';
  const isTrash = currentFolder?.specialUse === '\\Trash';

  // ---- Account ----
  const loadAccount = useCallback(() => {
    setAccountLoading(true);
    setAccountError('');
    getMailAccountApi()
      .then(setAccount)
      .catch((e) => setAccountError(errMsg(e, 'Mail account ki jaankari nahi mili')))
      .finally(() => setAccountLoading(false));
  }, []);
  useEffect(loadAccount, [loadAccount]);
  const connected = Boolean(account?.configured);

  // ---- Folders + list ----
  const loadFolders = useCallback(() => {
    getMailFoldersApi().then(setFolders).catch(() => { /* list wali error already dikhti hai */ });
  }, []);

  const loadList = useCallback(
    async (silent = false) => {
      const id = ++listReq.current;
      if (!silent) setListLoading(true);
      setListError('');
      try {
        const r = await getMailMessagesApi(folder, page, query);
        if (id === listReq.current) setList(r);
      } catch (e) {
        if (id === listReq.current) setListError(errMsg(e, 'Inbox load nahi hua'));
      } finally {
        if (id === listReq.current) setListLoading(false);
      }
    },
    [folder, page, query]
  );

  useEffect(() => {
    if (connected) loadFolders();
  }, [connected, loadFolders]);
  useEffect(() => {
    if (connected) loadList();
  }, [connected, loadList]);

  // Nayi mail ke liye har minute chupke se refresh
  useEffect(() => {
    if (!connected) return;
    const t = window.setInterval(() => {
      if (document.hidden || compose || page !== 1 || query) return;
      loadList(true);
      loadFolders();
    }, 60000);
    return () => window.clearInterval(t);
  }, [connected, compose, page, query, loadList, loadFolders]);

  const goFolder = (path: string) => {
    setFolder(path);
    setPage(1);
    setQuery('');
    setSearchInput('');
    setOpenUid(null);
    setDetail(null);
    setList(null);
  };

  const bumpUnseen = (delta: number) =>
    setFolders((fs) => fs.map((f) => (f.path === folder ? { ...f, unseen: Math.max(0, f.unseen + delta) } : f)));
  const patchItem = (uid: number, patch: Partial<MailListItem>) =>
    setList((l) => (l ? { ...l, items: l.items.map((i) => (i.uid === uid ? { ...i, ...patch } : i)) } : l));

  // ---- Open a mail ----
  const openMail = async (item: MailListItem) => {
    const id = ++detailReq.current;
    setOpenUid(item.uid);
    setDetail(null);
    setDetailError('');
    setShowImages(false);
    setDetailLoading(true);
    if (!item.seen) {
      patchItem(item.uid, { seen: true });
      bumpUnseen(-1);
    }
    try {
      const d = await getMailMessageApi(folder, item.uid);
      if (id === detailReq.current) setDetail(d);
    } catch (e) {
      if (id === detailReq.current) setDetailError(errMsg(e, 'Mail khul nahi paayi'));
    } finally {
      if (id === detailReq.current) setDetailLoading(false);
    }
  };

  const closeReader = () => {
    detailReq.current++;
    setOpenUid(null);
    setDetail(null);
  };

  const toggleStar = async (uid: number, current: boolean) => {
    patchItem(uid, { flagged: !current });
    setDetail((d) => (d && d.uid === uid ? { ...d, flagged: !current } : d));
    try {
      await setMailFlagsApi(folder, uid, { flagged: !current });
    } catch (e) {
      patchItem(uid, { flagged: current });
      setDetail((d) => (d && d.uid === uid ? { ...d, flagged: current } : d));
      flash(errMsg(e, 'Star nahi lag paaya'));
    }
  };

  const markUnread = async () => {
    if (!detail) return;
    const uid = detail.uid;
    try {
      await setMailFlagsApi(folder, uid, { seen: false });
      patchItem(uid, { seen: false });
      bumpUnseen(1);
      closeReader();
    } catch (e) {
      flash(errMsg(e, 'Unread nahi ho paayi'));
    }
  };

  const removeMail = async () => {
    if (!detail) return;
    if (isTrash && !window.confirm('Ye mail hamesha ke liye delete ho jayegi. Pakka?')) return;
    const uid = detail.uid;
    try {
      await deleteMailApi(folder, uid);
      setList((l) => (l ? { ...l, total: Math.max(0, l.total - 1), items: l.items.filter((i) => i.uid !== uid) } : l));
      closeReader();
      flash(isTrash ? 'Mail delete ho gayi' : 'Mail Trash me bhej di');
      loadFolders();
    } catch (e) {
      flash(errMsg(e, 'Mail delete nahi hui'));
    }
  };

  const downloadAtt = async (index: number, filename: string) => {
    if (!detail) return;
    setDownloading(index);
    try {
      const blob = await downloadMailAttachmentApi(folder, detail.uid, index);
      await saveBlobToDevice(blob, filename);
    } catch (e) {
      flash(errMsg(e, 'Download nahi hui'));
    } finally {
      setDownloading(null);
    }
  };

  // ---- Compose / Reply / Forward ----
  const own = (account?.email || '').toLowerCase();
  const dedupe = (arr: string[]) => arr.filter((e, i) => e && arr.findIndex((x) => x.toLowerCase() === e.toLowerCase()) === i);
  const quoteBlock = (d: MailDetail, head: string) =>
    `<br><br><div style="color:#64748b;font-size:12px">${escapeHtml(head)}</div><blockquote style="margin:6px 0 0 4px;padding-left:12px;border-left:3px solid #cbd5e1;color:#475569">${escapeHtml(d.text || '').replace(/\n/g, '<br>')}</blockquote>`;

  const startReply = (all: boolean) => {
    if (!detail) return;
    const d = detail;
    const sender = (d.replyTo || d.from)?.address || '';
    const to = all ? dedupe([sender, ...d.to.map((a) => a.address)].filter((e) => e.toLowerCase() !== own || e === sender)) : [sender];
    const cc = all ? dedupe(d.cc.map((a) => a.address)).filter((e) => e.toLowerCase() !== own && !to.some((t) => t.toLowerCase() === e.toLowerCase())) : [];
    setCompose({
      title: all ? 'Reply all' : 'Reply',
      to: to.filter((e) => e.toLowerCase() !== own || to.length === 1),
      cc,
      subject: /^re:/i.test(d.subject) ? d.subject : `Re: ${d.subject}`,
      bodyHtml: quoteBlock(d, `${fmtFullDate(d.date)} ko ${d.from ? addrFull(d.from) : 'sender'} ne likha:`),
      inReplyTo: d.messageId || undefined,
      references: [...d.references, ...(d.messageId ? [d.messageId] : [])],
      replyTo: { folder, uid: d.uid },
    });
  };

  const startForward = () => {
    if (!detail) return;
    const d = detail;
    const head = `---------- Forwarded message ----------\nFrom: ${d.from ? addrFull(d.from) : ''}\nDate: ${fmtFullDate(d.date)}\nSubject: ${d.subject}\nTo: ${d.to.map(addrFull).join(', ')}`;
    setCompose({
      title: 'Forward',
      to: [],
      cc: [],
      subject: /^fwd?:/i.test(d.subject) ? d.subject : `Fwd: ${d.subject}`,
      bodyHtml: `<br><br><div style="color:#64748b;font-size:12px">${escapeHtml(head).replace(/\n/g, '<br>')}</div><br>${escapeHtml(d.text || '').replace(/\n/g, '<br>')}`,
      forward: { folder, uid: d.uid, attachments: d.attachments },
    });
  };

  const newMail = () => setCompose({ title: 'New Message', to: [], cc: [], subject: '', bodyHtml: '' });

  // ---------- Screens ----------
  if (accountLoading) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 text-sm gap-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Email load ho raha hai…
      </div>
    );
  }
  if (accountError) {
    return (
      <div className="max-w-xl mx-auto bg-white border border-rose-200 rounded-2xl p-6 text-center space-y-3">
        <div className="text-sm text-rose-700">{accountError}</div>
        <button onClick={loadAccount} className="px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold">Phir koshish karo</button>
      </div>
    );
  }
  // Suraksha: staff ko kabhi owner (admin) ka mailbox nahi dikhna chahiye. Server purana ho to rok do.
  if (access.role === 'staff' && account && account.scope !== 'personal') {
    return (
      <div className="max-w-xl mx-auto bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-2">
        <Mail className="w-10 h-10 mx-auto text-rose-300" />
        <div className="text-sm font-bold text-slate-900">Server ka naya code abhi lagu nahi hai</div>
        <div className="text-xs text-slate-500">
          Aapka khud ka email connect karne ke liye server ki files (<span className="font-mono">routes/mail.js</span>, <span className="font-mono">server.js</span>) naye wali lagakar server restart karna hoga. Tab tak company ka mailbox aapko nahi dikhaya ja raha.
        </div>
      </div>
    );
  }

  if (!connected || showSetup) {
    return (
      <MailSetup
        account={account}
        defaultName={myEmployee?.fullName || (access.role === 'staff' ? access.name : company.name) || ''}
        defaultEmail={myEmployee?.email || ''}
        onSaved={(a) => {
          setAccount(a);
          setShowSetup(false);
          setList(null);
          setFolders([]);
          flash('Mail account connect ho gaya');
        }}
        onDisconnected={() => {
          setAccount({ ...(account as MailAccountInfo), configured: false, hasPassword: false });
          setShowSetup(false);
          setList(null);
          setFolders([]);
          closeReader();
        }}
        onCancel={connected ? () => setShowSetup(false) : undefined}
      />
    );
  }

  const total = list?.total || 0;
  const pageSize = list?.pageSize || 25;
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  const FolderButton = ({ f, compact }: { f: MailFolder; compact?: boolean }) => {
    const Icon = folderIcon(f);
    const active = f.path === folder;
    return (
      <button
        type="button"
        onClick={() => goFolder(f.path)}
        className={
          compact
            ? `shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border ${active ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200'}`
            : `w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold text-left transition-colors ${active ? 'bg-indigo-100 text-indigo-800' : 'text-slate-600 hover:bg-slate-100'}`
        }
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className={compact ? '' : 'flex-1 truncate'}>{f.name}</span>
        {f.unseen > 0 && f.specialUse !== '\\Drafts' && (
          <span className={`text-[10px] font-bold rounded-full px-1.5 ${active && compact ? 'bg-white/25' : 'bg-indigo-600 text-white'}`}>{f.unseen}</span>
        )}
      </button>
    );
  };

  return (
    <>
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden flex" style={{ height: 'calc(100vh - 8.5rem)', minHeight: 560 }}>
        {/* Folders */}
        <aside className="hidden lg:flex w-56 shrink-0 flex-col gap-1 border-r border-slate-200 bg-slate-50/70 p-3 overflow-y-auto">
          {canSend && (
          <button onClick={newMail} className="flex items-center justify-center gap-2 px-4 py-3 mb-2 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold shadow-md shadow-indigo-600/20">
            <Pencil className="w-4 h-4" /> Compose
          </button>
          )}
          {folders.map((f) => (
            <FolderButton key={f.path} f={f} />
          ))}
          <div className="mt-auto pt-3 border-t border-slate-200">
            <div className="text-[10px] text-slate-500 truncate px-1" title={account?.email}>{access.role === 'staff' ? 'Aapka email: ' : ''}{account?.email}</div>
            <button onClick={() => setShowSetup(true)} className="mt-1 w-full flex items-center gap-2 px-2 py-1.5 rounded-lg text-[11px] font-semibold text-slate-600 hover:bg-slate-100">
              <Settings className="w-3.5 h-3.5" /> Mail account
            </button>
          </div>
        </aside>

        {/* List */}
        <section className={`${openUid !== null ? 'hidden lg:flex' : 'flex'} flex-col w-full lg:w-[380px] shrink-0 border-r border-slate-200 min-w-0`}>
          <div className="lg:hidden flex items-center gap-2 p-2 border-b border-slate-200">
            {canSend && <button onClick={newMail} className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-indigo-600 text-white text-xs font-bold"><Pencil className="w-3.5 h-3.5" /> Compose</button>}
            <div className="flex gap-1.5 overflow-x-auto flex-1">
              {folders.map((f) => (
                <FolderButton key={f.path} f={f} compact />
              ))}
            </div>
            <button onClick={() => setShowSetup(true)} className="shrink-0 p-2 text-slate-500" title="Mail account"><Settings className="w-4 h-4" /></button>
          </div>

          <div className="flex items-center gap-2 p-2.5 border-b border-slate-200">
            <form
              className="relative flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                setPage(1);
                setQuery(searchInput.trim());
              }}
            >
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input value={searchInput} onChange={(e) => setSearchInput(e.target.value)} placeholder="Mail dhundho…" className="w-full bg-slate-100 rounded-full pl-9 pr-8 py-2 text-xs text-slate-900 focus:outline-none focus:bg-white focus:ring-2 focus:ring-indigo-200" />
              {(searchInput || query) && (
                <button type="button" onClick={() => { setSearchInput(''); setQuery(''); setPage(1); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"><X className="w-3.5 h-3.5" /></button>
              )}
            </form>
            <button onClick={() => { loadList(); loadFolders(); }} className="p-2 rounded-full text-slate-500 hover:bg-slate-100" title="Refresh">
              <RefreshCw className={`w-4 h-4 ${listLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-100 text-[11px] text-slate-500">
            <span className="font-semibold text-slate-700 truncate">{query ? `"${query}" ke nateeje` : currentFolder?.name || 'Inbox'}</span>
            <span className="flex items-center gap-1 shrink-0">
              {from}–{to} / {total}
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button>
              <button disabled={to >= total} onClick={() => setPage((p) => p + 1)} className="p-1 rounded hover:bg-slate-100 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
            </span>
          </div>

          <div className="flex-1 overflow-y-auto">
            {listError && (
              <div className="m-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 space-y-2">
                <div>{listError}</div>
                <div className="flex gap-2">
                  <button onClick={() => loadList()} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-semibold">Phir try karo</button>
                  <button onClick={() => setShowSetup(true)} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 font-semibold">Account settings</button>
                </div>
              </div>
            )}
            {!list && listLoading && (
              <div className="flex items-center justify-center py-16 text-slate-400 text-xs gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Mails la raha hai…</div>
            )}
            {list && list.items.length === 0 && !listError && (
              <div className="text-center text-slate-400 text-xs py-16">{query ? 'Is naam se koi mail nahi mili' : 'Is folder me koi mail nahi hai'}</div>
            )}
            {list?.items.map((m) => {
              const active = m.uid === openUid;
              const who = isSentLike ? `To: ${m.to.length ? m.to.map(addrLabel).join(', ') : '—'}` : addrLabel(m.from);
              return (
                <div
                  key={m.uid}
                  onClick={() => openMail(m)}
                  className={`flex items-start gap-3 px-3 py-2.5 border-b border-slate-100 cursor-pointer ${active ? 'bg-indigo-50' : m.seen ? 'bg-slate-50/60 hover:bg-slate-100/70' : 'bg-white hover:bg-slate-50'}`}
                >
                  <div className="w-9 h-9 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0 mt-0.5" style={{ background: avatarColor(m.from?.address || who) }}>
                    {avatarLetter(isSentLike ? m.to[0] : m.from)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className={`truncate text-[13px] ${m.seen ? 'text-slate-700' : 'font-bold text-slate-900'}`}>{who}</span>
                      <span className={`ml-auto shrink-0 text-[11px] ${m.seen ? 'text-slate-500' : 'font-bold text-indigo-700'}`}>{fmtListDate(m.date)}</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className={`truncate text-xs ${m.seen ? 'text-slate-500' : 'font-semibold text-slate-800'}`}>{m.subject}</span>
                      {m.hasAttachments && <Paperclip className="w-3 h-3 text-slate-400 shrink-0" />}
                    </div>
                  </div>
                  <button
                    onClick={(e) => { e.stopPropagation(); if (canSend) toggleStar(m.uid, m.flagged); }}
                    className={`p-1 shrink-0 mt-0.5 ${canSend ? '' : 'cursor-default'}`}
                    title={m.flagged ? 'Star hatao' : 'Star lagao'}
                  >
                    <Star className={`w-4 h-4 ${m.flagged ? 'fill-amber-400 text-amber-400' : 'text-slate-300 hover:text-slate-500'}`} />
                  </button>
                </div>
              );
            })}
          </div>
        </section>

        {/* Reader */}
        <section className={`${openUid === null ? 'hidden lg:flex' : 'flex'} flex-1 min-w-0 flex-col`}>
          {openUid === null ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2">
              <MailOpen className="w-12 h-12 text-slate-300" />
              <div className="text-sm font-semibold text-slate-500">Padhne ke liye koi mail chuno</div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1 px-3 py-2 border-b border-slate-200 flex-wrap">
                <button onClick={closeReader} className="lg:hidden p-2 rounded-full hover:bg-slate-100 text-slate-600" title="Wapas"><ArrowLeft className="w-4 h-4" /></button>
                {canSend && (
                <>
                <button disabled={!detail} onClick={() => startReply(false)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Reply className="w-4 h-4" /> Reply</button>
                <button disabled={!detail} onClick={() => startReply(true)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><ReplyAll className="w-4 h-4" /> <span className="hidden sm:inline">Reply all</span></button>
                <button disabled={!detail} onClick={startForward} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"><Forward className="w-4 h-4" /> <span className="hidden sm:inline">Forward</span></button>
                </>
                )}
                {canSend && (
                <div className="ml-auto flex items-center">
                  <button disabled={!detail} onClick={() => detail && toggleStar(detail.uid, detail.flagged)} className="p-2 rounded-full hover:bg-slate-100 disabled:opacity-40" title="Star">
                    <Star className={`w-4 h-4 ${detail?.flagged ? 'fill-amber-400 text-amber-400' : 'text-slate-500'}`} />
                  </button>
                  <button disabled={!detail} onClick={markUnread} className="p-2 rounded-full hover:bg-slate-100 text-slate-500 disabled:opacity-40" title="Unread mark karo"><MailX className="w-4 h-4" /></button>
                  <button disabled={!detail} onClick={removeMail} className="p-2 rounded-full hover:bg-rose-50 text-slate-500 hover:text-rose-600 disabled:opacity-40" title={isTrash ? 'Hamesha ke liye delete' : 'Trash me bhejo'}><Trash2 className="w-4 h-4" /></button>
                </div>
                )}
              </div>

              {detailLoading && (
                <div className="flex-1 flex items-center justify-center text-slate-400 text-xs gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Mail khul rahi hai…</div>
              )}
              {detailError && !detailLoading && (
                <div className="m-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{detailError}</div>
              )}
              {detail && !detailLoading && (
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="px-5 pt-4 pb-3 border-b border-slate-100 space-y-3">
                    <h2 className="text-lg font-bold text-slate-900 leading-snug break-words">{detail.subject}</h2>
                    <div className="flex items-start gap-3">
                      <div className="w-10 h-10 rounded-full text-white text-base font-bold flex items-center justify-center shrink-0" style={{ background: avatarColor(detail.from?.address || '?') }}>{avatarLetter(detail.from)}</div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2">
                          <span className="text-sm font-bold text-slate-900">{addrLabel(detail.from)}</span>
                          {detail.from?.name && <span className="text-[11px] text-slate-500 break-all">&lt;{detail.from.address}&gt;</span>}
                          <span className="ml-auto text-[11px] text-slate-500">{fmtFullDate(detail.date)}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 break-words">to: {detail.to.length ? detail.to.map((a) => addrLabel(a)).join(', ') : '—'}</div>
                        {detail.cc.length > 0 && <div className="text-[11px] text-slate-500 break-words">cc: {detail.cc.map((a) => addrLabel(a)).join(', ')}</div>}
                      </div>
                    </div>
                    {detail.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {detail.attachments.map((a) => (
                          <button
                            key={a.index}
                            onClick={() => downloadAtt(a.index, a.filename)}
                            className="flex items-center gap-2 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl pl-2.5 pr-3 py-1.5 text-xs text-left"
                            title="Download karo"
                          >
                            {downloading === a.index ? <Loader2 className="w-4 h-4 animate-spin text-indigo-600" /> : <Paperclip className="w-4 h-4 text-slate-500" />}
                            <span className="max-w-[180px] truncate font-semibold text-slate-800">{a.filename}</span>
                            <span className="text-slate-400">{fmtSize(a.size)}</span>
                            <Download className="w-3.5 h-3.5 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {detail.hasRemoteImages && !showImages && (
                    <div className="flex items-center gap-2 px-5 py-2 bg-amber-50 border-b border-amber-200 text-[11px] text-amber-800">
                      <ImageIcon className="w-4 h-4 shrink-0" />
                      <span className="flex-1">Suraksha ke liye is mail ki bahari images band hain.</span>
                      <button onClick={() => setShowImages(true)} className="px-2.5 py-1 rounded-lg bg-white border border-amber-300 font-semibold hover:bg-amber-100">Images dikhao</button>
                    </div>
                  )}
                  {detail.hasRemoteImages && showImages && (
                    <div className="flex items-center gap-1.5 px-5 py-1.5 bg-emerald-50 border-b border-emerald-200 text-[11px] text-emerald-700"><Check className="w-3.5 h-3.5" /> Images dikh rahi hain</div>
                  )}
                  <div className="flex-1 min-h-0">
                    <MailBody html={detail.html} allowImages={showImages} />
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {compose && account && (
        <MailCompose
          account={account}
          init={compose}
          contacts={contacts}
          onClose={() => setCompose(null)}
          onSent={() => {
            setCompose(null);
            flash('Mail bhej di gayi');
            loadFolders();
            if (isSentLike) loadList(true);
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[70] bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-full shadow-xl">{toast}</div>
      )}
    </>
  );
}
