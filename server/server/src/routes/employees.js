// const express = require('express');
// const router = express.Router();
// const Employee = require('../models/Employee');

// // GET /api/employees - list all
// router.get('/', async (req, res) => {
//   const employees = await Employee.find().sort({ empId: 1 });
//   res.json(employees);
// });

// // POST /api/employees - add new employee
// router.post('/', async (req, res) => {
//   try {
//     const employee = await Employee.create(req.body);
//     res.status(201).json(employee);
//   } catch (err) {
//     res.status(400).json({ error: err.message });
//   }
// });

// // PUT /api/employees/:id/status - activate/deactivate
// router.put('/:id/status', async (req, res) => {
//   const { status, reason } = req.body; // 'ACTIVE' | 'INACTIVE'
//   const employee = await Employee.findOneAndUpdate(
//     { id: req.params.id },
//     { status },
//     { new: true }
//   );
//   if (!employee) return res.status(404).json({ error: 'Employee not found' });
//   res.json(employee);
// });

// module.exports = router;


const express = require('express');
const router = express.Router();
const Employee = require('../models/Employee');
const Company = require('../models/Company');
const AttendanceRecord = require('../models/AttendanceRecord');
const LeaveRequest = require('../models/LeaveRequest');
const RegularizationRequest = require('../models/RegularizationRequest');
const ExpenseClaim = require('../models/ExpenseClaim');
const AuditLogEntry = require('../models/AuditLogEntry');
const EmployeeDocument = require('../models/EmployeeDocument');
const SalarySlip = require('../models/SalarySlip');
const EmployeePhoto = require('../models/EmployeePhoto');
const Office = require('../models/Office');
const Shift = require('../models/Shift');
const { ensureDefaultShifts } = require('../utils/defaultShifts');
const { getBalance } = require('../utils/leaveBalance');
const { todayIST } = require('../utils/time');
const { hashPassword, generatePassword } = require('../utils/password');
const { seal, open: openVault } = require('../utils/passwordVault');
const { broadcastAdmin, sendToEmployee } = require('../utils/realtime');

async function audit(action, employee, details) {
  try {
    await AuditLogEntry.create({
      id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }),
      actor: 'Admin Console',
      role: 'Admin',
      action,
      entity: 'Employee',
      entityId: employee.id,
      details,
      ipAddress: '-',
    });
  } catch (e) {
    // audit fail ho to bhi asli kaam rukna nahi chahiye
  }
}

// GET /api/employees/documents-summary -> sabhi employees ke documents ki list (file ka data nahi, sirf naam / type)
// "All Employee Details" table ke liye (ek hi request me). Admin ya jise Employee Details ka access ho.
router.get('/documents-summary', async (req, res) => {
  try {
    if (req.portal && !(req.portal.permissions && req.portal.permissions.employees)) {
      return res.status(403).json({ error: 'Documents dekhne ke liye Employee Details ka access chahiye' });
    }
    res.json(await EmployeeDocument.find({}, '-data').sort({ createdAt: 1 }).lean());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/employees - sab employees
// Staff (admin ka diya hua access) ko login password / ID kabhi nahi milta, kisi bhi response me.
// Pehchan / bank / salary tabhi jab uske paas Employee Details (ya salary ke liye Salary Slip) ka access ho.
function forStaff(employee, perms) {
  const e = employee.toObject ? employee.toObject() : { ...employee };
  const has = (m) => Boolean(perms && perms[m]);
  delete e.password;
  delete e.loginId;
  if (!has('employees')) {
    for (const k of ['aadhaar', 'pan', 'uan', 'education', 'deactivationReason']) delete e[k];
    if (!has('salaryslip')) {
      for (const k of ['bankAccount', 'bankName', 'ifsc', 'ctcAnnual', 'basicMonthly', 'hraMonthly', 'specialAllowanceMonthly', 'trainingStipendMonthly']) delete e[k];
    }
  }
  return e;
}
router.use((req, res, next) => {
  if (!req.portal) return next();
  const send = res.json.bind(res);
  res.json = (body) => {
    const fix = (o) => (o && typeof o === 'object' && o.empId !== undefined ? forStaff(o, req.portal.permissions) : o);
    return send(Array.isArray(body) ? body.map(fix) : fix(body));
  };
  next();
});

// GET /api/employees - sab employees
router.get('/', async (req, res) => {
  try {
    res.json(await Employee.find().sort({ empId: 1 }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees - naya employee
router.post('/', async (req, res) => {
  try {
    await ensureDefaultShifts(); // First / Second shift company me pakki ho
    const body = { ...req.body };
    delete body.passwordEnc; // client ye field nahi bhej sakta
    // Employee ID hamesha company ke short name se banti hai (jaise MYCO-1001).
    // Client se galat / undefined / purana prefix aaye to bhi yahan sahi ho jati hai.
    const company = await Company.findOne({ id: req.auth.companyId }, 'empPrefix');
    const prefix = (company && company.empPrefix) || 'EMP';
    if (!new RegExp(`^${prefix}-\\d+$`).test(String(body.empId || ''))) {
      const all = await Employee.find({}, 'empId');
      const used = new Set(all.map((e) => e.empId));
      const m = /(\d+)\s*$/.exec(String(body.empId || ''));
      let n = m ? parseInt(m[1], 10) : 0;
      if (!n || used.has(`${prefix}-${n}`)) {
        n = Math.max(1000, ...all.map((e) => parseInt(String(e.empId).replace(/\D/g, ''), 10) || 0)) + 1;
      }
      body.empId = `${prefix}-${n}`;
    }
    // Password plain text me kabhi save nahi hota: hash karke rakhte hain
    const plainPassword = String(body.password || '');
    if (plainPassword.length < 8) return res.status(400).json({ error: 'Password kam se kam 8 akshar ka rakho' });
    body.password = await hashPassword(plainPassword);
    body.passwordEnc = seal(plainPassword); // admin ko dikhane ke liye encrypted copy
    const employee = await Employee.create(body);
    res.status(201).json(employee); // password (hash bhi) response me nahi jata
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/employees/:id/leave-balance?year=2026 -> quota, li hui, pending aur bachi leave
router.get('/:id/leave-balance', async (req, res) => {
  try {
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    const year = /^\d{4}$/.test(String(req.query.year || '')) ? req.query.year : todayIST().slice(0, 4);
    res.json(await getBalance(employee, year));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/employees/:id/transfer  { officeId, shiftId?, reportingManager?, reason? }
// Employee ek branch se doosre me: ab usi branch ke radius me attendance lagegi aur wahi ke roster me dikhega.
router.put('/:id/transfer', async (req, res) => {
  try {
    const { officeId, shiftId, reportingManager, reason } = req.body || {};
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    if (employee.status === 'INACTIVE') return res.status(400).json({ error: 'Deactivated employee ka transfer nahi ho sakta' });

    const newOffice = await Office.findOne({ id: officeId });
    if (!newOffice) return res.status(404).json({ error: 'Naya office/branch nahi mila' });
    if (employee.officeId === newOffice.id) return res.status(400).json({ error: 'Employee pehle se isi branch me hai' });

    await ensureDefaultShifts();
    if (shiftId && !(await Shift.findOne({ id: shiftId }))) {
      return res.status(404).json({ error: 'Shift nahi mili' });
    }

    // Abhi office me check-in hai to beech me branch badalne se attendance bigad jayegi
    const today = await AttendanceRecord.findOne({ employeeId: employee.id, date: todayIST() });
    if (today && today.checkInTime && !today.checkOutTime && ['PRESENT', 'ON_BREAK', 'ON_DUTY'].includes(today.status)) {
      return res.status(409).json({ error: 'Employee abhi office me check-in hai. Check-out ke baad transfer karo.' });
    }

    const oldOffice = await Office.findOne({ id: employee.officeId });
    employee.transferHistory.push({
      date: todayIST(),
      fromOfficeId: employee.officeId,
      fromOfficeName: oldOffice ? oldOffice.name : '',
      toOfficeId: newOffice.id,
      toOfficeName: newOffice.name,
      reason: String(reason || '').slice(0, 300),
    });
    employee.officeId = newOffice.id;
    employee.branch = newOffice.city;
    if (shiftId) employee.shiftId = shiftId;
    if (reportingManager && String(reportingManager).trim()) employee.reportingManager = String(reportingManager).trim();
    await employee.save();

    // Aaj ka record naye branch ke naam par (purane din purane branch ke hi rahenge)
    if (today) {
      today.officeId = newOffice.id;
      if (shiftId) today.shiftId = shiftId;
      await today.save();
      broadcastAdmin('attendance', { record: today.toObject() });
    }

    await audit(
      'EMPLOYEE_TRANSFER',
      employee,
      `Transfer: ${employee.fullName} (${employee.empId}) ${oldOffice ? oldOffice.name : '-'} -> ${newOffice.name}${reason ? `. Reason: ${reason}` : ''}`
    );
    sendToEmployee(employee.id, 'profile-updated', {}); // employee ka app naya branch turant le le
    res.json(employee);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/employees/:id/status - ID activate / deactivate (profile bani rehti hai)
router.put('/:id/status', async (req, res) => {
  try {
    const { status, reason } = req.body || {};
    if (!['ACTIVE', 'INACTIVE'].includes(status)) {
      return res.status(400).json({ error: "status 'ACTIVE' ya 'INACTIVE' hona chahiye" });
    }
    const update = { status, deactivationReason: status === 'INACTIVE' ? reason || '' : '' };
    const employee = await Employee.findOneAndUpdate({ id: req.params.id }, update, { new: true });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    res.json(employee);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/employees/:id - admin kisi bhi employee ki details badal sakta hai (naam, post, shift, salary, bank...)
// Jo field body me aati hai wahi badalti hai. Login ID / password / branch yahan nahi badalte
// (branch ke liye Transfer, password ke liye alag flow). Har badlav Audit Log me likha jata hai.
const EDIT_PAN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const EDIT_IFSC = /^[A-Z]{4}0[A-Z0-9]{6}$/;
router.put('/:id', async (req, res) => {
  try {
    const b = req.body || {};
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });

    const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
    const str = (v, max = 200) => String(v === null || v === undefined ? '' : v).trim().slice(0, max);
    const changes = [];
    const setField = (key, val, label) => {
      const old = employee[key] === undefined || employee[key] === null ? '' : employee[key];
      if (old !== val) {
        changes.push(`${label}: ${old === '' ? '-' : old} -> ${val === '' ? '-' : val}`);
        employee[key] = val;
      }
    };

    if (b.fullName !== undefined) {
      const v = str(b.fullName, 120);
      if (!v) throw bad('Naam khali nahi ho sakta');
      setField('fullName', v, 'Naam');
    }
    if (b.email !== undefined) {
      const v = str(b.email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw bad('Email sahi nahi hai');
      setField('email', v, 'Email');
    }
    if (b.phone !== undefined) setField('phone', str(b.phone, 30), 'Phone');
    if (b.designation !== undefined) {
      const v = str(b.designation, 120);
      if (!v) throw bad('Post (Designation) khali nahi ho sakti');
      setField('designation', v, 'Post');
    }
    if (b.department !== undefined) setField('department', str(b.department, 120), 'Department');
    if (b.reportingManager !== undefined) setField('reportingManager', str(b.reportingManager, 120), 'Reporting Manager');
    if (b.joiningDate !== undefined) {
      const v = str(b.joiningDate, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw bad('Joining date sahi nahi hai');
      setField('joiningDate', v, 'Joining Date');
    }
    if (b.workType !== undefined) {
      if (!['IN_OFFICE', 'FIELD_WORK'].includes(b.workType)) throw bad('Work type galat hai');
      setField('workType', b.workType, 'Work Type');
    }
    if (b.empId !== undefined) {
      const v = str(b.empId, 30);
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,29}$/.test(v)) throw bad('Employee ID me sirf akshar, number, - ya _ ho sakte hain');
      if (v !== employee.empId && (await Employee.findOne({ empId: v, id: { $ne: employee.id } }))) {
        return res.status(409).json({ error: `Employee ID ${v} kisi aur employee ke paas pehle se hai` });
      }
      setField('empId', v, 'Employee ID');
    }

    let shiftChanged = false;
    if (b.shiftId !== undefined && b.shiftId !== employee.shiftId) {
      await ensureDefaultShifts();
      const shift = await Shift.findOne({ id: b.shiftId });
      if (!shift) return res.status(404).json({ error: 'Shift nahi mili' });
      const oldShift = await Shift.findOne({ id: employee.shiftId });
      changes.push(`Shift: ${oldShift ? oldShift.name : '-'} -> ${shift.name}`);
      employee.shiftId = shift.id;
      shiftChanged = true;
    }

    // Salary: basic se HRA (50%) aur special (40%) apne aap nikalte hain, jaise naye employee me
    if (b.basicMonthly !== undefined) {
      const n = Math.round(Number(b.basicMonthly));
      if (!Number.isFinite(n) || n < 0 || n > 10000000) throw bad('Basic salary sahi likho');
      if (n !== employee.basicMonthly) {
        const hra = Math.round(n * 0.5);
        const special = Math.round(n * 0.4);
        changes.push(`Basic Salary: ${employee.basicMonthly ?? '-'} -> ${n}`);
        employee.basicMonthly = n;
        employee.hraMonthly = hra;
        employee.specialAllowanceMonthly = special;
        employee.ctcAnnual = (n + hra + special) * 12;
      }
    }

    if (b.leaveQuota && typeof b.leaveQuota === 'object') {
      const q = {};
      for (const k of ['CASUAL', 'SICK', 'EARNED']) {
        const n = Math.round(Number(b.leaveQuota[k]));
        if (!Number.isFinite(n) || n < 0 || n > 365) throw bad('Leave ke din 0 se 365 ke beech likho');
        q[k] = n;
      }
      const o = employee.leaveQuota || {};
      if (o.CASUAL !== q.CASUAL || o.SICK !== q.SICK || o.EARNED !== q.EARNED) {
        changes.push(`Leave Quota: C${o.CASUAL ?? '-'}/S${o.SICK ?? '-'}/E${o.EARNED ?? '-'} -> C${q.CASUAL}/S${q.SICK}/E${q.EARNED}`);
        employee.leaveQuota = q;
      }
    }

    // Bank / ID details (khali chhodna allowed hai)
    if (b.bankName !== undefined) setField('bankName', str(b.bankName, 100), 'Bank');
    if (b.bankAccount !== undefined) {
      const v = str(b.bankAccount, 20);
      if (v && !/^\d{6,18}$/.test(v)) throw bad('Bank account number sahi nahi hai (6-18 ank)');
      setField('bankAccount', v, 'Account No');
    }
    if (b.ifsc !== undefined) {
      const v = str(b.ifsc, 11).toUpperCase();
      if (v && !EDIT_IFSC.test(v)) throw bad('IFSC code sahi nahi hai (jaise HDFC0001234)');
      setField('ifsc', v, 'IFSC');
    }
    if (b.pan !== undefined) {
      const v = str(b.pan, 10).toUpperCase();
      if (v && !EDIT_PAN.test(v)) throw bad('PAN sahi nahi hai (jaise ABCDE1234F)');
      setField('pan', v, 'PAN');
    }
    if (b.aadhaar !== undefined) {
      const v = str(b.aadhaar, 20).replace(/\s/g, '');
      if (v && !/^\d{12}$/.test(v)) throw bad('Aadhaar number 12 ank ka hona chahiye');
      setField('aadhaar', v, 'Aadhaar');
    }
    if (b.uan !== undefined) setField('uan', str(b.uan, 20), 'UAN');

    if (Array.isArray(b.education)) {
      const edu = b.education
        .slice(0, 10)
        .map((r) => ({ degree: str(r && r.degree, 120), institute: str(r && r.institute, 160), year: str(r && r.year, 10) }))
        .filter((r) => r.degree || r.institute || r.year);
      if (JSON.stringify(edu) !== JSON.stringify((employee.education || []).map((r) => ({ degree: r.degree || '', institute: r.institute || '', year: r.year || '' })))) {
        changes.push('Padhai ki details badli');
        employee.education = edu;
      }
    }

    if (changes.length === 0) return res.json(employee); // kuch badla nahi
    await employee.save();

    // Shift badli to aaj ka record bhi nayi shift par (purane din purani shift ke hi rahenge)
    if (shiftChanged) {
      const today = await AttendanceRecord.findOne({ employeeId: employee.id, date: todayIST() });
      if (today && !today.checkOutTime) {
        today.shiftId = employee.shiftId;
        await today.save();
        broadcastAdmin('attendance', { record: today.toObject() });
      }
    }

    await audit('EMPLOYEE_EDIT', employee, `Details badli: ${employee.fullName} (${employee.empId}) | ${changes.join(' | ')}`);
    sendToEmployee(employee.id, 'profile-updated', {}); // employee ke app me bhi naya naam / shift turant
    res.json(employee);
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// GET /api/employees/:id/password -> admin "दिखाओ" dabaye to employee ka login password dikhata hai (sirf admin, har baar audit me likha jata hai)
router.get('/:id/password', async (req, res) => {
  try {
    if (!req.auth || req.auth.role !== 'admin') {
      return res.status(403).json({ error: 'Password sirf admin dekh sakta hai' });
    }
    const employee = await Employee.findOne({ id: req.params.id }).select('+passwordEnc');
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    if (!employee.passwordEnc) {
      return res.status(404).json({ error: 'Is employee ka purana password dikhaya nahi ja sakta. "नया पासवर्ड बनाओ" dabao.', code: 'NO_COPY' });
    }
    let password;
    try {
      password = openVault(employee.passwordEnc);
    } catch {
      return res.status(404).json({ error: 'Password khul nahi paaya (secret badal gaya ho sakta hai). "नया पासवर्ड बनाओ" dabao.', code: 'NO_COPY' });
    }
    await audit('EMPLOYEE_EDIT', employee, `Admin ne login password dekha: ${employee.fullName} (${employee.empId})`);
    res.set('Cache-Control', 'no-store');
    res.json({ password });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/employees/:id/reset-password -> naya mazboot password banata hai (sirf admin). Wo password sirf isi jawab me dikhta hai.
router.post('/:id/reset-password', async (req, res) => {
  try {
    if (!req.auth || req.auth.role !== 'admin') {
      return res.status(403).json({ error: 'Password reset sirf admin kar sakta hai' });
    }
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });
    const password = generatePassword();
    await Employee.updateOne({ id: employee.id }, { $set: { password: await hashPassword(password), passwordEnc: seal(password) } });
    await audit('EMPLOYEE_EDIT', employee, `Login password reset kiya: ${employee.fullName} (${employee.empId})`);
    res.json({ password });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/employees/:id?confirm=<Employee ID>
// Employee ki poori profile + uska attendance, leave, regularization, expense record hamesha ke liye hat jata hai.
// confirm me us employee ki sahi Employee ID (jaise ACME-1010) dena zaroori hai, taaki galti se delete na ho.
router.delete('/:id', async (req, res) => {
  try {
    if (req.auth.role !== 'admin') return res.status(403).json({ error: 'Employee delete sirf owner (admin) kar sakta hai' });
    const employee = await Employee.findOne({ id: req.params.id });
    if (!employee) return res.status(404).json({ error: 'Employee nahi mila' });

    const confirm = String(req.query.confirm || '').trim().toLowerCase();
    if (confirm !== String(employee.empId).trim().toLowerCase()) {
      return res.status(400).json({ error: 'Confirmation ke liye sahi Employee ID likho' });
    }

    // Pehle uske records, phir profile
    await EmployeeDocument.deleteMany({ employeeId: employee.id });
    await SalarySlip.deleteMany({ employeeId: employee.id });
    await EmployeePhoto.deleteMany({ employeeId: employee.id });
    const [att, leaves, regs, exps] = await Promise.all([
      AttendanceRecord.deleteMany({ employeeId: employee.id }),
      LeaveRequest.deleteMany({ employeeId: employee.id }),
      RegularizationRequest.deleteMany({ employeeId: employee.id }),
      ExpenseClaim.deleteMany({ employeeId: employee.id }),
    ]);
    await Employee.deleteOne({ id: employee.id });

    const deleted = {
      attendance: att.deletedCount || 0,
      leaves: leaves.deletedCount || 0,
      regularizations: regs.deletedCount || 0,
      expenses: exps.deletedCount || 0,
    };
    await audit(
      'EMPLOYEE_DELETE',
      employee,
      `Employee delete: ${employee.fullName} (${employee.empId}). Records hate: attendance ${deleted.attendance}, leave ${deleted.leaves}, regularization ${deleted.regularizations}, expense ${deleted.expenses}`
    );
    res.json({ ok: true, deleted });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
