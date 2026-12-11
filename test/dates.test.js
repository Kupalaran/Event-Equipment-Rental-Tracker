import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, daysInclusive, eachDay, overlapDays, parseISODate, rangesOverlap, todayISO } from '../src/utils/dates.js';

describe('parseISODate', () => {
  test('accepts a real calendar date', () => {
    assert.equal(parseISODate('2026-12-25').toISOString(), '2026-12-25T00:00:00.000Z');
  });
  test('rejects impossible dates and wrong formats', () => {
    assert.equal(parseISODate('2026-02-30'), null);
    assert.equal(parseISODate('12/25/2026'), null);
    assert.equal(parseISODate(20261225), null);
  });
  test('boundary: accepts Feb 29 on a leap year only', () => {
    assert.ok(parseISODate('2028-02-29'));
    assert.equal(parseISODate('2027-02-29'), null);
  });
});

describe('daysInclusive / addDays / eachDay', () => {
  test('counts both ends of the range', () => {
    assert.equal(daysInclusive('2026-12-24', '2026-12-26'), 3);
  });
  test('boundary: same day is 1 day, across a year end works', () => {
    assert.equal(daysInclusive('2026-12-24', '2026-12-24'), 1);
    assert.equal(addDays('2026-12-31', 1), '2027-01-01');
    assert.deepEqual(eachDay('2026-12-30', '2027-01-01'), ['2026-12-30', '2026-12-31', '2027-01-01']);
  });
  test('throws on an invalid date', () => {
    assert.throws(() => daysInclusive('bad', '2026-01-01'), /Invalid date/);
    assert.throws(() => addDays('2026-13-01', 1), /Invalid date/);
  });
});

describe('rangesOverlap / overlapDays', () => {
  test('ranges that share a day overlap', () => {
    assert.equal(rangesOverlap('2026-12-01', '2026-12-03', '2026-12-03', '2026-12-05'), true);
    assert.equal(overlapDays('2026-12-01', '2026-12-10', '2026-12-05', '2026-12-20'), 6);
  });
  test('ranges that only touch end-to-start without sharing a day do not overlap', () => {
    assert.equal(rangesOverlap('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'), false);
    assert.equal(overlapDays('2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'), 0);
  });
  test('todayISO returns the Manila date for a UTC instant', () => {
    // 2026-12-06 20:00 UTC is already Dec 7 in Manila (UTC+8)
    assert.equal(todayISO(new Date('2026-12-06T20:00:00Z')), '2026-12-07');
  });
});
