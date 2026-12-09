// Portal ke andar poora email client: mail bhejna (SMTP), inbox padhna (IMAP), attachments.
// Sirf admin. Password encrypt hokar save hota hai aur kabhi browser ko wapas nahi bheja jaata.
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');
const express = require('express');
const MailAccount = require('../models/MailAccount');
const { encrypt, decrypt } = require('../utils/mailCrypto');
const H = require('../utils/mailHelpers');

const router = express.Router();

// Har insaan ka apna mailbox: owner (admin) ka 'main', staff (admin ka diya hua access) ka apna 'u_<id>'.
// Staff kabhi owner ka ya kisi aur ka mailbox nahi dekhta, sirf apna khud ka connect kiya hua email.
const ctx = new AsyncLocalStorage();
router.use((req, res, next) => {
  if (req.auth && req.auth.role === 'admin') return ctx.run({ accountId: 'main', scope: 'owner' }, next);
  if (req.portal) return ctx.run({ accountId: `u_${req.portal.id}`, scope: 'personal' }, next);
  // Suraksha: kabhi bhi default me owner ka mailbox nahi dena
  return res.status(403).json({ error: 'Is mailbox ka access nahi hai' });
});
const accountId = () => (ctx.getStore() || {}).accountId || 'main';

const PAGE_SIZE = 25;
const MAX_ATTACH_BYTES = 20 * 1024 * 1024;

// Mail ke packages install na hon to poora server na girey, sirf mail ka kaam ek saaf message de
function lib(name) {
  try {
    return require(name);
  } catch (e) {
    const err = new Error(`Mail ke liye "${name}" package install nahi hai. Server folder (server/server) me "npm install" chalao aur server restart karo.`);
    err.status = 501;
    throw err;
  }
}

const bad = (msg, status = 400) => Object.assign(new Error(msg), { status });
const wrap = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.status && e.status < 500 ? e.message : H.friendlyMailError(e) });
  }
};

async function requireAccount() {
  const a = await MailAccount.findOne({ id: accountId() });
  if (!a) throw bad('Pehle apna email connect karo (Email tab me apne email se login karo)');
  let pass;
  try {
    pass = decrypt(a.passEnc);
  } catch {
    throw bad('Saved password padh nahi paaye (server ka secret badla hoga). Mail account settings me password dobara daalo.');
  }
  return { a, pass };
}

function newImap(conf, pass) {
  const { ImapFlow } = lib('imapflow');
  const client = new ImapFlow({
    host: conf.imapHost,
    port: conf.imapPort,
    secure: conf.imapSecure,
    auth: { user: conf.user || conf.email, pass },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 90000,
  });
  client.on('error', () => {}); // error operation ke promise se aayega, process nahi girna chahiye
  return client;
}

async function withImap(fn) {
  const { a, pass } = await requireAccount();
  const client = newImap(a, pass);
  await client.connect();
  try {
    return await fn(client, a);
  } finally {
    try {
      await client.logout();
    } catch {
      try { client.close(); } catch { /* ignore */ }
    }
  }
}

function newSmtp(conf, pass) {
  const nodemailer = lib('nodemailer');
  return nodemailer.createTransport({
    host: conf.smtpHost,
    port: conf.smtpPort,
    secure: conf.smtpSecure,
    auth: { user: conf.user || conf.email, pass },
    connectionTimeout: 15000,
    greetingTimeout: 15000,
    socketTimeout: 60000,
  });
}

const SPECIAL_LABEL = {
  '\\Inbox': 'Inbox', '\\Flagged': 'Starred', '\\Sent': 'Sent', '\\Drafts': 'Drafts',
  '\\Junk': 'Spam', '\\Trash': 'Trash', '\\All': 'All Mail', '\\Archive': 'Archive', '\\Important': 'Important',
};
const ORDER = ['\\Inbox', '\\Flagged', '\\Important', '\\Sent', '\\Drafts', '\\Junk', '\\Trash', '\\Archive', '\\All'];

async function findSpecial(client, use) {
  const list = await client.list();
  const f = list.find((x) => x.specialUse === use);
  return f ? f.path : null;
}

const toFolder = (q) => {
  const f = String(q || 'INBOX');
  if (f.length > 200) throw bad('Folder ka naam galat hai');
  return f;
};
const toUid = (v) => {
  const n = parseInt(v, 10);
  if (!n || n < 1) throw bad('Mail ki id galat hai');
  return n;
};

// ---------------- Account ----------------

const publicAccount = (a) => ({
  scope: (ctx.getStore() || {}).scope || 'owner', // 'owner' = admin ka, 'personal' = staff ka apna
  configured: Boolean(a),
  email: a?.email || '',
  displayName: a?.displayName || '',
  user: a?.user || '',
  imapHost: a?.imapHost || '',
  imapPort: a?.imapPort || 993,
  imapSecure: a ? a.imapSecure !== false : true,
  smtpHost: a?.smtpHost || '',
  smtpPort: a?.smtpPort || 465,
  smtpSecure: a ? a.smtpSecure !== false : true,
  signature: a?.signature || '',
  hasPassword: Boolean(a?.passEnc),
});

router.get('/account', wrap(async (req, res) => {
  res.json(publicAccount(await MailAccount.findOne({ id: accountId() })));
}));

router.put('/account', wrap(async (req, res) => {
  const b = req.body || {};
  const email = String(b.email || '').trim();
  if (!H.isEmail(email)) throw bad('Sahi email address likho');
  const conf = {
    email,
    displayName: String(b.displayName || '').trim().slice(0, 80),
    user: String(b.user || email).trim().slice(0, 200),
    imapHost: String(b.imapHost || '').trim(),
    imapPort: parseInt(b.imapPort, 10),
    imapSecure: b.imapSecure !== false,
    smtpHost: String(b.smtpHost || '').trim(),
    smtpPort: parseInt(b.smtpPort, 10),
    smtpSecure: b.smtpSecure !== false,
    signature: String(b.signature || '').slice(0, 2000),
  };
  if (!H.HOST_RE.test(conf.imapHost) || !H.HOST_RE.test(conf.smtpHost)) throw bad('IMAP / SMTP server ka address (host) sahi likho');
  for (const p of [conf.imapPort, conf.smtpPort]) if (!(p >= 1 && p <= 65535)) throw bad('Port number galat hai');

  const existing = await MailAccount.findOne({ id: accountId() });
  let pass = String(b.password || '');
  if (!pass) {
    if (!existing || !existing.passEnc) throw bad('Password (ya App Password) likho');
    try { pass = decrypt(existing.passEnc); } catch { throw bad('Password dobara daalo'); }
  }

  // Pehle dono connection test karo, tabhi save
  const imap = newImap(conf, pass);
  try {
    await imap.connect();
    await imap.logout();
  } catch (e) {
    try { imap.close(); } catch { /* ignore */ }
    throw bad('Inbox (IMAP) connect nahi hua: ' + H.friendlyMailError(e));
  }
  try {
    await newSmtp(conf, pass).verify();
  } catch (e) {
    throw bad('Mail bhejne wala server (SMTP) connect nahi hua: ' + H.friendlyMailError(e));
  }

  const saved = await MailAccount.findOneAndUpdate(
    { id: accountId() },
    { $set: { ...conf, passEnc: encrypt(pass) }, $setOnInsert: { id: accountId() } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  res.json(publicAccount(saved));
}));

router.delete('/account', wrap(async (req, res) => {
  await MailAccount.deleteOne({ id: accountId() });
  res.json({ ok: true });
}));

// ---------------- Folders ----------------

router.get('/folders', wrap(async (req, res) => {
  const out = await withImap(async (client) => {
    const list = await client.list();
    const items = [];
    for (const f of list) {
      if (f.flags && f.flags.has('\\Noselect')) continue;
      const use = f.path === 'INBOX' ? '\\Inbox' : f.specialUse || '';
      const item = { path: f.path, name: SPECIAL_LABEL[use] || f.name, specialUse: use, unseen: 0, total: 0 };
      if (use && use !== '\\All') {
        try {
          const s = await client.status(f.path, { messages: true, unseen: true });
          item.unseen = s.unseen || 0;
          item.total = s.messages || 0;
        } catch { /* status na mile to bhi folder dikhao */ }
      }
      items.push(item);
    }
    items.sort((x, y) => {
      const ix = ORDER.indexOf(x.specialUse);
      const iy = ORDER.indexOf(y.specialUse);
      if (ix !== -1 || iy !== -1) return (ix === -1 ? 99 : ix) - (iy === -1 ? 99 : iy);
      return x.name.localeCompare(y.name);
    });
    return items;
  });
  res.json(out);
}));

// ---------------- Messages list ----------------

router.get('/messages', wrap(async (req, res) => {
  const folder = toFolder(req.query.folder);
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const q = String(req.query.q || '').trim().slice(0, 200);

  const out = await withImap(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      let total;
      let range;
      let byUid = false;
      if (q) {
        const found = (await client.search({ or: [{ subject: q }, { from: q }, { to: q }, { body: q }] }, { uid: true })) || [];
        found.sort((x, y) => y - x);
        total = found.length;
        const slice = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
        range = slice.length ? slice.join(',') : null;
        byUid = true;
      } else {
        total = client.mailbox.exists || 0;
        const end = total - (page - 1) * PAGE_SIZE;
        const start = Math.max(1, end - PAGE_SIZE + 1);
        range = end >= 1 ? `${start}:${end}` : null;
      }
      const items = [];
      if (range) {
        for await (const m of client.fetch(range, { uid: true, envelope: true, flags: true, internalDate: true, bodyStructure: true }, { uid: byUid })) {
          const env = m.envelope || {};
          items.push({
            uid: m.uid,
            subject: env.subject || '(no subject)',
            from: env.from && env.from[0] ? { name: env.from[0].name || '', address: env.from[0].address || '' } : undefined,
            to: (env.to || []).map((t) => ({ name: t.name || '', address: t.address || '' })),
            date: new Date(env.date || m.internalDate || Date.now()).toISOString(),
            seen: m.flags ? m.flags.has('\\Seen') : false,
            flagged: m.flags ? m.flags.has('\\Flagged') : false,
            hasAttachments: H.hasAttachment(m.bodyStructure),
          });
        }
        items.sort((x, y) => y.uid - x.uid);
      }
      return { items, total, page, pageSize: PAGE_SIZE };
    } finally {
      lock.release();
    }
  });
  res.json(out);
}));

// ---------------- Single message ----------------

async function loadParsed(client, folder, uid) {
  const { simpleParser } = lib('mailparser');
  const lock = await client.getMailboxLock(folder);
  try {
    const msg = await client.fetchOne(uid, { source: true, flags: true }, { uid: true });
    if (!msg || !msg.source) throw bad('Ye mail nahi mili (shayad delete ho chuki hai)', 404);
    const parsed = await simpleParser(msg.source);
    return { parsed, flags: msg.flags || new Set() };
  } finally {
    lock.release();
  }
}

router.get('/messages/:uid', wrap(async (req, res) => {
  const folder = toFolder(req.query.folder);
  const uid = toUid(req.params.uid);
  const out = await withImap(async (client) => {
    const { parsed, flags } = await loadParsed(client, folder, uid);
    const rawHtml = parsed.html ? String(parsed.html) : '';
    let html = '';
    let inlineIdx = new Set();
    if (rawHtml) {
      const r = H.inlineCidImages(rawHtml, parsed.attachments);
      html = H.cleanHtml(r.html);
      inlineIdx = r.inlineIndexes;
    } else if (parsed.textAsHtml) {
      html = parsed.textAsHtml;
    }
    const text = parsed.text ? String(parsed.text) : H.htmlToText(rawHtml);
    const attachments = (parsed.attachments || [])
      .map((att, index) => ({ index, filename: att.filename || `attachment-${index + 1}`, contentType: att.contentType || 'application/octet-stream', size: att.size || (att.content ? att.content.length : 0), inline: inlineIdx.has(index) }))
      .filter((att) => !att.inline);
    if (!flags.has('\\Seen')) {
      try { await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true }); } catch { /* ignore */ }
    }
    return {
      uid,
      folder,
      subject: parsed.subject || '(no subject)',
      from: H.asAddrList(parsed.from)[0],
      to: H.asAddrList(parsed.to),
      cc: H.asAddrList(parsed.cc),
      replyTo: H.asAddrList(parsed.replyTo)[0],
      date: (parsed.date || new Date()).toISOString(),
      html,
      text,
      attachments,
      messageId: parsed.messageId || '',
      references: Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [],
      seen: true,
      flagged: flags.has('\\Flagged'),
      hasRemoteImages: H.hasRemoteImages(html),
    };
  });
  res.json(out);
}));

router.get('/messages/:uid/attachments/:index', wrap(async (req, res) => {
  const folder = toFolder(req.query.folder);
  const uid = toUid(req.params.uid);
  const index = parseInt(req.params.index, 10);
  const { att } = await withImap(async (client) => {
    const { parsed } = await loadParsed(client, folder, uid);
    const a = (parsed.attachments || [])[index];
    if (!a) throw bad('Attachment nahi mila', 404);
    return { att: { filename: a.filename || `attachment-${index + 1}`, contentType: a.contentType || 'application/octet-stream', content: a.content } };
  });
  res.setHeader('Content-Type', att.contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(att.filename)}`);
  res.send(att.content);
}));

router.post('/messages/:uid/flags', wrap(async (req, res) => {
  const folder = toFolder(req.body && req.body.folder);
  const uid = toUid(req.params.uid);
  const { seen, flagged } = req.body || {};
  await withImap(async (client) => {
    const lock = await client.getMailboxLock(folder);
    try {
      if (typeof seen === 'boolean') {
        if (seen) await client.messageFlagsAdd(uid, ['\\Seen'], { uid: true });
        else await client.messageFlagsRemove(uid, ['\\Seen'], { uid: true });
      }
      if (typeof flagged === 'boolean') {
        if (flagged) await client.messageFlagsAdd(uid, ['\\Flagged'], { uid: true });
        else await client.messageFlagsRemove(uid, ['\\Flagged'], { uid: true });
      }
    } finally {
      lock.release();
    }
  });
  res.json({ ok: true });
}));

// Delete = Trash me bhejo. Trash me hi ho to hamesha ke liye hata do.
router.delete('/messages/:uid', wrap(async (req, res) => {
  const folder = toFolder(req.query.folder);
  const uid = toUid(req.params.uid);
  await withImap(async (client) => {
    const trash = await findSpecial(client, '\\Trash');
    const lock = await client.getMailboxLock(folder);
    try {
      if (trash && trash !== folder) await client.messageMove(uid, trash, { uid: true });
      else await client.messageDelete(uid, { uid: true });
    } finally {
      lock.release();
    }
  });
  res.json({ ok: true });
}));

// ---------------- Send ----------------

router.post('/send', wrap(async (req, res) => {
  const b = req.body || {};
  const to = H.cleanEmails(b.to);
  const cc = H.cleanEmails(b.cc);
  const bcc = H.cleanEmails(b.bcc);
  if (!to.length && !cc.length && !bcc.length) throw bad('Kam se kam ek sahi email address (To) likho');
  if (to.length + cc.length + bcc.length > 100) throw bad('Ek mail me 100 se zyada log nahi ho sakte');
  const subject = String(b.subject || '').slice(0, 500);
  const bodyHtml = H.cleanHtml(String(b.html || ''));
  if (!subject.trim() && !H.htmlToText(bodyHtml).trim() && !(b.attachments || []).length) throw bad('Mail khali hai');

  let total = 0;
  const attachments = [];
  for (const f of Array.isArray(b.attachments) ? b.attachments : []) {
    if (!f || !f.base64) continue;
    const content = Buffer.from(String(f.base64), 'base64');
    total += content.length;
    attachments.push({ filename: String(f.filename || 'file').slice(0, 200), contentType: String(f.contentType || 'application/octet-stream'), content });
  }

  const { a, pass } = await requireAccount();

  // Forward: asli mail ke attachments bhi saath jodo
  if (b.forward && b.forward.uid) {
    const fwd = await withImap(async (client) => {
      const { parsed } = await loadParsed(client, toFolder(b.forward.folder), toUid(b.forward.uid));
      const only = Array.isArray(b.forward.attachmentIndexes) ? new Set(b.forward.attachmentIndexes) : null;
      return (parsed.attachments || [])
        .map((att, index) => ({ att, index }))
        .filter(({ att, index }) => !(att.related && att.cid) && (!only || only.has(index)))
        .map(({ att, index }) => ({ filename: att.filename || `attachment-${index + 1}`, contentType: att.contentType || 'application/octet-stream', content: att.content }));
    });
    for (const f of fwd) {
      total += f.content.length;
      attachments.push(f);
    }
  }
  if (total > MAX_ATTACH_BYTES) throw bad('Attachments ka total size 20 MB se kam hona chahiye');

  const signature = a.signature ? `<br><br><div style="color:#475569">-- <br>${String(a.signature).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>')}</div>` : '';
  const html = bodyHtml + signature;
  const domain = (a.email.split('@')[1] || 'localhost').trim();
  const mail = {
    from: { name: a.displayName || '', address: a.email },
    to, cc, bcc,
    subject,
    html,
    text: H.htmlToText(html),
    attachments,
    messageId: `<${crypto.randomUUID()}@${domain}>`,
  };
  if (b.inReplyTo) mail.inReplyTo = String(b.inReplyTo).slice(0, 998);
  if (Array.isArray(b.references) && b.references.length) mail.references = b.references.map((r) => String(r).slice(0, 998)).slice(-20);

  const info = await newSmtp(a, pass).sendMail(mail);

  // Gmail khud "Sent" me rakh leta hai. Baaki providers ke liye hum Sent folder me copy daalte hain.
  // Reply tha to asli mail par "Answered" ka nishaan bhi.
  const needAppend = !/gmail\.com|googlemail\.com/i.test(a.smtpHost);
  if (needAppend || (b.replyTo && b.replyTo.uid)) {
    try {
      await withImap(async (client) => {
        if (needAppend) {
          const MailComposer = lib('nodemailer/lib/mail-composer');
          const raw = await new MailComposer(mail).compile().build();
          const sent = (await findSpecial(client, '\\Sent')) || 'Sent';
          await client.append(sent, raw, ['\\Seen']);
        }
        if (b.replyTo && b.replyTo.uid) {
          const lock = await client.getMailboxLock(toFolder(b.replyTo.folder));
          try {
            await client.messageFlagsAdd(toUid(b.replyTo.uid), ['\\Answered'], { uid: true });
          } finally {
            lock.release();
          }
        }
      });
    } catch { /* mail ja chuki hai, copy/flag fail hone se bhejna fail nahi hota */ }
  }
  res.json({ ok: true, messageId: info && info.messageId });
}));

module.exports = router;
