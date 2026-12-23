// Galat AUTO "HALF DAY" ko wapas PRESENT karne ki script (GPS drift / phone so jane se lage half day).
//
// Pehle DRY-RUN chalao (kuch badalta nahi, sirf list dikhata hai):
//     node scripts/fix-halfday.js --date 2026-12-22
// List dekh kar jo sach me galat the unhe theek karo:
//     node scripts/fix-halfday.js --date 2026-12-22 --apply                 (list ke sab)
//     node scripts/fix-halfday.js --date 2026-12-22 --apply --only emp_1,emp_2   (sirf ye employee ID)
//
// Sirf wahi record aate hain jo: us date ke HALF_DAY hon, apne aap (office radius se) lage hon, aur employee IN_OFFICE (WFO) ho.
// Field work wale aur admin ke manual half day nahi chhue jate.
require('dotenv').config();
const connectDB = require('../src/db');
const mongoose = require('mongoose');

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true;
};

(async () => {
  const date = arg('date');
  const apply = arg('apply') === true;
  const only = typeof arg('only') === 'string' ? new Set(String(arg('only')).split(',').map((s) => s.trim())) : null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) {
    console.error('Date do: --date 2026-12-22');
    process.exit(1);
  }

  await connectDB();
  const att = mongoose.connection.collection('attendancerecords');
  const emps = mongoose.connection.collection('employees');

  const records = await att.find({ date, status: 'HALF_DAY' }).toArray();
  const rows = [];
  for (const r of records) {
    const emp = await emps.findOne({ id: r.employeeId, ...(r.companyId ? { companyId: r.companyId } : {}) });
    if (!emp || emp.workType === 'FIELD_WORK') continue;
    const events = r.events || [];
    const out = [...events].reverse().find((e) => e.eventType === 'CHECK_OUT' && /HALF DAY/.test(e.note || ''));
    if (!out) continue; // admin / manual half day: chhodo
    const exit = events.find((e) => e.eventType === 'GEOFENCE_EXIT');
    const m = exit && /\((\d+)m door\)/.exec(exit.note || '');
    rows.push({
      record: r,
      empId: r.employeeId,
      name: emp.fullName,
      company: r.companyId || '-',
      checkIn: r.checkInTime || '-',
      halfDayAt: out.timestamp || r.checkOutTime || '-',
      exitDistance: m ? `${m[1]} m` : '-',
      // accuracy 0 = server ke sweeper ne lagaya (phone ki ping band thi); warna ping ke saath
      path: out.accuracy === 0 ? 'SWEEPER (ping band thi)' : 'PING (location aa rahi thi)',
    });
  }

  if (!rows.length) {
    console.log(`${date} ko koi auto HALF DAY (WFO) nahi mila.`);
    process.exit(0);
  }
  console.table(rows.map(({ record, ...rest }) => rest));
  console.log(`Kul ${rows.length} record.`);

  if (!apply) {
    console.log('\nDRY-RUN: kuch badla nahi. Theek karne ke liye wahi command --apply ke saath chalao.');
    process.exit(0);
  }

  let n = 0;
  for (const row of rows) {
    if (only && !only.has(row.empId)) continue;
    const r = row.record;
    await att.updateOne(
      { _id: r._id },
      {
        $set: { status: 'PRESENT', isEarlyExit: false, outsideStreak: 0, verificationStatus: 'VERIFIED' },
        $unset: { checkOutTime: '', checkOutLat: '', checkOutLng: '', outsideSince: '' },
        $push: {
          events: {
            id: `ev_fix_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            timestamp: r.checkOutTime || '',
            eventType: 'GEOFENCE_ENTER',
            note: 'Admin: galat auto HALF DAY hataya (GPS drift / phone ki location band), PRESENT bahal kiya',
          },
        },
      }
    );
    n += 1;
  }
  console.log(`\n✅ ${n} record PRESENT kar diye.`);
  process.exit(0);
})().catch((e) => {
  console.error('Error:', e.message);
  process.exit(1);
});
