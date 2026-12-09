// Role & Access: admin (owner) apne portal ka seemit access doosron ko deta hai.
//   GET    /api/access/me                        (admin ya staff) mera role + permissions
//   GET    /api/access/users                     (sirf owner)     sab access wale
//   GET    /api/access/suggest-email?position=   (sirf owner)     company ke naam + position se naya email
//   POST   /api/access/users                     (sirf owner)     naya access
//   PUT    /api/access/users/:id                 (sirf owner)     permissions / position / on-off
//   POST   /api/access/users/:id/reset-password  (sirf owner)     naya password
//   DELETE /api/access/users/:id                 (sirf owner)     access hatao
const express = require('express');
const router = express.Router();
const PortalUser = require('../models/PortalUser');
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const AuditLogEntry = require('../models/AuditLogEntry');
const MailAccount = require('../models/MailAccount');
const { guard } = require('../middleware/auth');
const { tenantScope, runUnscoped } = require('../utils/tenant');
const { hashPassword } = require('../utils/password');
const { MODULES, sanitizePermissions, baseEmail, generatePassword } = require('../utils/portalAccess');

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const nowISO = () => new Date().toISOString();

const publicUser = (u, mailEmail) => ({
  mailEmail: mailEmail || '', // staff ne apna jo email connect kiya (khali = abhi nahi)
  id: u.id,
  employeeId: u.employeeId,
  name: u.name,
  position: u.position,
  email: u.email,
  permissions: u.permissions || {},
  status: u.status,
  createdAt: u.createdAt || '',
  lastLoginAt: u.lastLoginAt || '',
});

async function audit(action, user, details) {
  try {
    await AuditLogEntry.create({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }),
      actor: 'Admin Console',
      role: 'Admin',
      action,
      entity: 'Role & Access',
      entityId: user.id,
      details,
      ipAddress: '-',
    });
  } catch (e) {
    // audit fail ho to bhi kaam na ruke
  }
}

// Login email poore system me alag honi chahiye (login me company nahi puchhi jati)
async function emailTaken(email, exceptId) {
  const [company, user] = await runUnscoped(async () => [
    await Company.findOne({ adminEmail: email }, 'id'),
    await PortalUser.findOne({ email, ...(exceptId ? { id: { $ne: exceptId } } : {}) }, 'id'),
  ]);
  return Boolean(company || user);
}

async function uniqueEmail(position, companyName) {
  const base = baseEmail(position, companyName);
  const [local, domain] = base.split('@');
  let email = base;
  for (let n = 2; await emailTaken(email); n += 1) {
    email = `${local}-${n}@${domain}`;
    if (n > 200) break;
  }
  return email;
}

// ---- Mera access (admin ya staff dono) ----
router.get('/me', guard(null), tenantScope, async (req, res) => {
  try {
    if (req.auth.role === 'admin') {
      return res.json({ role: 'owner', name: 'Owner', position: 'Super Admin', email: req.auth.sub, permissions: {} });
    }
    const u = req.portal;
    res.json({ role: 'staff', name: u.name, position: u.position, email: u.email, employeeId: u.employeeId, permissions: u.permissions || {} });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---- Neeche sab sirf owner (admin) ----
const owner = [guard(null, { ownerOnly: true }), tenantScope];

router.get('/users', ...owner, async (req, res) => {
  try {
    const list = await PortalUser.find().sort({ createdAt: -1 });
    const mails = await MailAccount.find({ id: { $in: list.map((u) => `u_${u.id}`) } }, 'id email');
    const byId = new Map((mails || []).map((m) => [m.id, m.email]));
    res.json(list.map((u) => publicUser(u, byId.get(`u_${u.id}`))));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/suggest-email', ...owner, async (req, res) => {
  try {
    const position = String(req.query.position || '').trim().slice(0, 80);
    const company = await Company.findOne({ id: req.auth.companyId }, 'name');
    res.json({ email: await uniqueEmail(position, company && company.name) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users', ...owner, async (req, res) => {
  try {
    const b = req.body || {};
    const employee = await Employee.findOne({ id: String(b.employeeId || '') });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    if (employee.status === 'INACTIVE') return res.status(400).json({ error: 'Is employee ki ID band (inactive) hai' });
    if (await PortalUser.findOne({ employeeId: employee.id }, 'id')) {
      return res.status(409).json({ error: 'Is employee ko access pehle se mila hua hai. Uska access Edit karo.' });
    }
    const position = String(b.position || employee.designation || '').trim().slice(0, 80);
    if (!position) return res.status(400).json({ error: 'Position (role ka naam) likho' });

    const company = await Company.findOne({ id: req.auth.companyId }, 'name');
    const email = String(b.email || '').trim().toLowerCase() || (await uniqueEmail(position, company && company.name));
    if (!EMAIL_RE.test(email)) return res.status(400).json({ error: 'Login email sahi nahi hai' });
    if (await emailTaken(email)) return res.status(409).json({ error: `${email} pehle se kisi ke paas hai. Doosra email chuno.` });

    let password = String(b.password || '');
    if (password && password.length < 8) return res.status(400).json({ error: 'Password kam se kam 8 akshar ka rakho' });
    if (!password) password = generatePassword();

    const now = nowISO();
    const user = await PortalUser.create({
      id: `pu_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      employeeId: employee.id,
      name: employee.fullName,
      position,
      email,
      passwordHash: await hashPassword(password),
      permissions: sanitizePermissions(b.permissions),
      status: 'ACTIVE',
      createdAt: now,
      updatedAt: now,
    });
    await audit('ACCESS_GRANTED', user, `${employee.fullName} ko portal access diya (${position}, ${email}). Permissions: ${JSON.stringify(user.permissions)}`);
    res.status(201).json({ user: publicUser(user), password }); // password sirf abhi dikhta hai
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/users/:id', ...owner, async (req, res) => {
  try {
    const user = await PortalUser.findOne({ id: req.params.id });
    if (!user) return res.status(404).json({ error: 'Access nahi mila' });
    const b = req.body || {};
    const changes = [];
    if (b.position !== undefined) {
      const v = String(b.position).trim().slice(0, 80);
      if (!v) return res.status(400).json({ error: 'Position khali nahi ho sakti' });
      if (v !== user.position) {
        changes.push(`Position: ${user.position} -> ${v}`);
        user.position = v;
      }
    }
    if (b.status !== undefined) {
      if (!['ACTIVE', 'DISABLED'].includes(b.status)) return res.status(400).json({ error: 'Status galat hai' });
      if (b.status !== user.status) {
        changes.push(`Status: ${user.status} -> ${b.status}`);
        user.status = b.status;
      }
    }
    if (b.permissions !== undefined) {
      const p = sanitizePermissions(b.permissions);
      if (JSON.stringify(p) !== JSON.stringify(sanitizePermissions(user.permissions))) {
        changes.push(`Permissions: ${JSON.stringify(user.permissions || {})} -> ${JSON.stringify(p)}`);
        user.permissions = p;
        user.markModified('permissions');
      }
    }
    if (changes.length === 0) return res.json(publicUser(user));
    user.updatedAt = nowISO();
    await user.save();
    await audit('ACCESS_CHANGED', user, `${user.name} (${user.email}) ka access badla | ${changes.join(' | ')}`);
    res.json(publicUser(user));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/users/:id/reset-password', ...owner, async (req, res) => {
  try {
    const user = await PortalUser.findOne({ id: req.params.id });
    if (!user) return res.status(404).json({ error: 'Access nahi mila' });
    const password = generatePassword();
    user.passwordHash = await hashPassword(password);
    user.updatedAt = nowISO();
    await user.save();
    await audit('ACCESS_PASSWORD_RESET', user, `${user.name} (${user.email}) ka password naya banaya`);
    res.json({ password });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/users/:id', ...owner, async (req, res) => {
  try {
    const user = await PortalUser.findOne({ id: req.params.id });
    if (!user) return res.status(404).json({ error: 'Access nahi mila' });
    await PortalUser.deleteOne({ id: user.id });
    await MailAccount.deleteOne({ id: `u_${user.id}` }); // uska connect kiya hua mailbox bhi (saved password ke saath) hat jaye
    await audit('ACCESS_REMOVED', user, `${user.name} (${user.email}) ka portal access hata diya`);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/modules', ...owner, (req, res) => res.json(MODULES));

module.exports = router;
