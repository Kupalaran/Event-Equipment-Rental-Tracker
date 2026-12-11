import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSessionToken, hashPassword, hashToken, safeEqual, verifyPassword } from '../src/services/auth.js';

describe('password hashing (async, crypto.scrypt)', () => {
  test('resolves with a salted hash that verifies', async () => {
    const hash = await hashPassword('Rental2026!');
    assert.match(hash, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.equal(await verifyPassword('Rental2026!', hash), true);
  });
  test('the same password gets a different salt each time', async () => {
    assert.notEqual(await hashPassword('same-pass1'), await hashPassword('same-pass1'));
  });
  test('wrong password or a malformed stored hash returns false', async () => {
    const hash = await hashPassword('Rental2026!');
    assert.equal(await verifyPassword('rental2026!', hash), false);
    assert.equal(await verifyPassword('Rental2026!', 'plain-text-password'), false);
  });
});

describe('session tokens', () => {
  test('token is random and only its hash is stored', () => {
    const a = createSessionToken();
    const b = createSessionToken();
    assert.notEqual(a.token, b.token);
    assert.equal(a.tokenHash, hashToken(a.token));
    assert.notEqual(a.tokenHash, a.token);
  });
  test('safeEqual compares in constant time and handles different lengths', () => {
    assert.equal(safeEqual('abc', 'abc'), true);
    assert.equal(safeEqual('abc', 'abd'), false);
    assert.equal(safeEqual('abc', 'abcd'), false);
  });
});
