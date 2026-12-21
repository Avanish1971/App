// Har company ke liye standard shift: First (8 AM - 2 PM), Second (8 AM - 4 PM), Third (9 AM - 5 PM), General (10 AM - 6 PM) aur Afternoon (2 PM - 8 PM).
// Company me ye shift na ho to apne aap ban jaati hain (tenant context me chalana hai).
const Shift = require('../models/Shift');

const COMMON = { breakDurationMinutes: 30, gracePeriodMinutes: 15, lateThresholdMinutes: 30, earlyCheckoutMinutes: 30, isOvernight: false };

const DEFAULT_SHIFTS = [
  { id: 'shift_first', name: 'First Shift', startTime: '08:00 AM', endTime: '02:00 PM', ...COMMON },
  { id: 'shift_second', name: 'Second Shift', startTime: '08:00 AM', endTime: '04:00 PM', ...COMMON },
  { id: 'shift_third', name: 'Third Shift', startTime: '09:00 AM', endTime: '05:00 PM', ...COMMON },
  { id: 'shift_general', name: 'General Shift', startTime: '10:00 AM', endTime: '06:00 PM', ...COMMON },
  { id: 'shift_afternoon', name: 'Afternoon Shift', startTime: '02:00 PM', endTime: '08:00 PM', ...COMMON },
];
const DEFAULT_SHIFT_IDS = DEFAULT_SHIFTS.map((s) => s.id);

// Purane time jo ab badal gaye hain. Agar kisi company me abhi bhi wahi purana time hai (admin ne khud nahi badla)
// to use naye time par le aate hain. Admin ne kuch aur time rakha ho to chhedte nahi.
const UPGRADES = [
  { id: 'shift_second', from: { startTime: '02:00 PM', endTime: '08:00 PM' }, to: { startTime: '08:00 AM', endTime: '04:00 PM' } },
];

async function ensureDefaultShifts() {
  for (const s of DEFAULT_SHIFTS) {
    // $setOnInsert: pehle se hai (aur admin ne time badla hai) to chhedta nahi
    await Shift.updateOne({ id: s.id }, { $setOnInsert: s }, { upsert: true });
  }
  for (const u of UPGRADES) {
    await Shift.updateOne({ id: u.id, ...u.from }, { $set: u.to });
  }
}

module.exports = { DEFAULT_SHIFTS, DEFAULT_SHIFT_IDS, ensureDefaultShifts };
