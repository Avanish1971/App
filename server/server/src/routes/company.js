// /api/company
//   GET /public?code=XXXX   (bina login: login screen par company ka naam/logo)
//   GET /logo?code=XXXX     (bina login: logo image)
//   GET /                   (admin ya employee: apni company ki jaankari)
//   PUT /                   (sirf admin: naam / logo badalna)
const express = require('express');
const router = express.Router();
const Company = require('../models/Company');
const { requireRole } = require('../middleware/auth');
const Employee = require('../models/Employee');
const AuditLogEntry = require('../models/AuditLogEntry');
const { runWithTenant } = require('../utils/tenant');

const LOGO_MIME = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_LOGO = 1024 * 1024; // 1 MB

const publicInfo = (c) => ({
  name: c.name || '',
  code: c.code,
  empPrefix: c.empPrefix || 'EMP',
  hasLogo: Boolean(c.logoData && c.logoData.length),
  updatedAt: c.updatedAt || '',
});

router.get('/public', async (req, res) => {
  try {
    const code = String(req.query.code || '').trim().toUpperCase();
    const c = code && (await Company.findOne({ code }));
    if (!c) return res.status(404).json({ error: 'Company nahi mili' });
    const { code: _omit, empPrefix, ...rest } = publicInfo(c);
    res.json(rest);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/logo', async (req, res) => {
  try {
    const code = String(req.query.code || '').trim().toUpperCase();
    const c = code && (await Company.findOne({ code }));
    if (!c || !c.logoData || !c.logoData.length) return res.status(404).json({ error: 'Logo nahi hai' });
    res.set({
      'Content-Type': c.logoMime || 'image/png',
      'Content-Length': c.logoData.length,
      'Cache-Control': 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
    res.send(c.logoData);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/', requireRole('admin', 'staff', 'employee'), async (req, res) => {
  try {
    const c = await Company.findOne({ id: req.auth.companyId });
    if (!c) return res.status(404).json({ error: 'Company nahi mili' });
    res.json(publicInfo(c));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT { name, logoBase64?, logoMime?, removeLogo?, empPrefix?, renameExisting? }
//   empPrefix = company ka short name (Employee ID ka shuruaat, jaise MYCO-1001). renameExisting=true ho to purane employees ki ID bhi nayi prefix me badal jaati hai.
router.put('/', requireRole('admin'), express.json({ limit: '3mb' }), async (req, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ error: 'Company ka naam likho' });

    const c = await Company.findOne({ id: req.auth.companyId });
    if (!c) return res.status(404).json({ error: 'Company nahi mili' });
    c.name = name;
    if (b.removeLogo) {
      c.logoData = undefined;
      c.logoMime = undefined;
    } else if (b.logoBase64) {
      if (!LOGO_MIME.includes(b.logoMime)) return res.status(400).json({ error: 'Logo PNG, JPG ya WEBP hona chahiye' });
      const buf = Buffer.from(String(b.logoBase64).replace(/^data:[^;]+;base64,/, ''), 'base64');
      if (buf.length === 0 || buf.length > MAX_LOGO) return res.status(400).json({ error: 'Logo 1 MB se chhota hona chahiye' });
      c.logoData = buf;
      c.logoMime = b.logoMime;
    }
    // Company short name (Employee ID ka shuruaat)
    let renamed = 0;
    let skipped = 0;
    if (b.empPrefix !== undefined && b.empPrefix !== null) {
      const prefix = String(b.empPrefix).toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!/^[A-Z0-9]{2,10}$/.test(prefix)) {
        return res.status(400).json({ error: 'Short name 2 se 10 akshar/number ka hona chahiye (jaise RAJASHI)' });
      }
      const oldPrefix = c.empPrefix || 'EMP';
      c.empPrefix = prefix;
      if (b.renameExisting) {
        const out = await runWithTenant(c.id, async () => {
          const emps = await Employee.find({}, 'id empId fullName');
          const plan = new Map(); // employee id -> nayi empId
          const taken = new Set();
          const changers = [];
          for (const e of emps) {
            const m = /(\d+)\s*$/.exec(String(e.empId || ''));
            const next = m ? `${prefix}-${m[1]}` : null;
            if (next && next !== e.empId) changers.push({ e, next });
            else taken.add(e.empId);
          }
          let sk = 0;
          for (const { e, next } of changers) {
            if (taken.has(next)) {
              sk += 1; // isi number ki ID pehle se kisi aur ke paas hai, isko nahi chhedte
              continue;
            }
            taken.add(next);
            plan.set(e.id, next);
          }
          for (const [id, next] of plan) await Employee.updateOne({ id }, { $set: { empId: next } });
          if (plan.size > 0) {
            try {
              await AuditLogEntry.create({
                id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }),
                actor: 'Admin Console',
                role: 'Admin',
                action: 'EMP_ID_PREFIX_CHANGE',
                entity: 'Company',
                entityId: c.id,
                details: `Employee ID ka shuruaat ${oldPrefix} se ${prefix} kiya. ${plan.size} employees ki ID badli${sk ? `, ${sk} ki ID same number ke kaaran nahi badli` : ''}.`,
                ipAddress: '-',
              });
            } catch (e) {
              // audit fail ho to bhi kaam na rukey
            }
          }
          return { n: plan.size, sk };
        });
        renamed = out.n;
        skipped = out.sk;
      }
    }
    c.updatedAt = new Date().toISOString();
    await c.save();
    res.json({ ...publicInfo(c), renamedEmployees: renamed, skippedEmployees: skipped });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
