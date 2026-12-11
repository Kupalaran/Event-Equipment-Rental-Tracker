import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { requireEmail, requireInt, requireMoney, requirePassword, requireString } from '../src/utils/validate.js';
import { HttpError } from '../src/utils/httpError.js';

describe('validators', () => {
  test('return cleaned values', () => {
    assert.equal(requireString('  Stage  ', 'Name'), 'Stage');
    assert.equal(requireEmail(' Owner01@Example.com '), 'owner01@example.com');
    assert.equal(requireInt('5', 'Quantity', { min: 1 }), 5);
    assert.equal(requireMoney('1500.50', 'Amount'), 1500.5);
    assert.equal(requirePassword('Rental2026!'), 'Rental2026!');
  });
  test('throw a 400 HttpError with a readable message', () => {
    assert.throws(() => requireString('', 'Venue'), (e) => e instanceof HttpError && e.status === 400 && /Venue is required/.test(e.message));
    assert.throws(() => requireEmail('not-an-email'), /valid email/);
    assert.throws(() => requireInt(1.5, 'Quantity'), /whole number/);
    assert.throws(() => requireMoney(10.555, 'Amount'), /2 decimal places/);
    assert.throws(() => requirePassword('password'), /letter and one number/);
  });
  test('boundary: min and max are inclusive', () => {
    assert.equal(requireInt(1, 'Quantity', { min: 1, max: 3 }), 1);
    assert.equal(requireInt(3, 'Quantity', { min: 1, max: 3 }), 3);
    assert.throws(() => requireInt(0, 'Quantity', { min: 1 }), /at least 1/);
    assert.equal(requirePassword('abcdefg1'), 'abcdefg1'); // exactly 8
    assert.throws(() => requirePassword('abcdef1'), /at least 8/);
  });
});
