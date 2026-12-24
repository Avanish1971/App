// Geofence se automatic attendance:
//   office ke radius ke ANDAR aate hi  -> PRESENT (pehli baar = check-in)
//   radius ke BAHAR grace time se zyada -> ABSENT
// Grace time admin ke "Policy & Shift Engine" me "Exit Grace Window" se aata hai.
const Employee = require('../models/Employee');
const Office = require('../models/Office');
const Shift = require('../models/Shift');
const AttendanceRecord = require('../models/AttendanceRecord');
const AttendancePolicy = require('../models/AttendancePolicy');
const { distanceMeters } = require('./geo');
const { todayIST, nowTimeIST, minutesNowIST, parseClock, EARLY_CHECKIN_MINUTES } = require('./time');
const LeaveRequest = require('../models/LeaveRequest');
const { broadcastAdmin, sendToEmployee } = require('./realtime');
const { runWithTenant, currentTenantId } = require('./tenant');
const Company = require('../models/Company');

// HALF DAY ka countdown tabhi shuru ho jab employee SAAF bahar ho (GPS ke ek-do jhatke se nahi):
//  - lagatar itni baar bahar mila  - aur office ke radius se itne meter AUR door (GPS ki galti ke upar)
const EXIT_MIN_STREAK = Number(process.env.EXIT_MIN_STREAK) || 3;
const EXIT_MARGIN_METERS = process.env.EXIT_MARGIN_METERS !== undefined && process.env.EXIT_MARGIN_METERS !== '' && Number.isFinite(Number(process.env.EXIT_MARGIN_METERS))
  ? Number(process.env.EXIT_MARGIN_METERS)
  : 100; // office radius ke upar itne meter aur door ho tabhi "saaf bahar" maana jata hai (pehle 40 tha: indoor GPS drift se half day lag jata tha)

// GPS ka achanak kudna (basement / building ke andar):
//  - itne meter se zyada door ki nayi location, aur
//  - itne kam time me ki itni speed (m/s) mumkin hi nahi (15 m/s = 54 km/h)  -> GPS ki galti maani jati hai, ignore.
//  (3 baar lagatar aisa ho to maan lete hain ki employee sach me wahan hai.)
const GPS_JUMP_MIN_METERS = Number(process.env.GPS_JUMP_MIN_METERS) || 120;
const GPS_MAX_SPEED_MPS = Number(process.env.GPS_MAX_SPEED_MPS) || 15;
const GPS_MAX_GLITCHES = 3;
const MANUAL_CHECKIN_EXTRA_METERS = Number(process.env.MANUAL_CHECKIN_EXTRA_METERS) || 100;
// "Bahar" ki readings tabhi gini jati hain jab ek hi jagah tik rahi hon (ya office se aur door ja rahi hon).
// Idhar-udhar uchhalti readings (GPS drift) ka countdown dobara shuru hota hai.
const EXIT_CLUSTER_METERS = Number(process.env.EXIT_CLUSTER_METERS) || 150;

// Do ping ke beech itna gap ho (phone so gaya / app background) to "bahar" ka countdown dobara shuru hota hai.
// Purani bahar wali reading ke bharose half day nahi lagta.
const EXIT_PING_GAP_MS = (Number(process.env.EXIT_PING_GAP_MINUTES) || 5) * 60000;

// In status wale employees ka attendance GPS se nahi badalta
const PROTECTED_STATUSES = ['ON_LEAVE', 'ON_DUTY', 'ON_BREAK', 'HALF_DAY', 'CHECKED_OUT'];

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---- Tez chalne ke liye (har ping par baar-baar wahi cheez database se na padhni pade) ----
// Policy / office / shift kabhi-kabhi badalte hain, isliye 10 second ka chhota cache (har company ka alag).
// Admin kuch badle to adhik se adhik 10 second me naya lagu ho jata hai.
const CACHE_MS = 10000;
const cache = new Map();
async function cached(kind, id, loader) {
  const key = `${currentTenantId()}|${kind}|${id}`;
  const hit = cache.get(key);
  if (hit && hit.exp > Date.now()) return hit.value;
  const value = await loader();
  cache.set(key, { value, exp: Date.now() + CACHE_MS });
  if (cache.size > 500) {
    const now = Date.now();
    for (const [k, v] of cache) if (v.exp <= now) cache.delete(k);
  }
  return value;
}
const getOffice = (id) => cached('office', id, () => Office.findOne({ id }));
const getShift = (id) => cached('shift', id, () => Shift.findOne({ id }));

// Ek hi employee ke do ping (app + background service) ek saath aayein to line se chalein.
// Warna dono ek hi record ko ek saath badalte the (galat / duplicate event, kabhi save error).
const queues = new Map();
function inOrder(employeeId, fn) {
  const key = `${currentTenantId()}|${employeeId}`;
  const run = (queues.get(key) || Promise.resolve()).catch(() => {}).then(fn);
  queues.set(key, run);
  run.catch(() => {}).finally(() => {
    if (queues.get(key) === run) queues.delete(key);
  });
  return run;
}

// Admin screen ko har ping par poora record bhejna zaroori nahi: kuch badle tabhi turant, warna 4 sec me ek baar (radar ki dot ke liye)
const BROADCAST_EVERY_MS = 4000;
const lastBroadcast = new Map();
function shouldBroadcast(employeeId, rec, result) {
  const sig = [rec.status, rec.locationType, rec.insideGeofence, rec.signalLost, rec.checkInTime, rec.checkOutTime, rec.isLate, result.restored, result.autoAbsent].join('|');
  const key = `${currentTenantId()}|${employeeId}`;
  const prev = lastBroadcast.get(key);
  const now = Date.now();
  if (!prev || prev.sig !== sig || now - prev.at >= BROADCAST_EVERY_MS) {
    lastBroadcast.set(key, { sig, at: now });
    return true;
  }
  return false;
}

// Chetavani (warn) pehle, half day uske baad: half day kabhi chetavani se 5 min se pehle nahi lagta.
function withExitMinutes(p) {
  const warn = Math.max(1, p.exitWarnMinutes);
  return { ...p, exitWarnMinutes: warn, halfDayAfterMinutes: Math.max(p.exitGracePeriodMinutes, warn + 5) };
}

async function getPolicy() {
  return cached('policy', 'global', async () => {
    const p = await AttendancePolicy.findOne({ id: 'policy_global' }).lean();
    return {
      gpsAccuracyMaxMeters: (p && p.gpsAccuracyMaxMeters) || 50,
      exitGracePeriodMinutes: p && typeof p.exitGracePeriodMinutes === 'number' ? p.exitGracePeriodMinutes : 10,
      exitWarnMinutes: p && typeof p.exitWarnMinutes === 'number' ? p.exitWarnMinutes : 15,
      autoCheckoutTime: (p && p.autoCheckoutTime) || '09:00 PM', // din ka aakhri auto check-out
    };
  }).then(withExitMinutes);
}

// "Bahar ho, wapas aao" chetavani: event + admin ko live alert + employee ke phone ko turant khabar
async function markExitWarned(record, employee, lat, lng, accuracy, minutesOutside, policy) {
  record.exitWarnedAt = new Date();
  const left = Math.max(1, policy.halfDayAfterMinutes - minutesOutside);
  record.events.push(
    newEvent('EXIT_WARNING', lat, lng, accuracy,
      `${minutesOutside} min se office radius ke bahar. Chetavani: ${left} min me wapas nahi aaye to HALF DAY lagega`)
  );
  await record.save();
  broadcastAdmin('attendance', { record: record.toObject(), reason: 'EXIT_WARNING' });
  sendToEmployee(employee.id, 'exit-warning', { minutes: minutesOutside, halfDayAfter: policy.halfDayAfterMinutes, left });
}

function newEvent(eventType, lat, lng, accuracy, note) {
  return {
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: nowTimeIST(),
    eventType,
    latitude: lat,
    longitude: lng,
    accuracy,
    note,
  };
}

// Office se bahar jaana-aana ka hisaab (kab gaya, kab aaya, kitne minute bahar)
function trackOuting(record, inside, canOpen) {
  const last = record.outings && record.outings.length ? record.outings[record.outings.length - 1] : null;
  const isOpen = Boolean(last && !last.returnedAt);
  if (!inside && canOpen && !isOpen) {
    record.outings.push({ leftAt: new Date().toISOString(), leftTime: nowTimeIST() });
    return null;
  }
  if (inside && isOpen) {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(last.leftAt).getTime()) / 60000));
    last.returnedAt = new Date().toISOString();
    last.returnedTime = nowTimeIST();
    last.minutes = minutes;
    record.totalOutMinutes = (record.totalOutMinutes || 0) + minutes;
    return minutes;
  }
  return null;
}

// Abhi shift start + grace ke baad ka time hai? (late mark ke liye)
async function isLateNow(record, employee) {
  const shift = await getShift(record.shiftId || (employee && employee.shiftId));
  const start = shift && !shift.isOvernight ? parseClock(shift.startTime) : null;
  return start !== null && minutesNowIST() > start + (shift.gracePeriodMinutes || 0);
}

const fmtDur = (min) => `${Math.floor(Math.max(0, min) / 60)}h ${String(Math.round(Math.max(0, min) % 60)).padStart(2, '0')}m`;
// Date -> "09:48 AM" (IST), jaisa checkInTime hota hai
const istClock = (d) => new Date(d).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' });

// Shift khatam ho chuki hai? (end time - early checkout margin ke baad). Tab office se jaana normal hai: koi action nahi.
async function isShiftOver(record, employee) {
  const shift = await getShift(record.shiftId || (employee && employee.shiftId));
  const end = shift && !shift.isOvernight ? parseClock(shift.endTime) : null;
  return end !== null && minutesNowIST() >= end - ((shift && shift.earlyCheckoutMinutes) || 0);
}

// Din band karo.
//  - Shift ke BEECH me office se gaya   -> HALF DAY
//  - Shift khatam hone ke time (ya baad) -> CHECKED_OUT, "shift puri hui" (shiftCompleted). Isme koi action / penalty nahi.
// opts.checkOutTime = asli jaane ka time (jaise phone band tha to last ping ka time), opts.auto = server ne khud band kiya.
async function finishDay(record, employee, lat, lng, accuracy, minutesOutside, opts = {}) {
  const shift = await getShift(record.shiftId || (employee && employee.shiftId));
  const start = shift && !shift.isOvernight ? parseClock(shift.startTime) : null;
  const end = shift && !shift.isOvernight ? parseClock(shift.endTime) : null;
  const early = (shift && shift.earlyCheckoutMinutes) || 0;
  const outTime = opts.checkOutTime || nowTimeIST();
  const outMin = parseClock(outTime);
  const nowMin = outMin !== null ? outMin : minutesNowIST();
  const midShift = end !== null && nowMin < end - early;

  const inMin = record.checkInTime ? parseClock(record.checkInTime) : null;
  if (inMin !== null) record.workingMinutes = Math.max(0, nowMin - inMin - (record.breakMinutes || 0));
  const expected = start !== null && end !== null ? Math.max(0, end - start) : 0;
  record.shiftMinutes = expected;

  record.checkOutTime = outTime;
  record.checkOutLat = lat;
  record.checkOutLng = lng;
  record.outsideSince = undefined;
  record.exitWarnedAt = undefined;
  const worked = fmtDur(record.workingMinutes || 0);
  if (midShift) {
    record.status = 'HALF_DAY';
    record.isEarlyExit = true;
    record.shiftCompleted = false;
    record.checkOutReason = 'EARLY_EXIT';
    record.events.push(
      newEvent('CHECK_OUT', lat, lng, accuracy, `Shift ke beech me office radius ke bahar ${minutesOutside} min -> HALF DAY (kaam ${worked}${expected ? ` / ${fmtDur(expected)}` : ''})`)
    );
  } else {
    record.status = 'CHECKED_OUT';
    record.isEarlyExit = false;
    record.shiftCompleted = true;
    record.checkOutReason = opts.reason || (opts.auto ? 'SHIFT_COMPLETE_AUTO' : 'SHIFT_COMPLETE');
    const full = expected > 0 && (record.workingMinutes || 0) >= expected - early;
    const hours = expected ? `Kaam ${worked} / ${fmtDur(expected)}${full ? ' (poora)' : ' (thoda kam: late aane ya break ki wajah se)'}` : `Kaam ${worked}`;
    const why = opts.note || 'Office se nikle (ghar ja rahe)';
    record.events.push(
      newEvent('CHECK_OUT', lat, lng, accuracy, `Shift puri hui${shift ? ` (${shift.startTime} - ${shift.endTime})` : ''}. ${why} -> CHECK-OUT. ${hours}. Koi action nahi.`)
    );
  }
}

// App se aayi ek location ko process karta hai
async function processPingInner(employeeId, ping) {
  const lat = Number(ping && ping.latitude);
  const lng = Number(ping && ping.longitude);
  const accuracy = Number(ping && ping.accuracy) || 0;
  // Employee ne khud "Check-In" button dabaya: kamzor GPS (andar basement) par bhi turant check-in, par admin ke review ke liye flag
  const manual = Boolean(ping && ping.manual === true);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw httpError(400, 'Latitude/longitude galat hai');
  }

  const [employee, policy] = await Promise.all([Employee.findOne({ id: employeeId }), getPolicy()]);
  if (!employee) throw httpError(404, 'Employee nahi mila');
  if (employee.status === 'INACTIVE') throw httpError(403, 'Employee ID deactivate hai');

  // Live Radar ki location save karna ping ke jawab ko rokta nahi (peeche chalta hai)
  const saveLocation = (la, lo, acc) => {
    Employee.updateOne({ id: employeeId }, { currentLat: la, currentLng: lo, accuracyMeters: acc }).catch((e) => console.error('Location save error:', e.message));
  };

  // GPS ki galti is se zyada ho to us fix par bharosa nahi (sirf location save hoti hai, attendance nahi badalti).
  // Admin ki policy kam bhi rakhe to 100m tak ke fix chalte hain: office ke andar phone ka GPS aksar 50-90m hota hai,
  // aur neeche slack (galti ka gola) se already sambhal liya jata hai.
  const maxAcc = manual ? 150 : Math.max(policy.gpsAccuracyMaxMeters, 100);

  const office = await getOffice(employee.officeId);
  if (!office) {
    if (!(accuracy > 100)) saveLocation(lat, lng, accuracy);
    return { record: null, inside: null, reason: 'NO_OFFICE' };
  }

  // Office Wi-Fi ka internet IP match ho to employee office me HAI (GPS se zyada pakka aur hilta nahi).
  const ip = ping && ping.clientIp ? String(ping.clientIp) : '';
  const ipInside = Boolean(ip && Array.isArray(office.publicIps) && office.publicIps.includes(ip));

  // Admin ke Live Radar ke liye employee ki taaza location.
  // Office Wi-Fi par ho to dot office par; kharab GPS fix (100m se zyada galti) se dot idhar-udhar na uchhle.
  if (ipInside) {
    saveLocation(office.latitude, office.longitude, 5);
  } else if (!(accuracy > 100)) {
    saveLocation(lat, lng, accuracy);
  }

  // Holiday / weekly off (Sunday): na present lagta hai na absent. Sirf location (radar) save hoti hai.
  const holiday = await holidayInfo(todayIST());
  if (holiday.isHoliday) {
    const existing = await AttendanceRecord.findOne({ employeeId, date: todayIST() });
    return { record: existing || null, inside: null, reason: 'HOLIDAY', holiday };
  }

  const dist = distanceMeters(lat, lng, office.latitude, office.longitude);
  // GPS ki galti (accuracy) bhi ginte hain: agar "galti ka gola" office ke radius ko chhu raha hai to employee andar maana jata hai.
  // (Office ke andar baithe GPS 20-50m idhar-udhar hota hai; sirf seedhi doori dekhne se baar-baar "bahar" ban jata tha.)
  const slack = Math.min(accuracy, policy.gpsAccuracyMaxMeters);
  const strictInside = dist - slack <= office.radiusMeters;
  // Button se check-in: radius ke upar MANUAL_CHECKIN_EXTRA_METERS (default 100m) ki chhoot aur GPS galti ka bada gola
  const inside = ipInside || strictInside || (manual && dist - Math.min(accuracy, 150) <= office.radiusMeters + MANUAL_CHECKIN_EXTRA_METERS);
  const relaxedCheckIn = manual && inside && !strictInside && !ipInside;
  const date = todayIST();

  // Aaj ka record (nahi hai to ban jata hai)
  const record = await AttendanceRecord.findOneAndUpdate(
    { employeeId, date },
    {
      $setOnInsert: {
        id: `att_${employeeId}_${date}`,
        officeId: office.id,
        shiftId: employee.shiftId,
        status: 'SCHEDULED',
        source: 'AUTO_GEOFENCE',
        verificationStatus: 'PENDING',
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const prevPingAt = record.lastPingAt; // pichhli ping kab aayi thi (gap pakadne ke liye)
  record.lastPingAt = new Date();
  // Signal wapas aa gaya
  const restored = Boolean(record.signalLost);
  if (restored) {
    record.signalLost = false;
    record.events.push(newEvent('SIGNAL_RESTORED', lat, lng, accuracy, 'Location wapas aane lagi'));
  }
  const goodFix = ipInside || !accuracy || accuracy <= maxAcc;
  // Map / "aakhri location" sirf pakki (accuracy theek) reading se badalti hai, taaki idhar-udhar na hile
  const stableFix = ipInside || !accuracy || accuracy <= policy.gpsAccuracyMaxMeters;
  const base = { record, inside, distanceMeters: dist, officeName: office.name, restored };

  // GPS kamzor hai -> sirf ping ka time yaad rakho. Pichhli bharose wali location waisi hi rehti hai (map par idhar-udhar nahi hilti).
  if (!goodFix) {
    await record.save();
    return { ...base, ignored: 'LOW_ACCURACY' };
  }

  // Achanak bahut door kudi hui location = GPS ki galti (basement me aam hai). Check-in ho chuka ho to ise ignore karo.
  if (stableFix && record.checkInTime && !ipInside && record.lastLat != null && record.lastLng != null && record.lastGoodAt) {
    const gapSec = Math.max(1, (Date.now() - new Date(record.lastGoodAt).getTime()) / 1000);
    if (gapSec < 600) {
      const jump = distanceMeters(record.lastLat, record.lastLng, lat, lng);
      if (jump > GPS_JUMP_MIN_METERS && jump / gapSec > GPS_MAX_SPEED_MPS && (record.glitchStreak || 0) < GPS_MAX_GLITCHES) {
        record.glitchStreak = (record.glitchStreak || 0) + 1;
        await record.save();
        return { ...base, ignored: 'GPS_JUMP' };
      }
    }
  }
  if (stableFix) {
    record.glitchStreak = 0;
    record.lastGoodAt = new Date();
    record.lastLat = lat;
    record.lastLng = lng;
    record.lastDistanceMeters = dist;
  }
  if (inside) record.verifiedVia = ipInside ? 'WIFI' : 'GPS';
  record.outsideStreak = inside ? 0 : (record.outsideStreak || 0) + 1; // lagatar kitni baar bahar mila (ek-do jhatke ignore)
  record.insideGeofence = inside; // kamzor GPS se ye flag nahi badalta (baar-baar andar/bahar na ho)
  // Attendance SIRF working hours (shift) me lagti hai. Shift khatam hone ke baad pehli baar office aaye
  // (office staff ho ya field staff) to attendance nahi lagegi: seedha ABSENT.
  if (!record.checkInTime && (record.status === 'SCHEDULED' || record.status === 'ABSENT')) {
    const dayShift = await getShift(record.shiftId || employee.shiftId);
    const dayEnd = dayShift && !dayShift.isOvernight ? parseClock(dayShift.endTime) : null;
    if (dayEnd !== null && minutesNowIST() >= dayEnd) {
      let autoAbsent = false;
      if (record.status === 'SCHEDULED') {
        record.status = 'ABSENT';
        record.isLate = false;
        record.events.push(
          newEvent('ABSENT_MARK', lat, lng, accuracy, `Working hours (${dayShift.endTime} tak) ke baad aaye: attendance nahi lagi -> ABSENT`)
        );
        autoAbsent = true;
      }
      await record.save();
      return { ...base, ignored: 'AFTER_HOURS', autoAbsent };
    }
  }
  // Shift shuru hone se pehle (EARLY_CHECKIN_MINUTES se bhi pehle) attendance nahi lagti: employee ki apni shift ka time.
  // Jaise 2 PM - 8 PM wala subah 9 baje office me ho to abhi PRESENT nahi hoga.
  if (!record.checkInTime && record.status === 'SCHEDULED') {
    const earlyShift = await getShift(record.shiftId || employee.shiftId);
    const earlyStart = earlyShift && !earlyShift.isOvernight ? parseClock(earlyShift.startTime) : null;
    if (earlyStart !== null && minutesNowIST() < earlyStart - EARLY_CHECKIN_MINUTES) {
      await record.save();
      return { ...base, ignored: 'BEFORE_SHIFT' };
    }
  }
  // Bahar gaya / wapas aaya ka hisaab (field staff: office se field par jaana bhi ginte hain)
  const isFieldStaff = employee.workType === 'FIELD_WORK';
  const returnedAfter = trackOuting(
    record,
    inside,
    (isFieldStaff ? record.locationType === 'OFFICE' : record.status === 'PRESENT') && record.outsideStreak >= 2
  );
  if (returnedAfter !== null && !isFieldStaff) {
    record.events.push(
      newEvent('GEOFENCE_ENTER', lat, lng, accuracy,
        `${office.name} me wapas aaye. ${returnedAfter < 1 ? '1 min se kam' : `${returnedAfter} min`} bahar the (aaj kul ${record.totalOutMinutes} min)`)
    );
  }
  // Field staff: hamesha field par nahi hote. Office ke radius me aate hi PRESENT (office me kaam),
  // bahar nikalte hi ON_DUTY (field par). Office se bahar jaane par kabhi ABSENT/HALF DAY nahi lagta.
  if (employee.workType === 'FIELD_WORK') {
    const wasAt = record.locationType;
    if (inside) record.locationType = 'OFFICE';
    else if (record.outsideStreak >= 2 || !wasAt) record.locationType = 'FIELD'; // ek-do jhatke se 'field par' nahi
    if (inside) {
      if (['SCHEDULED', 'ON_DUTY', 'ABSENT'].includes(record.status)) {
        const firstTime = !record.checkInTime;
        record.status = 'PRESENT';
        record.verificationStatus = 'VERIFIED';
        if (firstTime) {
          record.isLate = await isLateNow(record, employee); // field par nahi, office me late aaye to LATE
          record.checkInTime = nowTimeIST();
          record.checkInLat = lat;
          record.checkInLng = lng;
          record.checkInAccuracy = accuracy;
          record.source = 'AUTO_GEOFENCE';
          if (relaxedCheckIn) {
            record.verificationStatus = 'FLAGGED_REVIEW';
            record.events.push(newEvent('CHECK_IN_RELAXED', lat, lng, accuracy, `Button se check-in: GPS kamzor tha (${dist}m door, galti ${Math.round(accuracy)}m). Admin dekh le`));
          }
        }
        record.events.push(newEvent('GEOFENCE_ENTER', lat, lng, accuracy, `Field staff ${office.name} me aaye: office me kaam (${dist}m door)${returnedAfter !== null ? `. ${returnedAfter} min field par the (aaj kul ${record.totalOutMinutes} min)` : ''}`));
        if (firstTime) record.events.push(newEvent('CHECK_IN', lat, lng, accuracy, record.isLate ? 'Auto check-in (office): PRESENT, LATE' : 'Auto check-in (office): PRESENT'));
      }
    } else if (record.status === 'PRESENT' && record.locationType === 'FIELD' && wasAt !== 'FIELD') {
      record.status = 'ON_DUTY';
      record.events.push(newEvent('GEOFENCE_EXIT', lat, lng, accuracy, `Field staff ${office.name} se bahar gaye: field par (ON-DUTY)`));
    }
    record.outsideSince = undefined;
    record.exitWarnedAt = undefined;
    await record.save();
    return base;
  }
  // Leave/on-duty/break/half-day wale: status GPS se nahi badalta
  if (PROTECTED_STATUSES.includes(record.status)) {
    await record.save();
    return { ...base, ignored: 'PROTECTED' };
  }

  if (inside) {
    if (record.status !== 'PRESENT') {
      const firstTime = !record.checkInTime;
      record.status = 'PRESENT';
      record.verificationStatus = 'VERIFIED';
      if (firstTime) {
        record.checkInTime = nowTimeIST();
        record.checkInLat = lat;
        record.checkInLng = lng;
        record.checkInAccuracy = accuracy;
        record.source = 'AUTO_GEOFENCE';
        if (relaxedCheckIn) {
          record.verificationStatus = 'FLAGGED_REVIEW';
          record.events.push(newEvent('CHECK_IN_RELAXED', lat, lng, accuracy, `Button se check-in: GPS kamzor tha (${dist}m door, galti ${Math.round(accuracy)}m). Admin dekh le`));
        }
        const shift = await getShift(record.shiftId || employee.shiftId);
        const start = shift ? parseClock(shift.startTime) : null;
        if (start !== null) record.isLate = minutesNowIST() > start + (shift.gracePeriodMinutes || 0);
        record.events.push(newEvent('GEOFENCE_ENTER', lat, lng, accuracy, `${office.name} ke radius me aaye (${dist}m door)`));
        record.events.push(newEvent('CHECK_IN', lat, lng, accuracy, 'Auto check-in: PRESENT'));
      } else {
        record.checkOutTime = undefined;
        record.checkOutLat = undefined;
        record.checkOutLng = undefined;
        record.events.push(newEvent('GEOFENCE_ENTER', lat, lng, accuracy, `Wapas ${office.name} ke radius me aaye (${dist}m door)`));
      }
    }
    record.outsideSince = undefined;
    record.exitWarnedAt = undefined;
    record.outsideAnchorLat = undefined;
    record.outsideAnchorLng = undefined;
  } else if (record.status === 'PRESENT') {
    // Bahar ka countdown (HALF DAY) sirf tab chalta hai jab employee SAAF bahar ho:
    //  - GPS reading bharose layak (galti admin ki limit se kam)
    //  - radius + GPS ki galti + EXIT_MARGIN_METERS se bhi door
    //  - lagatar EXIT_MIN_STREAK baar bahar mila
    // Office ke andar GPS 50-150m idhar-udhar ho jata hai; pehle ek jhatke se bhi countdown shuru ho jata tha aur
    // phone ping bhejna band kare (lock / background) to sweeper 10 min baad HALF DAY laga deta tha.
    const reliable = !accuracy || accuracy <= policy.gpsAccuracyMaxMeters;
    const clearlyOutside = reliable && dist - accuracy > office.radiusMeters + EXIT_MARGIN_METERS && record.outsideStreak >= EXIT_MIN_STREAK;
    if (!clearlyOutside) {
      record.outsideSince = undefined; // shak wali reading: countdown nahi
      record.exitWarnedAt = undefined;
      record.outsideAnchorLat = undefined;
      record.outsideAnchorLng = undefined;
    } else {
      // Pichhli ping ke baad bada gap aa gaya (location band / phone so gaya) to purani "bahar" reading par bharosa nahi
      if (record.outsideSince && prevPingAt && Date.now() - new Date(prevPingAt).getTime() > EXIT_PING_GAP_MS) {
        record.outsideSince = undefined;
        record.exitWarnedAt = undefined;
      }
      // Bahar ki readings ek hi jagah tiki hon (ya office se aur door ja rahi hon) tabhi countdown chalta hai.
      // Agar pichhli "bahar" reading se bahut idhar-udhar ho rahi hain to ye GPS drift hai: countdown dobara shuru.
      if (record.outsideAnchorLat != null && record.outsideAnchorLng != null) {
        const fromAnchor = distanceMeters(record.outsideAnchorLat, record.outsideAnchorLng, lat, lng);
        const anchorDist = distanceMeters(office.latitude, office.longitude, record.outsideAnchorLat, record.outsideAnchorLng);
        const steady = fromAnchor <= EXIT_CLUSTER_METERS; // wahin tika hua
        const movingAway = dist >= anchorDist + 50; // office se sach me aur door ja raha hai
        if (steady) {
          // anchor wahi rehta hai
        } else if (movingAway) {
          record.outsideAnchorLat = lat; // aage badh gaya: ab isse mila kar dekhenge
          record.outsideAnchorLng = lng;
        } else {
          // idhar-udhar uchhal rahi reading (GPS drift): countdown dobara shuru
          record.outsideSince = undefined;
          record.exitWarnedAt = undefined;
          record.outsideAnchorLat = lat;
          record.outsideAnchorLng = lng;
        }
      } else {
        record.outsideAnchorLat = lat;
        record.outsideAnchorLng = lng;
      }
      const shiftOver = await isShiftOver(record, employee);
      if (!record.outsideSince) {
        record.outsideSince = new Date();
        const noticeGapOk = !record.exitNoticeAt || Date.now() - new Date(record.exitNoticeAt).getTime() > 15 * 60000;
        if (!shiftOver && noticeGapOk) {
          record.exitNoticeAt = new Date();
          record.events.push(
            newEvent('GEOFENCE_EXIT', lat, lng, accuracy,
              `${office.name} ke radius se bahar (${dist}m door). ${policy.halfDayAfterMinutes} min me wapas nahi aaye to shift ke beech me HALF DAY lagega`)
          );
        }
      }
      const minutesOutside = (Date.now() - new Date(record.outsideSince).getTime()) / 60000;
      if (!shiftOver && !record.exitWarnedAt && minutesOutside >= policy.exitWarnMinutes && minutesOutside < policy.halfDayAfterMinutes) {
        await markExitWarned(record, employee, lat, lng, accuracy, Math.round(minutesOutside), policy);
      }
      // Shift khatam ho chuki ho to office se nikalte hi check-out (koi waiting nahi, koi penalty nahi)
      if (shiftOver || minutesOutside >= policy.halfDayAfterMinutes) {
        await finishDay(record, employee, lat, lng, accuracy, Math.round(minutesOutside),
          shiftOver ? { note: `${office.name} se bahar gaye (${dist}m door), ghar ja rahe` } : {});
      }
    }
  }

  await record.save();
  return base;
}

// Ping process karke turant admin panel ko live update bhejta hai
async function processPing(employeeId, ping) {
  const result = await inOrder(employeeId, () => processPingInner(employeeId, ping));
  if (result && result.record) {
    const rec = result.record;
    if (rec.checkInTime && !rec.checkOutTime && ['PRESENT', 'ON_DUTY', 'ON_BREAK'].includes(rec.status)) {
      const inMin = parseClock(rec.checkInTime);
      if (inMin !== null) {
        const liveMin = Math.max(0, minutesNowIST() - inMin);
        if (rec.workingMinutes !== liveMin) {
          rec.workingMinutes = liveMin;
          if (typeof rec.save === 'function') await rec.save();
        }
      }
    }
    if (shouldBroadcast(employeeId, rec, result)) {
      broadcastAdmin('attendance', {
        reason: result.restored ? 'SIGNAL_RESTORED' : result.autoAbsent ? 'AUTO_ABSENT' : rec.status === 'CHECKED_OUT' && rec.shiftCompleted ? 'SHIFT_COMPLETE' : undefined,
        record: typeof rec.toObject === 'function' ? rec.toObject() : rec,
        location: {
          employeeId,
          latitude: Number(ping.latitude),
          longitude: Number(ping.longitude),
          accuracy: Number(ping.accuracy) || 0,
        },
      });
    }
  }
  return result;
}

// Phone ki location band/kharab ho tab bhi: sirf Office Wi-Fi ke IP se office me hone ka saboot.
// IP office ka na ho to kuch nahi badalta (IP se "bahar" nahi maante, kyunki bahar ka pata nahi chalta).
async function processWifiPing(employeeId, ip) {
  const employee = await Employee.findOne({ id: employeeId });
  if (!employee) throw httpError(404, 'Employee nahi mila');
  if (employee.status === 'INACTIVE') throw httpError(403, 'Employee ID deactivate hai');
  const office = await getOffice(employee.officeId);
  const ok = Boolean(ip && office && Array.isArray(office.publicIps) && office.publicIps.includes(ip));
  if (!ok) return { verified: false, record: null };
  const result = await processPing(employeeId, { latitude: office.latitude, longitude: office.longitude, accuracy: 0, clientIp: ip });
  return { verified: true, record: result.record };
}

// Har minute chalta hai: jo employee radius se bahar nikle aur app band ho gaya
// (isliye naya location nahi aa raha), unka din grace time ke baad band kar deta hai (HALF DAY / CHECK-OUT).
async function sweepExpiredExits() {
  const policy = await getPolicy();
  // Chetavani: bahar hone ke warn-minute poore hue (ping aa rahi hai) par abhi tak chetavani nahi gayi
  {
    const warnCutoff = new Date(Date.now() - policy.exitWarnMinutes * 60000);
    const dueWarn = await AttendanceRecord.find({
      date: todayIST(),
      status: 'PRESENT',
      outsideSince: { $lte: warnCutoff },
      exitWarnedAt: { $exists: false },
    });
    for (const rec of dueWarn) {
      const lp = rec.lastPingAt ? new Date(rec.lastPingAt).getTime() : 0;
      if (Date.now() - lp > (Number(process.env.SIGNAL_LOST_MINUTES) || 5) * 60000) continue; // ping band: saboot nahi
      const emp = await Employee.findOne({ id: rec.employeeId });
      if (!emp || (await isShiftOver(rec, emp))) continue;
      const mins = Math.round((Date.now() - new Date(rec.outsideSince).getTime()) / 60000);
      if (mins >= policy.halfDayAfterMinutes) continue; // ab half day ka waqt hai
      await markExitWarned(rec, emp, rec.lastLat, rec.lastLng, 0, mins, policy);
    }
  }
  const cutoff = new Date(Date.now() - policy.halfDayAfterMinutes * 60000);
  const stale = await AttendanceRecord.find({
    date: todayIST(),
    status: 'PRESENT',
    outsideSince: { $lte: cutoff },
  });
  const freshMs = (Number(process.env.SIGNAL_LOST_MINUTES) || 5) * 60000;
  let finished = 0;
  for (const record of stale) {
    // Agar abhi kuch minute se koi ping aayi hi nahi (phone so gaya / location band / net band), to "bahar hai" ka koi
    // taaza saboot nahi hai. Aise me half day NAHI lagta: sirf admin ke review ke liye flag lagta hai.
    const lastPing = record.lastPingAt ? new Date(record.lastPingAt).getTime() : 0;
    if (Date.now() - lastPing > freshMs) {
      // Shift pehle hi khatam ho chuki hai: bahar jaana normal hai -> shift puri, check-out (jaane ka time = jab bahar dekha gaya)
      const empForShift = await Employee.findOne({ id: record.employeeId });
      if (await isShiftOver(record, empForShift)) {
        await finishDay(record, empForShift, record.lastLat, record.lastLng, 0, 0, {
          auto: true,
          checkOutTime: istClock(record.outsideSince),
          note: 'Office se bahar gaye, phir phone ki location band ho gayi (ghar ja rahe)',
        });
        await record.save();
        broadcastAdmin('attendance', { record: record.toObject(), reason: 'SHIFT_COMPLETE' });
        finished += 1;
        continue;
      }
      record.outsideSince = undefined;
      record.exitWarnedAt = undefined;
      record.outsideStreak = 0;
      record.verificationStatus = 'FLAGGED_REVIEW';
      record.events.push(
        newEvent('SIGNAL_LOST', record.lastLat, record.lastLng, 0,
          'Bahar dekha gaya tha, phir location aana band ho gayi. Pakka saboot nahi, isliye HALF DAY nahi lagaya (admin check kare)')
      );
      await record.save();
      broadcastAdmin('attendance', { record: record.toObject(), reason: 'EXIT_UNCONFIRMED' });
      continue;
    }
    const employee = await Employee.findOne({ id: record.employeeId });
    const minutes = Math.round((Date.now() - new Date(record.outsideSince).getTime()) / 60000);
    await finishDay(record, employee, record.lastLat, record.lastLng, 0, minutes);
    await record.save();
    broadcastAdmin('attendance', { record: record.toObject(), reason: record.shiftCompleted ? 'SHIFT_COMPLETE' : 'AUTO_EXIT' });
    finished += 1;
  }
  return finished;
}

const { holidayInfo } = require('./holidays');
// Shift khatam hone ke baad ka kaam (har minute):
//  1) Shift puri ho gayi aur phone ki location 15 min se band hai -> last ping ke time par CHECK-OUT (shift puri hui).
//  2) Din ka aakhri time (policy ka autoCheckoutTime, jaise 09:00 PM) -> jo abhi bhi PRESENT hain unka auto check-out.
// Shift ke beech phone band hua ho (last ping shift khatam hone se pehle ki) to kuch nahi badalta: admin review karta hai.
const AUTO_CLOSE_AFTER_SHIFT_MIN = Number(process.env.AUTO_CLOSE_AFTER_SHIFT_MINUTES) || 15;
async function closeFinishedShifts() {
  const date = todayIST();
  const nowMin = minutesNowIST();
  const policy = await getPolicy();
  const dayEnd = parseClock(policy.autoCheckoutTime);
  const records = await AttendanceRecord.find({
    date,
    checkInTime: { $exists: true, $nin: [null, ''] },
    status: { $in: ['PRESENT', 'ON_DUTY', 'ON_BREAK'] },
    $or: [{ checkOutTime: { $exists: false } }, { checkOutTime: null }, { checkOutTime: '' }],
  });
  let closed = 0;
  for (const record of records) {
    const employee = await Employee.findOne({ id: record.employeeId });
    if (!employee || employee.status === 'INACTIVE') continue;
    const shift = await getShift(record.shiftId || employee.shiftId);
    const end = shift && !shift.isOvernight ? parseClock(shift.endTime) : null;
    const early = (shift && shift.earlyCheckoutMinutes) || 0;
    const lastPing = record.lastPingAt ? new Date(record.lastPingAt) : null;
    const lastPingMin = lastPing ? parseClock(istClock(lastPing)) : null;
    const dark = !lastPing || Date.now() - lastPing.getTime() > 15 * 60000;
    const isField = employee.workType === 'FIELD_WORK';
    const wasThereTillEnd = end === null || (lastPingMin !== null && lastPingMin >= end - early);

    let opts = null;
    if (!isField && end !== null && dark && nowMin >= end + AUTO_CLOSE_AFTER_SHIFT_MIN && wasThereTillEnd) {
      const t = istClock(lastPing);
      opts = { auto: true, checkOutTime: t, note: `Shift khatam hone ke baad phone ki location band hui (last: ${t}), isliye ghar gaye maane gaye` };
    } else if (dayEnd !== null && nowMin >= dayEnd && (isField || wasThereTillEnd)) {
      const t = dark && lastPing ? istClock(lastPing) : policy.autoCheckoutTime;
      opts = { auto: true, reason: 'DAY_END_AUTO', checkOutTime: t, note: `Din ka aakhri auto check-out (${policy.autoCheckoutTime})` };
    }
    if (!opts) continue;
    await finishDay(record, employee, record.lastLat || 0, record.lastLng || 0, 0, 0, opts);
    await record.save();
    broadcastAdmin('attendance', { record: record.toObject(), reason: 'SHIFT_COMPLETE' });
    closed += 1;
  }
  return closed;
}

const { WEEKLY_OFF } = require('./weeklyOff');
function weekdayIST() {
  return new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Kolkata' })).getDay();
}

// Shift start + grace ke baad bhi jo employee office me nahi aaya use LATE mark karta hai.
// (Leave/WFH/on-duty/field staff aur weekly off ko chhod kar.) Aane par wo PRESENT + LATE hi dikhega.
async function markNoShowsLate() {
  if ((await holidayInfo(todayIST())).isHoliday) return 0; // holiday / weekly off: late bhi nahi
  const date = todayIST();
  const nowMin = minutesNowIST();
  const [employees, shifts, records, leaves] = await Promise.all([
    Employee.find({ status: { $ne: 'INACTIVE' }, workType: { $ne: 'FIELD_WORK' } }).lean(),
    Shift.find().lean(),
    AttendanceRecord.find({ date }).lean(),
    LeaveRequest.find({ status: 'APPROVED', startDate: { $lte: date }, endDate: { $gte: date } }).lean(),
  ]);
  const onLeave = new Set(leaves.map((l) => l.employeeId));
  const byEmp = new Map(records.map((r) => [r.employeeId, r]));
  let count = 0;

  for (const emp of employees) {
    const shift = shifts.find((s) => s.id === emp.shiftId);
    if (!shift || shift.isOvernight) continue;
    const start = parseClock(shift.startTime);
    const end = parseClock(shift.endTime);
    if (start === null) continue;
    if (nowMin <= start + (shift.gracePeriodMinutes || 0)) continue; // abhi time hai
    if (end !== null && nowMin >= end) continue; // shift khatam, ab late mark ka matlab nahi
    if (onLeave.has(emp.id)) continue;
    const rec = byEmp.get(emp.id);
    if (rec && (rec.checkInTime || rec.isLate || rec.status !== 'SCHEDULED')) continue;

    try {
      const updated = await AttendanceRecord.findOneAndUpdate(
        { employeeId: emp.id, date },
        {
          $set: { isLate: true },
          $setOnInsert: {
            id: `att_${emp.id}_${date}`,
            officeId: emp.officeId,
            shiftId: emp.shiftId,
            status: 'SCHEDULED',
            source: 'AUTO_GEOFENCE',
            verificationStatus: 'PENDING',
          },
          $push: {
            events: newEvent('LATE_MARK', undefined, undefined, 0,
              `Shift ${shift.startTime} + ${shift.gracePeriodMinutes || 0} min grace ke baad bhi office ke radius me nahi aaye -> LATE`),
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      broadcastAdmin('attendance', { record: updated.toObject(), reason: 'LATE_MARK' });
      count += 1;
    } catch (err) {
      console.error('Late mark error:', emp.id, err.message);
    }
  }
  return count;
}

// Shift khatam ho gaya aur employee na office aaya (GPS) na field work (client check-in) kiya -> ABSENT.
// (Approved leave, weekly off wale nahi. Office staff aur field staff dono par lagta hai.)
async function markAbsentNoShows() {
  if ((await holidayInfo(todayIST())).isHoliday) return 0; // holiday / weekly off: absent nahi
  const date = todayIST();
  const nowMin = minutesNowIST();
  const [employees, shifts, records, leaves] = await Promise.all([
    Employee.find({ status: { $ne: 'INACTIVE' } }).lean(),
    Shift.find().lean(),
    AttendanceRecord.find({ date }).lean(),
    LeaveRequest.find({ status: 'APPROVED', startDate: { $lte: date }, endDate: { $gte: date } }).lean(),
  ]);
  const onLeave = new Set(leaves.map((l) => l.employeeId));
  const byEmp = new Map(records.map((r) => [r.employeeId, r]));
  let count = 0;

  for (const emp of employees) {
    const shift = shifts.find((s) => s.id === emp.shiftId);
    if (!shift || shift.isOvernight) continue;
    const end = parseClock(shift.endTime);
    if (end === null || nowMin < end) continue; // shift abhi chal rahi hai
    if (onLeave.has(emp.id)) continue;
    const rec = byEmp.get(emp.id);
    if (rec && (rec.checkInTime || rec.status !== 'SCHEDULED')) continue; // aaya tha, ya pehle se koi status hai

    try {
      const updated = await AttendanceRecord.findOneAndUpdate(
        { employeeId: emp.id, date, checkInTime: { $exists: false }, status: { $in: ['SCHEDULED'] } },
        {
          $set: { status: 'ABSENT', isLate: false },
          $setOnInsert: {
            id: `att_${emp.id}_${date}`,
            officeId: emp.officeId,
            shiftId: emp.shiftId,
            source: 'AUTO_GEOFENCE',
            verificationStatus: 'PENDING',
          },
          $push: {
            events: newEvent('ABSENT_MARK', undefined, undefined, 0,
              `Shift ${shift.endTime} tak na office aaye, na field work ka check-in kiya -> ABSENT`),
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      broadcastAdmin('attendance', { record: updated.toObject(), reason: 'AUTO_ABSENT' });
      count += 1;
    } catch (err) {
      // Dusra record pehle se ban chuka (race) to chhod do
      if (err && err.code !== 11000) console.error('Absent mark error:', emp.id, err.message);
    }
  }
  return count;
}

// Kuch minute se location nahi aa rahi (app band / phone off / location band) -> admin ko turant batao.
// Attendance status yahan nahi badalta; sirf alert + event record hota hai.
const SIGNAL_LOST_MINUTES = Number(process.env.SIGNAL_LOST_MINUTES) || 5;
async function checkSignalLost() {
  const cutoff = new Date(Date.now() - SIGNAL_LOST_MINUTES * 60000);
  const nowMin = minutesNowIST();
  const records = await AttendanceRecord.find({
    date: todayIST(),
    signalLost: { $ne: true },
    lastPingAt: { $lt: cutoff },
    status: { $in: ['SCHEDULED', 'PRESENT', 'ON_BREAK', 'ON_DUTY'] },
  }).lean();
  if (records.length === 0) return 0;

  const shifts = await Shift.find().lean();
  let count = 0;
  for (const r of records) {
    // Sirf shift ke time me alert (shift se pehle/baad phone band hona normal hai)
    const shift = shifts.find((s) => s.id === r.shiftId);
    if (shift && !shift.isOvernight) {
      const start = parseClock(shift.startTime);
      const end = parseClock(shift.endTime);
      if (start !== null && nowMin < start - 30) continue;
      if (end !== null && nowMin >= end) continue;
    }
    const lastSeen = r.lastPingAt
      ? new Date(r.lastPingAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
      : '';
    const updated = await AttendanceRecord.findOneAndUpdate(
      { id: r.id, signalLost: { $ne: true } },
      {
        $set: { signalLost: true },
        $push: {
          events: newEvent('SIGNAL_LOST', r.lastLat, r.lastLng, 0,
            `${SIGNAL_LOST_MINUTES}+ min se location nahi aa rahi (last: ${lastSeen}). App band ya location off ho sakti hai`),
        },
      },
      { new: true }
    );
    if (updated) {
      broadcastAdmin('attendance', { record: updated.toObject(), reason: 'SIGNAL_LOST' });
      count += 1;
    }
  }
  return count;
}

// Har minute: har company ke liye alag-alag (company ka data kabhi mix nahi hota)
async function sweepAllCompanies() {
  const companies = await Company.find({}, 'id').lean();
  for (const c of companies) {
    await runWithTenant(c.id, async () => {
      await sweepExpiredExits().catch((err) => console.error('Geofence sweeper error:', err.message));
      await closeFinishedShifts().catch((err) => console.error('Shift-end sweeper error:', err.message));
      await markNoShowsLate().catch((err) => console.error('Late sweeper error:', err.message));
      await markAbsentNoShows().catch((err) => console.error('Absent sweeper error:', err.message));
      await checkSignalLost().catch((err) => console.error('Signal sweeper error:', err.message));
    });
  }
}

function startSweeper() {
  let running = false;
  setInterval(() => {
    if (running) return;
    running = true;
    sweepAllCompanies()
      .catch((err) => console.error('Sweeper error:', err.message))
      .finally(() => { running = false; });
  }, 60000);
  console.log('Geofence sweeper chalu (har 60 sec, har company ke liye)');
}

async function markSignalLost(employeeId, note = 'Employee ne app logout ya location band ki') {
  const record = await AttendanceRecord.findOne({ employeeId, date: todayIST() });
  if (!record || record.signalLost) return { ok: true };
  record.signalLost = true;
  record.events.push(newEvent('SIGNAL_LOST', record.lastLat || 0, record.lastLng || 0, 0, note));
  await record.save();
  broadcastAdmin('attendance', {
    reason: 'SIGNAL_LOST',
    record: record.toObject(),
  });
  return { ok: true, record };
}

// (sirf test ke liye) cache aur queue saaf
function _resetForTests() { cache.clear(); queues.clear(); lastBroadcast.clear(); }

module.exports = { _resetForTests, markSignalLost, processPing, processWifiPing, sweepExpiredExits, closeFinishedShifts, markNoShowsLate, markAbsentNoShows, checkSignalLost, sweepAllCompanies, startSweeper };
