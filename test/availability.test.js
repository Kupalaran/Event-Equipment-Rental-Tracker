import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  availableQuantity,
  findShortages,
  mergeItemLines,
  peakUsage,
  validateRentalPeriod,
} from '../src/services/availability.js';

const bookings = [
  { start_date: '2026-12-01', end_date: '2026-12-03', quantity: 3 },
  { start_date: '2026-12-03', end_date: '2026-12-05', quantity: 2 },
  { start_date: '2026-12-10', end_date: '2026-12-12', quantity: 6 },
];

describe('peakUsage', () => {
  test('uses the busiest single day, not the sum of all bookings', () => {
    assert.equal(peakUsage(bookings, '2026-12-01', '2026-12-05'), 5); // Dec 3: 3 + 2
    assert.equal(peakUsage(bookings, '2026-12-04', '2026-12-05'), 2);
  });
  test('no bookings in range means zero', () => {
    assert.equal(peakUsage(bookings, '2026-12-06', '2026-12-09'), 0);
  });
  test('boundary: a one-day range on the last day of a booking counts it', () => {
    assert.equal(peakUsage(bookings, '2026-12-12', '2026-12-12'), 6);
  });
});

describe('availableQuantity', () => {
  test('subtracts the peak and units out of service', () => {
    assert.equal(
      availableQuantity({ quantityTotal: 8, quantityUnavailable: 1, bookings, start: '2026-12-01', end: '2026-12-05' }),
      2,
    );
  });
  test('never returns a negative number when overbooked', () => {
    assert.equal(availableQuantity({ quantityTotal: 4, bookings, start: '2026-12-10', end: '2026-12-10' }), 0);
  });
  test('boundary: exactly fully booked is 0, one more unit is 1', () => {
    assert.equal(availableQuantity({ quantityTotal: 6, bookings, start: '2026-12-11', end: '2026-12-11' }), 0);
    assert.equal(availableQuantity({ quantityTotal: 7, bookings, start: '2026-12-11', end: '2026-12-11' }), 1);
  });
});

describe('findShortages', () => {
  const stock = new Map([
    [1, { name: 'Mic', available: 5 }],
    [2, { name: 'Speaker', available: 0 }],
  ]);
  test('returns nothing when everything fits', () => {
    assert.deepEqual(findShortages([{ equipmentId: 1, quantity: 5 }], stock), []);
  });
  test('reports items that are short or unknown', () => {
    const result = findShortages([{ equipmentId: 1, quantity: 6 }, { equipmentId: 2, quantity: 1 }, { equipmentId: 9, quantity: 1 }], stock);
    assert.deepEqual(result.map((s) => s.equipmentId), [1, 2, 9]);
    assert.equal(result[0].available, 5);
  });
  test('boundary: requesting exactly what is available is allowed', () => {
    assert.equal(findShortages([{ equipmentId: 1, quantity: 5 }], stock).length, 0);
  });
});

describe('mergeItemLines', () => {
  test('adds up duplicate lines for the same item', () => {
    assert.deepEqual(mergeItemLines([{ equipmentId: 3, quantity: 2 }, { equipmentId: 3, quantity: 4 }, { equipmentId: 1, quantity: 1 }]), [
      { equipmentId: 1, quantity: 1 },
      { equipmentId: 3, quantity: 6 },
    ]);
  });
  test('empty list stays empty', () => {
    assert.deepEqual(mergeItemLines([]), []);
  });
});

describe('validateRentalPeriod', () => {
  const today = '2026-12-06';
  test('returns the number of days for a valid future period', () => {
    assert.equal(validateRentalPeriod('2026-12-24', '2026-12-26', { today }), 3);
  });
  test('rejects end before start, past dates and bad dates', () => {
    assert.throws(() => validateRentalPeriod('2026-12-26', '2026-12-24', { today }), /before the start date/);
    assert.throws(() => validateRentalPeriod('2026-12-01', '2026-12-02', { today }), /in the past/);
    assert.throws(() => validateRentalPeriod('2026-12-40', '2026-12-41', { today }), /valid date/);
  });
  test('boundary: today is allowed, 30 days is allowed, 31 is not', () => {
    assert.equal(validateRentalPeriod(today, today, { today }), 1);
    assert.equal(validateRentalPeriod('2027-01-01', '2027-01-30', { today }), 30);
    assert.throws(() => validateRentalPeriod('2027-01-01', '2027-01-31', { today }), /at most 30 days/);
  });
});
