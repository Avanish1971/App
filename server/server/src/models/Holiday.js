const mongoose = require('mongoose');

// Company ki chhutti (Diwali, Holi, 26 January...). Weekly off (Sunday) alag se .env me WEEKLY_OFF_DAYS se chalta hai.
const HolidaySchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  date: { type: String, required: true, unique: true }, // YYYY-MM-DD (ek din ki ek hi holiday)
  name: { type: String, required: true },
  createdBy: String,
}, { timestamps: true, versionKey: false });

HolidaySchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.models.Holiday || mongoose.model('Holiday', HolidaySchema);
