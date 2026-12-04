// Mail ke chhote helper (koi bahari package nahi, isliye alag se test ho sakte hain)

const EMAIL_RE = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[^\s@<>()",;:]+$/;
const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/;

const isEmail = (s) => EMAIL_RE.test(String(s || '').trim());

// ["a@b.com", "  c@d.com "] -> sirf sahi email, duplicate hata ke
function cleanEmails(list) {
  const arr = Array.isArray(list) ? list : typeof list === 'string' ? list.split(/[;,]/) : [];
  const out = [];
  for (const raw of arr) {
    const e = String(raw || '').trim();
    if (e && isEmail(e) && !out.some((x) => x.toLowerCase() === e.toLowerCase())) out.push(e);
  }
  return out;
}

const asAddr = (a) => (a && a.address ? { name: a.name || '', address: a.address } : undefined);
const asAddrList = (v) => {
  if (!v) return [];
  const list = Array.isArray(v) ? v : [v];
  const out = [];
  for (const g of list) {
    const items = g && Array.isArray(g.value) ? g.value : [g];
    for (const a of items) if (a && a.address) out.push({ name: a.name || '', address: a.address });
  }
  return out;
};

// IMAP bodyStructure me attachment hai ya nahi (list me paperclip dikhane ke liye)
function hasAttachment(node) {
  if (!node) return false;
  const disp = String(node.disposition || '').toLowerCase();
  if (disp === 'attachment') return true;
  const filename = (node.dispositionParameters && node.dispositionParameters.filename) || (node.parameters && node.parameters.name);
  const type = String(node.type || '').toLowerCase();
  if (filename && !node.id && !/^text\/(plain|html)$/.test(type) && !type.startsWith('multipart/')) return true;
  return (node.childNodes || []).some(hasAttachment);
}

// Mail ki HTML se khatarnaak tags hata do (asli suraksha iframe sandbox + CSP se hoti hai, ye extra parat hai)
function cleanHtml(html) {
  return String(html || '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<(iframe|object|embed|applet|frame|frameset)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(meta|base|link|script|iframe|object|embed)\b[^>]*>/gi, '')
    .replace(/<form\b/gi, '<div')
    .replace(/<\/form\s*>/gi, '</div>');
}

const hasRemoteImages = (html) =>
  /<img\b[^>]*\bsrc\s*=\s*["']?\s*(https?:)?\/\//i.test(html) || /url\(\s*["']?\s*https?:/i.test(html);

// cid:xxxx wali (mail ke andar ki) images ko data: URI bana do taaki dikhein
function inlineCidImages(html, attachments) {
  const used = new Set();
  let out = html;
  (attachments || []).forEach((att, i) => {
    const cid = String(att.cid || att.contentId || '').replace(/^<|>$/g, '');
    if (!cid || !att.content) return;
    const re = new RegExp(`cid:${cid.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi');
    if (!re.test(out)) return;
    if (att.size > 3 * 1024 * 1024 || !/^image\//i.test(att.contentType || '')) return;
    out = out.replace(re, `data:${att.contentType};base64,${att.content.toString('base64')}`);
    used.add(i);
  });
  return { html: out, inlineIndexes: used };
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Technical error ko saaf Hinglish me badlo
function friendlyMailError(err) {
  if (!err) return 'Mail me koi problem aayi';
  const msg = String(err.responseText || err.response || err.message || err);
  const code = String(err.code || '');
  if (err.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials|Application-specific password|authentication failed|auth(entication)? unsuccessful|\b535\b|LOGIN failed|Username and Password not accepted/i.test(msg)) {
    return 'Login nahi hua: email ya password galat hai. Gmail / Yahoo / Outlook me normal password nahi, "App Password" chahiye.';
  }
  if (/ENOTFOUND|EAI_AGAIN/.test(code + msg)) return 'Mail server ka address (host) galat hai, ya internet nahi chal raha.';
  if (/ECONNREFUSED|ETIMEDOUT|ESOCKETTIMEDOUT|timed? ?out|ECONNRESET/i.test(code + msg)) {
    return 'Mail server se connect nahi ho paaya. Port aur SSL setting check karo.';
  }
  if (/wrong version number|SSL routines|ssl3_get_record/i.test(msg)) return 'SSL setting galat hai (port 993/465 par SSL ON, 587 par OFF/STARTTLS).';
  return msg.slice(0, 300);
}

module.exports = {
  isEmail, HOST_RE, cleanEmails, asAddr, asAddrList, hasAttachment, cleanHtml, hasRemoteImages, inlineCidImages, htmlToText, friendlyMailError,
};
