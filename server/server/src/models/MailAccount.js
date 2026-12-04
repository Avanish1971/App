const mongoose = require('mongoose');

// Company ka ek mail account (portal ke Email tab ke liye). Password encrypt hokar passEnc me rehta hai.
const MailAccountSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true }, // hamesha 'main'
  email: String,
  displayName: String,
  user: String,
  passEnc: String,
  imapHost: String,
  imapPort: Number,
  imapSecure: Boolean,
  smtpHost: String,
  smtpPort: Number,
  smtpSecure: Boolean,
  signature: String,
}, { timestamps: true, versionKey: false });

MailAccountSchema.plugin(require('../utils/tenant').tenantPlugin);

module.exports = mongoose.model('MailAccount', MailAccountSchema);
