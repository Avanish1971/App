// Login / signup ki had (database me). Limiter me koi dikkat aaye to login band nahi hota (fail-open), bas warning aati hai.
const LoginAttempt = require('../models/LoginAttempt');

const warn = (e) => console.warn('rateLimit:', e.message);

async function isBlocked(key, max) {
  try {
    const d = await LoginAttempt.findOne({ key, expireAt: { $gt: new Date() } }).lean();
    return Boolean(d && d.count >= max);
  } catch (e) {
    warn(e);
    return false;
  }
}

// key ki ginti 1 badhao (window khatam ho gayi ho to naye sire se)
async function hit(key, windowMs) {
  try {
    const now = new Date();
    const bumped = await LoginAttempt.findOneAndUpdate({ key, expireAt: { $gt: now } }, { $inc: { count: 1 } });
    if (bumped) return;
    try {
      await LoginAttempt.findOneAndUpdate(
        { key },
        { $set: { count: 1, expireAt: new Date(now.getTime() + windowMs) } },
        { upsert: true }
      );
    } catch (e) {
      if (e && e.code === 11000) await LoginAttempt.updateOne({ key }, { $inc: { count: 1 } }); // do request saath aayi
      else throw e;
    }
  } catch (e) {
    warn(e);
  }
}

const recordFail = hit;

async function clearFails(key) {
  try {
    await LoginAttempt.deleteOne({ key });
  } catch (e) {
    warn(e);
  }
}

async function countOf(key) {
  try {
    const d = await LoginAttempt.findOne({ key, expireAt: { $gt: new Date() } }).lean();
    return d ? d.count : 0;
  } catch (e) {
    warn(e);
    return 0;
  }
}

module.exports = { isBlocked, hit, recordFail, clearFails, countOf };
