// Holiday = weekly off (jaise Sunday) YA admin ki likhi hui chhutti. Holiday ke din na present lagta hai na absent.
const Holiday = require('../models/Holiday');
const { WEEKLY_OFF } = require('./weeklyOff');

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekdayOf = (date) => new Date(`${date}T00:00:00Z`).getUTCDay();

// Ek din ka haal: { isHoliday, type: 'HOLIDAY' | 'WEEKLY_OFF', name, date }
async function holidayInfo(date) {
  const h = await Holiday.findOne({ date }).lean();
  if (h) return { isHoliday: true, type: 'HOLIDAY', name: h.name, date };
  const wd = weekdayOf(date);
  if (WEEKLY_OFF.includes(wd)) return { isHoliday: true, type: 'WEEKLY_OFF', name: `${DAY_NAMES[wd]} (Weekly Off)`, date };
  return { isHoliday: false, date };
}

// from..to (dono shamil) ke liye: date -> true/false (summary/report ke liye ek baar me)
async function offDaysBetween(from, to) {
  const list = await Holiday.find({ date: { $gte: from, $lte: to } }, 'date').lean();
  const custom = new Set(list.map((h) => h.date));
  return (date) => custom.has(date) || WEEKLY_OFF.includes(weekdayOf(date));
}

module.exports = { holidayInfo, offDaysBetween, weekdayOf, WEEKLY_OFF };
