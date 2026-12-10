import crypto from 'node:crypto';

// Passwords are hashed with scrypt (built into Node's crypto module) and a random salt.
// Stored format: scrypt$<salt hex>$<hash hex>

const KEY_LENGTH = 64;

/** crypto.scrypt uses a Node callback; wrapping it in a Promise lets callers use await. */
function scryptAsync(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, KEY_LENGTH, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [scheme, saltHex, hashHex] = String(stored).split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await scryptAsync(password, Buffer.from(saltHex, 'hex'));
  // timingSafeEqual: comparison time does not reveal how many bytes matched.
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

/** A random session token (sent to the browser) and its SHA-256 hash (stored in the database). */
export function createSessionToken() {
  const token = crypto.randomBytes(32).toString('hex');
  return { token, tokenHash: hashToken(token) };
}

export const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** Constant-time string comparison, used for webhook tokens. */
export function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}
