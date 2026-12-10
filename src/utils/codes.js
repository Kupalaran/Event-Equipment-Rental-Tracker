import crypto from 'node:crypto';

// Unambiguous characters only (no 0/O, 1/I) so staff can read codes aloud over the phone.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Random human-friendly code, e.g. randomCode('RNT') -> "RNT-7KQ2MX". Uses crypto, not Math.random. */
export function randomCode(prefix, length = 6) {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (const byte of bytes) code += ALPHABET[byte % ALPHABET.length];
  return `${prefix}-${code}`;
}

export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export const peso = (n) =>
  new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(n);
