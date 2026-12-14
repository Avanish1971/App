// Role & Access: portal ke kaun se hisse hain, kis par View / Edit ho sakta hai, email/password banana
const crypto = require('crypto');

// id = admin portal ke tab ka id (frontend ke AdminTab se same). canEdit=false matlab us hisse me sirf dekhna hota hai.
const MODULES = [
  { id: 'employees', canEdit: true },
  { id: 'monthly', canEdit: false },
  { id: 'salaryslip', canEdit: true },
  { id: 'idcard', canEdit: false },
  { id: 'messages', canEdit: true },
  { id: 'roster', canEdit: true },
  { id: 'map', canEdit: false },
  { id: 'visits', canEdit: false },
  { id: 'locations', canEdit: true },
  { id: 'approvals', canEdit: true },
  { id: 'recovery', canEdit: true },
  { id: 'mail', canEdit: true },
  { id: 'policy', canEdit: true },
  { id: 'audit', canEdit: false },
];
const IDS = new Set(MODULES.map((m) => m.id));
const EDITABLE = new Set(MODULES.filter((m) => m.canEdit).map((m) => m.id));

const LEVEL = { view: 1, edit: 2 };
const levelOf = (v) => LEVEL[v] || 0;

// Sirf jaane-pehchane section aur 'view' / 'edit' rakho (edit sirf us section me jahan edit hota hai)
function sanitizePermissions(input) {
  const out = {};
  if (!input || typeof input !== 'object') return out;
  for (const k of Object.keys(input)) {
    if (!IDS.has(k)) continue;
    if (input[k] === 'edit') out[k] = EDITABLE.has(k) ? 'edit' : 'view';
    else if (input[k] === 'view') out[k] = 'view';
  }
  return out;
}

const slug = (s, max = 30) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');

// "HR Manager" + company "Rajashi Enterprises" -> hr-manager@rajashi-enterprises.portal
const baseEmail = (position, companyName) => `${slug(position) || 'staff'}@${slug(companyName) || 'company'}.portal`;

const PASS_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
function generatePassword() {
  const pick = () => PASS_CHARS[crypto.randomInt(PASS_CHARS.length)];
  const group = () => Array.from({ length: 4 }, pick).join('');
  return `${group()}-${group()}-${group()}`;
}

module.exports = { MODULES, sanitizePermissions, levelOf, slug, baseEmail, generatePassword };
