const express = require('express');
const router = express.Router();
const AttendanceRecord = require('../models/AttendanceRecord');
const { todayIST, nowTimeIST, minutesNowIST, parseClock, EARLY_CHECKIN_MINUTES, fmtClock } = require('../utils/time');
const Shift = require('../models/Shift');
const { processPing, markSignalLost } = require('../utils/geofence');
const { broadcastAdmin } = require('../utils/realtime');
const Employee = require('../models/Employee');
const LeaveRequest = require('../models/LeaveRequest');
const { WEEKLY_OFF } = require('../utils/weeklyOff');
const { holidayInfo, offDaysBetween } = require('../utils/holidays');

// GET /api/attendance?date=2026-10-14  -> us din ke saare records (default: aaj, IST)
router.get('/', async (req, res) => {
  try {
    const date = req.query.date || todayIST();
    res.json(await AttendanceRecord.find({ date }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/monthly/2026-10 -> us mahine ke saare employees ke saare records
// (NOTE: ye '/:employeeId' se PEHLE hona chahiye, warna "monthly" ko employee id samajh liya jayega)
router.get('/monthly/:month', async (req, res) => {
  try {
    const { month } = req.params;
    if (!/^\d{4}-\d{2}$/.test(month)) {
      return res.status(400).json({ error: 'Month format YYYY-MM hona chahiye' });
    }
    res.json(await AttendanceRecord.find({ date: { $regex: `^${month}-` } }).sort({ date: 1 }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Kisi bhi date range (from..to, dono shamil, YYYY-MM-DD) ka har employee ka hisaab:
// kitne din aaya, late, half day, leave (approved), absent, total hours
async function buildSummary(from, to) {
  const [employees, records, leaves, isOff] = await Promise.all([
    Employee.find({}, 'id status').lean(),
    AttendanceRecord.find({ date: { $gte: from, $lte: to } }).lean(),
    LeaveRequest.find({ status: 'APPROVED', startDate: { $lte: to }, endDate: { $gte: from } }).lean(),
    offDaysBetween(from, to), // holiday + weekly off
  ]);

  const CAME = ['PRESENT', 'ON_DUTY', 'HALF_DAY', 'CHECKED_OUT', 'ON_BREAK'];
  const out = new Map(
    employees.map((e) => [e.id, { employeeId: e.id, came: 0, late: 0, half: 0, absent: 0, leave: 0, minutes: 0, outMinutes: 0 }])
  );

  for (const r of records) {
    const row = out.get(r.employeeId);
    if (!row) continue;
    const came = Boolean(r.checkInTime) || CAME.includes(r.status);
    if (!came && isOff(r.date)) continue; // holiday par absent / schedule gina hi nahi jata
    if (came) row.came += 1;
    if (came && r.isLate) row.late += 1; // late sirf unka jo aaye the
    if (r.status === 'HALF_DAY') row.half += 1;
    if (r.status === 'ABSENT') row.absent += 1;
    row.minutes += r.workingMinutes || 0;
    row.outMinutes += r.totalOutMinutes || 0;
  }

  // Approved leave ke din (sirf is range ke, weekly off chhod kar)
  for (const l of leaves) {
    const row = out.get(l.employeeId);
    if (!row) continue;
    const lf = l.startDate > from ? l.startDate : from;
    const lt = l.endDate < to ? l.endDate : to;
    let days = 0;
    for (let d = new Date(`${lf}T00:00:00Z`), end = new Date(`${lt}T00:00:00Z`), i = 0; d <= end && i < 400; d.setUTCDate(d.getUTCDate() + 1), i += 1) {
      if (!isOff(d.toISOString().slice(0, 10))) days += 1;
    }
    row.leave += l.isHalfDay && l.startDate === l.endDate ? Math.min(days, 1) * 0.5 : days;
  }

  return [...out.values()];
}

const isDate = (s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(s || '');

// GET /api/attendance/summary-range?from=2026-10-05&to=2026-10-20 -> us date range ka hisaab
// (NOTE: ye '/:employeeId' se PEHLE hona chahiye)
router.get('/summary-range', async (req, res) => {
  try {
    const { from, to } = req.query;
    if (!isDate(from) || !isDate(to)) return res.status(400).json({ error: 'from aur to date YYYY-MM-DD format me chahiye' });
    if (from > to) return res.status(400).json({ error: 'From date, To date se baad ki nahi ho sakti' });
    const days = (new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000 + 1;
    if (days > 366) return res.status(400).json({ error: 'Ek baar me adhiktam 1 saal ka range chuniye' });
    res.json(await buildSummary(from, to));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/summary/2026-10 -> har employee ka mahine ka hisaab
// (NOTE: ye '/:employeeId' se PEHLE hona chahiye)
router.get('/summary/:month', async (req, res) => {
  try {
    const { month } = req.params;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return res.status(400).json({ error: 'Month format YYYY-MM hona chahiye' });
    const [y, m] = month.split('-').map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    res.json(await buildSummary(`${month}-01`, `${month}-${String(lastDay).padStart(2, '0')}`));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/attendance/:employeeId -> ek employee ki poori history
router.get('/:employeeId', async (req, res) => {
  try {
    res.json(await AttendanceRecord.find({ employeeId: req.params.employeeId }).sort({ date: -1 }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/attendance/:employeeId/today -> aaj ka record save (manual check-in, break, client visit)
router.put('/:employeeId/today', async (req, res) => {
  try {
    const date = todayIST();
    const employeeId = req.params.employeeId;

    // ===== EMPLOYEE khud (mobile app) =====
    // Employee ki bheji body par bharosa nahi: wo sirf (1) check-in ki maang aur (2) break shuru / khatam kar sakta hai.
    // Check-in ka faisla server khud karta hai (office radius, shift time, holiday sab check hota hai), status / time / late
    // jaisi cheezein employee nahi badal sakta.
    if (req.auth && req.auth.role === 'employee') {
      const b = req.body || {};
      const prev = await AttendanceRecord.findOne({ employeeId, date });
      const checkedIn = Boolean(prev && prev.checkInTime);

      if (!checkedIn && b.status === 'PRESENT') {
        const lat = Number(b.checkInLat);
        const lng = Number(b.checkInLng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
          return res.status(400).json({ error: 'Location nahi mili. Phone ki Location (GPS) ON karo.' });
        }
        const r = await processPing(employeeId, { latitude: lat, longitude: lng, accuracy: Number(b.checkInAccuracy) || 0, manual: true });
        if (r && r.record && r.record.checkInTime) return res.json(r.record);
        let msg = 'Abhi check-in nahi ho paaya. Thodi der baad try karo.';
        if (r && r.reason === 'HOLIDAY') msg = `Aaj ${(r.holiday && r.holiday.name) || 'holiday'} hai. Holiday par attendance nahi lagti.`;
        else if (r && r.ignored === 'BEFORE_SHIFT') msg = 'Aapki shift abhi shuru nahi hui. Shift ke time par check-in hoga.';
        else if (r && r.ignored === 'AFTER_HOURS') msg = 'Aapki shift khatam ho chuki hai, ab check-in nahi hota. Galti ho to Regularize karo.';
        else if (r && r.ignored === 'LOW_ACCURACY') msg = 'GPS ki location saaf nahi hai. Khuli jagah aakar phir try karo.';
        else if (r && r.inside === false) msg = 'Aap office ke radius ke bahar ho. Office me aate hi attendance apne aap lag jayegi.';
        return res.status(409).json({ error: msg, record: r && r.record ? r.record : undefined });
      }

      if (!prev) {
        // Abhi koi record nahi aur check-in ki maang bhi nahi: kuch nahi badalta
        return res.status(409).json({ error: 'Aaj ka attendance record abhi nahi bana. Office ke radius me aate hi ban jayega.' });
      }

      // Break: PRESENT / ON_DUTY -> ON_BREAK, aur ON_BREAK -> PRESENT. Aur kuch nahi.
      if (checkedIn && !prev.checkOutTime) {
        if (b.status === 'ON_BREAK' && ['PRESENT', 'ON_DUTY'].includes(prev.status)) prev.status = 'ON_BREAK';
        else if (b.status === 'PRESENT' && prev.status === 'ON_BREAK') prev.status = 'PRESENT';
      }
      // Naye events sirf break ke, aur sirf wo jo server ke paas pehle se nahi hain (id se pehchan)
      const known = new Set((prev.events || []).map((e) => e.id));
      const ALLOWED = ['BREAK_START', 'BREAK_END'];
      const add = (Array.isArray(b.events) ? b.events : [])
        .filter((e) => e && typeof e === 'object' && ALLOWED.includes(e.eventType) && e.id && !known.has(e.id))
        .slice(0, 10)
        .map((e) => ({
          id: String(e.id).slice(0, 60),
          timestamp: String(e.timestamp || nowTimeIST()).slice(0, 20),
          eventType: e.eventType,
          latitude: Number.isFinite(Number(e.latitude)) ? Number(e.latitude) : undefined,
          longitude: Number.isFinite(Number(e.longitude)) ? Number(e.longitude) : undefined,
          accuracy: Number.isFinite(Number(e.accuracy)) ? Number(e.accuracy) : undefined,
          note: String(e.note || '').slice(0, 200),
        }));
      if (add.length) prev.events.push(...add);
      await prev.save();
      broadcastAdmin('attendance', { record: prev.toObject() });
      return res.json(prev);
    }

    // ===== Admin / staff =====
    // Holiday / weekly off par attendance nahi lagti (jo pehle se check-in hai uska break/checkout chalta rahega)
    const hol = await holidayInfo(date);
    if (hol.isHoliday) {
      const already = await AttendanceRecord.findOne({ employeeId, date }, 'checkInTime').lean();
      if (!(already && already.checkInTime)) {
        return res.status(409).json({ error: `Aaj ${hol.name} hai. Holiday par attendance nahi lagti.`, holiday: hol });
      }
    }
    // Check-in sirf employee ki apni shift ke time se (thoda pehle se) shuru hota hai
    if (req.body && req.body.checkInTime) {
      const had = await AttendanceRecord.findOne({ employeeId: req.params.employeeId, date }, 'checkInTime').lean();
      if (!(had && had.checkInTime)) {
        const emp0 = await Employee.findOne({ id: req.params.employeeId }, 'shiftId').lean();
        const sh0 = emp0 ? await Shift.findOne({ id: emp0.shiftId }).lean() : null;
        const st0 = sh0 && !sh0.isOvernight ? parseClock(sh0.startTime) : null;
        if (st0 !== null && minutesNowIST() < st0 - EARLY_CHECKIN_MINUTES) {
          return res.status(409).json({
            error: `Aapki shift ${sh0.startTime} se shuru hoti hai. Check-in ${fmtClock(st0 - EARLY_CHECKIN_MINUTES)} ke baad hoga.`,
          });
        }
      }
    }
    const update = { ...req.body, employeeId: req.params.employeeId, date };
    // Ye fields server khud sambhalta hai, purana app-copy inhe overwrite na kare
    ['_id', 'createdAt', 'updatedAt', 'outsideSince', 'lastPingAt', 'lastLat', 'lastLng',
      'lastDistanceMeters', 'insideGeofence', 'clientVisit', 'clientVisits'].forEach((k) => delete update[k]);
    const record = await AttendanceRecord.findOneAndUpdate(
      { employeeId: req.params.employeeId, date },
      update,
      { new: true, upsert: true }
    );
    broadcastAdmin('attendance', { record: record.toObject() });
    res.json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/attendance/:employeeId/location-ping -> app ki live location (auto present/absent)
router.post('/:employeeId/signal-lost', async (req, res) => {
  try {
    res.json(await markSignalLost(req.params.employeeId, req.body?.note));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post('/:employeeId/location-ping', async (req, res) => {
  try {
    // Phone ki body me clientIp ho to hata do (employee "office Wi-Fi par hu" ka jhootha daava na kar sake)
    const { clientIp, ...ping } = req.body || {};
    res.json(await processPing(req.params.employeeId, ping));
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

// POST /api/attendance/:employeeId/call-log -> admin / staff ne employee ko call kiya (portal par "Call kiya" dikhta hai)
router.post('/:employeeId/call-log', async (req, res) => {
  try {
    if (req.auth && req.auth.role === 'employee') return res.status(403).json({ error: 'Ye sirf admin kar sakta hai' });
    const date = todayIST();
    const rec = await AttendanceRecord.findOne({ employeeId: req.params.employeeId, date });
    if (!rec) return res.status(404).json({ error: 'Aaj ka attendance record nahi mila' });
    const by = req.portal ? `${req.portal.name} (${req.portal.position})` : 'Admin';
    rec.lastCallAt = new Date();
    rec.lastCallBy = by;
    rec.callCount = (rec.callCount || 0) + 1;
    rec.events.push({ id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, timestamp: nowTimeIST(), eventType: 'CALL_LOGGED', note: `${by} ne employee ko call kiya (${rec.callCount} baar)` });
    await rec.save();
    broadcastAdmin('attendance', { record: rec.toObject(), reason: 'CALL_LOGGED' });
    res.json(rec);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/attendance/:employeeId/manual  { reason, date?, checkInTime?, checkOutTime? }
// SIRF ADMIN / admin ka diya staff (Role & Access 'roster' edit): kisi ka mobile kharab ho to manual PRESENT laga sakta hai.
// Karan (reason) likhna zaroori. Record me source='ADMIN' + manualReason save hota hai, taaki roster ke Verification me "Verified by Admin" dikhe.
router.post('/:employeeId/manual', async (req, res) => {
  try {
    // Employee apni hi ID se ye route chala ke khud ko present na kar sake
    if (!req.auth || !['admin', 'staff'].includes(req.auth.role)) {
      return res.status(403).json({ error: 'Manual attendance sirf admin laga sakta hai' });
    }
    const { employeeId } = req.params;
    const b = req.body || {};
    const reason = String(b.reason || '').trim();
    if (reason.length < 3) return res.status(400).json({ error: 'Manual present ka karan (reason) likhna zaroori hai' });

    const today = todayIST();
    const date = b.date || today;
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) return res.status(400).json({ error: 'Date galat hai' });
    if (date > today) return res.status(400).json({ error: 'Aage ki date ki attendance nahi lag sakti' });

    const emp = await Employee.findOne({ id: employeeId });
    if (!emp) return res.status(404).json({ error: 'Employee nahi mila' });
    if (emp.status === 'INACTIVE') return res.status(403).json({ error: 'Employee ID deactivate hai' });

    const existing = await AttendanceRecord.findOne({ employeeId, date });
    if (existing && existing.checkInTime) {
      return res.status(409).json({ error: `${date} ki attendance pehle se lagi hui hai (Check-in ${existing.checkInTime})` });
    }

    const shift = await Shift.findOne({ id: (existing && existing.shiftId) || emp.shiftId });
    const start = shift && !shift.isOvernight ? parseClock(shift.startTime) : null;
    const inStr = b.checkInTime || (date === today ? nowTimeIST() : (shift && shift.startTime) || '09:00 AM');
    const inMin = parseClock(inStr);
    if (inMin === null) return res.status(400).json({ error: 'Check-in time galat hai' });
    let outStr;
    let outMin = null;
    if (b.checkOutTime) {
      outStr = b.checkOutTime;
      outMin = parseClock(outStr);
      if (outMin === null) return res.status(400).json({ error: 'Check-out time galat hai' });
      if (outMin <= inMin) return res.status(400).json({ error: 'Check-out time, check-in time ke baad ka hona chahiye' });
    }

    const by = req.portal ? `${req.portal.name} (${req.portal.position})` : 'Admin';
    const ev = (type, time, note) => ({ id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, timestamp: time, eventType: type, latitude: 0, longitude: 0, accuracy: 0, note });
    const events = [ev('MANUAL_PRESENT', inStr, `Admin ne manually PRESENT lagayi. Karan: ${reason}`)];
    if (outStr) events.push(ev('CHECK_OUT', outStr, 'Admin ne manually check-out time bhara'));

    const set = {
      status: outStr ? 'CHECKED_OUT' : 'PRESENT',
      checkInTime: inStr,
      isLate: start !== null && inMin > start + ((shift && shift.gracePeriodMinutes) || 0),
      source: 'ADMIN',
      verificationStatus: 'VERIFIED',
      manualReason: reason,
      markedBy: by,
      signalLost: false,
    };
    if (outStr) {
      set.checkOutTime = outStr;
      set.workingMinutes = Math.max(0, outMin - inMin - ((existing && existing.breakMinutes) || 0));
    }
    const record = await AttendanceRecord.findOneAndUpdate(
      { employeeId, date },
      {
        $set: set,
        $unset: { outsideSince: '' },
        $setOnInsert: { id: `att_${employeeId}_${date}`, officeId: emp.officeId, shiftId: emp.shiftId },
        $push: { events: { $each: events } },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );

    try {
      const AuditLogEntry = require('../models/AuditLogEntry');
      await AuditLogEntry.create({
        id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }),
        actor: by,
        role: req.portal ? 'Staff' : 'Admin',
        action: 'MANUAL_ATTENDANCE',
        entity: 'Attendance',
        entityId: emp.id,
        details: `${emp.fullName} (${emp.empId}) ki ${date} ki attendance manually PRESENT lagayi (Check-in ${inStr}${outStr ? `, Check-out ${outStr}` : ''}). Karan: ${reason}`,
        ipAddress: '-',
      });
    } catch (_) {
      // audit fail ho to bhi kaam na ruke
    }

    broadcastAdmin('attendance', { record: record.toObject(), reason: 'MANUAL_ADMIN' });
    res.json(record);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;