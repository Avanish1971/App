const mongoose = require('mongoose');

// Admin ne jise apne portal ka (seemit) access diya: alag login email + password, aur har section ke liye View / Edit permission.
const PortalUserSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  employeeId: { type: String, required: true }, // kis employee ko access mila
  name: { type: String, default: '' },
  position: { type: String, default: '' }, // jaise "HR Manager"
  email: { type: String, required: true, lowercase: true, trim: true }, // login ID (company ke naam se bani)
  passwordHash: { type: String, required: true },
  permissions: { type: mongoose.Schema.Types.Mixed, default: {} }, // { employees: 'edit', monthly: 'view', ... }
  status: { type: String, enum: ['ACTIVE', 'DISABLED'], default: 'ACTIVE' },
  createdAt: String,
  updatedAt: String,
  lastLoginAt: String,
}, { versionKey: false, minimize: false });

PortalUserSchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.model('PortalUser', PortalUserSchema);
