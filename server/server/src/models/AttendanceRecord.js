const mongoose = require('mongoose');

const AttendanceEventSchema = new mongoose.Schema({
  id: String,
  timestamp: String,
  eventType: String,
  latitude: Number,
  longitude: Number,
  accuracy: Number,
  note: String,
}, { _id: false });

const ClientVisitSchema = new mongoose.Schema({
  visitId: String,
  contactPerson: String,
  contactPhone: String,
  accuracy: Number,
  clientName: String,
  clientLocation: String,
  purpose: String,
  timestamp: String,
  latitude: Number,
  longitude: Number,
}, { _id: false });

const AttendanceRecordSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true, index: true },
  date: { type: String, required: true, index: true },
  officeId: String,
  shiftId: String,
  status: {
    type: String,
    enum: ['SCHEDULED', 'PRESENT', 'ON_BREAK', 'ON_DUTY', 'WFH', 'ON_LEAVE', 'ABSENT', 'OUTSIDE_GEOFENCE', 'HALF_DAY', 'CHECKED_OUT'],
    default: 'SCHEDULED',
  },
  checkInTime: String,
  checkInLat: Number,
  checkInLng: Number,
  checkInAccuracy: Number,
  checkOutTime: String,
  checkOutLat: Number,
  checkOutLng: Number,
  workingMinutes: { type: Number, default: 0 },
  breakMinutes: { type: Number, default: 0 },
  overtimeMinutes: { type: Number, default: 0 },
  isLate: { type: Boolean, default: false },
  isEarlyExit: { type: Boolean, default: false },
  // Din kaise band hua: shift puri hui ya shift se pehle gaye (admin ko dikhane ke liye)
  shiftCompleted: { type: Boolean, default: false },
  checkOutReason: { type: String, enum: ['SHIFT_COMPLETE', 'SHIFT_COMPLETE_AUTO', 'DAY_END_AUTO', 'EARLY_EXIT'] },
  shiftMinutes: { type: Number, default: 0 }, // shift ke kul minute (end - start)
  source: { type: String, enum: ['AUTO_GEOFENCE', 'MANUAL', 'ADMIN'], default: 'MANUAL' },
  verificationStatus: { type: String, enum: ['VERIFIED', 'PENDING', 'FLAGGED_REVIEW', 'REJECTED'], default: 'PENDING' },
  manualReason: String, // admin ne manual PRESENT lagayi to karan
  markedBy: String, // manual attendance kisne lagayi
  // Geofence tracking (server khud bharta hai)
  outsideSince: Date,
  outsideAnchorLat: Number, // "bahar" ki pehli saaf reading (agle readings isse mila kar dekhte hain: sthir hai ya GPS idhar-udhar ho raha hai)
  outsideAnchorLng: Number,
  exitWarnedAt: Date, // chetavani ("bahar ho, wapas aao") kab gayi
  lastCallAt: Date, // admin ne last call kab kiya
  lastCallBy: String,
  callCount: { type: Number, default: 0 },
  exitNoticeAt: Date, // "office se bahar" ka event aakhri baar kab likha (baar-baar na likhe)
  lastGoodAt: Date, // aakhri bharose layak (accuracy theek) location kab aayi
  glitchStreak: { type: Number, default: 0 }, // lagatar kitni location "achanak bahut door kood gayi" mani gayi
  outsideStreak: { type: Number, default: 0 }, // lagatar kitni ping office ke bahar aayi (GPS ke ek-do jhatke ignore karne ke liye)
  lastPingAt: Date,
  // Office se bahar jaana-aana: kab gaya, kab wapas aaya, kitne minute bahar raha
  outings: [{
    _id: false,
    leftAt: String, // ISO
    leftTime: String, // "11:20 AM"
    returnedAt: String,
    returnedTime: String,
    minutes: Number,
  }],
  totalOutMinutes: { type: Number, default: 0 },
  locationType: String, // field staff: 'OFFICE' (office me) / 'FIELD' (bahar)
  signalLost: Boolean, // true = kuch minute se location nahi aa rahi (app band / location band)
  lastLat: Number,
  lastLng: Number,
  lastDistanceMeters: Number,
  insideGeofence: Boolean,
  clientVisit: ClientVisitSchema, // sabse latest visit
  clientVisits: [ClientVisitSchema], // aaj ke saare visits
  events: [AttendanceEventSchema],
}, { timestamps: true, versionKey: false });

// One attendance record per employee per day
AttendanceRecordSchema.index({ employeeId: 1, date: 1 }, { unique: true });

AttendanceRecordSchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.model('AttendanceRecord', AttendanceRecordSchema);