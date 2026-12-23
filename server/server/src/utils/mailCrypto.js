// Mail account ka password database me seedha nahi, encrypt karke (AES-256-GCM) rakhte hain.
// Key: .env ka MAIL_SECRET (best). Wo nahi ho to AUTH_SECRET. Secret badla to password dobara daalna padega.
const crypto = require('crypto');

function key() {
  // Koi fixed default secret nahi (wo sabko pata hota). Dono me se ek .env me hona zaroori hai.
  const secret = process.env.MAIL_SECRET || process.env.AUTH_SECRET;
  if (!secret) throw new Error('Mail ke liye .env me MAIL_SECRET (ya AUTH_SECRET) set karo');
  return crypto.createHash('sha256').update(String(secret)).digest();
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64'), tag.toString('base64'), data.toString('base64')].join(':');
}

function decrypt(stored) {
  const parts = String(stored || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('bad format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(parts[1], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt };
