// Employee ke password ki encrypted copy (AES-256-GCM): sirf admin "दिखाओ" dabaye tab server khol kar dikhata hai.
// Login hash se hi hota hai; ye copy sirf admin ko password batane ke liye hai.
// Key: .env ka PASSWORD_VIEW_SECRET (best, ek baar set karke kabhi mat badlo). Wo na ho to AUTH_SECRET.
// Dhyan: ye secret badla to purani copies khul nahi paayengi (tab "Naya password banao" use karo).
const crypto = require('crypto');

function key() {
  const secret = process.env.PASSWORD_VIEW_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error('.env me PASSWORD_VIEW_SECRET (ya AUTH_SECRET) set karo');
  return crypto.createHash('sha256').update(`employee-password-vault|${secret}`).digest();
}

function seal(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return ['pv1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), data.toString('base64')].join(':');
}

function open(stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'pv1') throw new Error('bad format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(parts[1], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { seal, open };
