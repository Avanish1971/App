const mongoose = require('mongoose');

// Singleton document — only ONE policy record ever exists (id: 'policy_global')
const AttendancePolicySchema = new mongoose.Schema({
  id: { type: String, default: 'policy_global', unique: true },
  geofenceRadiusMeters: Number,
  gpsAccuracyMaxMeters: Number,
  exitGracePeriodMinutes: Number,
  exitWarnMinutes: Number, // office radius se itne min bahar ho to chetavani (phone par alarm + admin call). Half day isse baad (kam se kam +5 min)
  gracePeriodForLateMinutes: Number,
  lateMarkThresholdMinutes: Number,
  halfDayThresholdHours: Number,
  autoCheckoutTime: String,
  requireMockLocationCheck: Boolean,
  allowOfflineAttendance: Boolean,
}, { timestamps: true, versionKey: false });

AttendancePolicySchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.model('AttendancePolicy', AttendancePolicySchema);
