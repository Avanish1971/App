// Password ko hash karke rakho (plain text nahi). Koi extra package nahi.
const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const buf = await scrypt(String(password), salt, 64);
  return `scrypt$${salt}$${buf.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  const [alg, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const buf = await scrypt(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === buf.length && crypto.timingSafeEqual(expected, buf);
}

const isHashed = (stored) => /^scrypt\$[0-9a-f]+\$[0-9a-f]+$/.test(String(stored || ''));

// Mazboot random password (0/O, 1/l/I jaise confusing akshar nahi). Kam se kam 10 akshar, upar-neeche akshar + number + chinh.
function generatePassword(len = 10) {
  const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const lower = 'abcdefghijkmnopqrstuvwxyz';
  const digit = '23456789';
  const sym = '@#$%&*!?';
  const all = upper + lower + digit + sym;
  const pick = (set) => set[crypto.randomInt(set.length)];
  const chars = [pick(upper), pick(lower), pick(digit), pick(sym)];
  while (chars.length < Math.max(len, 8)) chars.push(pick(all));
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

module.exports = { hashPassword, verifyPassword, isHashed, generatePassword };
