const { verify } = require('../utils/token');
const Employee = require('../models/Employee');
const PortalUser = require('../models/PortalUser');
const { levelOf } = require('../utils/portalAccess');
const { runWithTenant, tenantScope } = require('../utils/tenant');

function readAuth(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/i);
  const auth = m ? verify(m[1]) : null;
  // Purane token (company ke bina) ab nahi chalenge: dobara login karna hoga
  return auth && auth.companyId ? auth : null;
}

// Login zaroori, aur role in me se koi ek ho
function requireRole(...roles) {
  return (req, res, next) => {
    const auth = readAuth(req);
    if (!auth) return res.status(401).json({ error: 'Login zaroori hai' });
    if (!roles.includes(auth.role)) return res.status(403).json({ error: 'Is kaam ki permission nahi hai' });
    req.auth = auth;
    next();
  };
}

// Role & Access: admin (owner) hamesha andar. 'staff' (admin ne jise access diya) sirf wahi jo uski permissions me hai.
// spec = 'employees'  ya  { read: [...modules], write: [...modules] }   ('*' = koi bhi ek section ka access ho)
// spec.writeNeeds = 'view' => badalne wale kaam ke liye bhi sirf 'view' kaafi (jaise apna khud ka email connect karna)
// spec = null => sirf login + ACTIVE hona dekhta hai. GET = dekhna (view), baaki = badalna (edit).
// Permissions har request par database se taaza padhte hain, taaki access hatate hi turant band ho.
function guard(spec, { ownerOnly = false } = {}) {
  const s = spec === null ? null : typeof spec === 'string' ? { read: [spec], write: [spec] } : spec;
  return async (req, res, next) => {
    const auth = readAuth(req);
    if (!auth) return res.status(401).json({ error: 'Login zaroori hai' });
    if (auth.role === 'admin') {
      req.auth = auth;
      return next();
    }
    if (auth.role !== 'staff' || ownerOnly) return res.status(403).json({ error: 'Is kaam ki permission nahi hai' });
    try {
      const user = await runWithTenant(auth.companyId, async () => await PortalUser.findOne({ id: auth.portalUserId }));
      if (!user || user.status !== 'ACTIVE') return res.status(401).json({ error: 'Aapka access band kar diya gaya hai. Admin se baat karo.' });
      if (s) {
        const need = ['GET', 'HEAD', 'OPTIONS'].includes(req.method) ? 1 : s.writeNeeds === 'view' ? 1 : 2;
        const list = need === 1 ? s.read : s.write;
        const perms = user.permissions || {};
        const ok = list.includes('*') ? Object.values(perms).some((v) => levelOf(v) >= 1) : list.some((m) => levelOf(perms[m]) >= need);
        if (!ok) {
          return res.status(403).json({ error: need === 1 ? 'Aapko ye dekhne ki permission nahi hai (Role & Access)' : 'Aapko isme badlav (edit) karne ki permission nahi hai (Role & Access)' });
        }
      }
      req.auth = auth;
      req.portal = user;
      next();
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  };
}

// /api/attendance: admin sab dekh sakta hai. Employee sirf /<apni id>/... chhu sakta hai.
function attendanceGuard(req, res, next) {
  const auth = readAuth(req);
  if (!auth) return res.status(401).json({ error: 'Login zaroori hai' });
  req.auth = auth;
  if (auth.role === 'admin') return next();
  if (auth.role === 'staff') return staffAttendance(req, res, next);
  const first = req.path.split('/').filter(Boolean)[0];
  if (auth.role === 'employee' && first && first === auth.employeeId) return next();
  return res.status(403).json({ error: 'Aap sirf apna attendance dekh ya badal sakte ho' });
}

const staffAttendance = guard({ read: ['roster', 'monthly', 'map', 'visits', 'employees', 'approvals'], write: ['roster'] });
const staffRequests = guard({ read: ['approvals'], write: ['approvals'] });

// /api/leaves aur /api/regularizations: sab kuch admin ka.
// Employee sirf apni nayi request daal sakta hai (POST), aur wo bhi sirf apne naam se.
async function requestsGuard(req, res, next) {
  const auth = readAuth(req);
  if (!auth) return res.status(401).json({ error: 'Login zaroori hai' });
  req.auth = auth;
  if (auth.role === 'admin') return next();
  if (auth.role === 'staff') return staffRequests(req, res, next);
  if (auth.role === 'employee' && req.method === 'POST' && req.path === '/') {
    try {
      const emp = await runWithTenant(auth.companyId, async () => await Employee.findOne({ id: auth.employeeId }));
      if (!emp || emp.status === 'INACTIVE') return res.status(403).json({ error: 'Aapki ID band hai' });
      req.body = { ...(req.body || {}), employeeId: emp.id, employeeName: emp.fullName };
      return next();
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }
  return res.status(403).json({ error: 'Is kaam ki permission nahi hai' });
}

module.exports = { readAuth, requireRole, guard, attendanceGuard, requestsGuard, tenantScope };
