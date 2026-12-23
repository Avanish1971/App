const mongoose = require('mongoose');

// Galat password / signup ki ginti. Database me hai, isliye server restart ya kai server chalne par bhi yaad rehti hai.
// expireAt par TTL index laga hai: waqt poora hote hi Mongo apne aap hata deta hai.
const LoginAttemptSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true },
  count: { type: Number, default: 0 },
  expireAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
}, { versionKey: false });

module.exports = mongoose.models.LoginAttempt || mongoose.model('LoginAttempt', LoginAttemptSchema);
