// Runs the SAME test cases against the AI slop functions and the engineered services.
// Run with: npm run test:slop   (the slop version is expected to fail several cases)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as slop from './booking-slop.js';
import { availableQuantity, validateRentalPeriod } from '../src/services/availability.js';
import { quoteRental } from '../src/services/pricing.js';
import { assessReturnLine } from '../src/services/returns.js';

// Each version is wrapped in the same small interface so the cases can be shared.
const versions = {
  engineered: {
    available: (total, bookings, start, end) =>
      availableQuantity({
        quantityTotal: total,
        bookings: bookings.map((b) => ({ start_date: b.start, end_date: b.end, quantity: b.qty })),
        start,
        end,
      }),
    price: (rate, qty, start, end) => {
      validateRentalPeriod(start, end, { allowPast: true });
      return quoteRental({ items: [{ equipmentId: 1, quantity: qty, dailyRate: rate }], startDate: start, endDate: end }).total;
    },
    damage: (out, good, damaged, missing, cost) =>
      assessReturnLine({ quantityOut: out, returnedGood: good, damaged, missing, replacementCost: cost }).damageCharge,
  },
  slop: {
    available: (total, bookings, start, end) =>
      slop.checkAvailability({ id: 1, qty: total }, bookings.map((b) => ({ ...b, itemId: 1 })), start, end),
    price: (rate, qty, start, end) => slop.calculatePrice({ price: rate }, qty, start, end).total,
    damage: (out, good, damaged, missing, cost) => slop.calculateDamage(out, damaged, missing, cost),
  },
};

for (const [name, v] of Object.entries(versions)) {
  describe(`${name} version`, () => {
    test('a booking that overlaps only part of the requested dates still holds the unit', () => {
      // 2 speakers booked Dec 9-11; customer asks for Dec 10-12 -> 0 free
      assert.equal(v.available(2, [{ start: '2026-12-09', end: '2026-12-11', qty: 2 }], '2026-12-10', '2026-12-12'), 0);
    });
    test('available quantity is never negative', () => {
      assert.ok(v.available(1, [{ start: '2026-12-10', end: '2026-12-10', qty: 3 }], '2026-12-10', '2026-12-10') >= 0);
    });
    test('a same-day rental is charged for 1 day', () => {
      assert.equal(v.price(1000, 1, '2026-12-10', '2026-12-10'), 1000);
    });
    test('a 3-day rental (10th to 12th) is charged for 3 days', () => {
      assert.equal(v.price(1000, 2, '2026-12-10', '2026-12-12'), 6000);
    });
    test('end date before start date is rejected', () => {
      assert.throws(() => v.price(1000, 1, '2026-12-12', '2026-12-10'));
    });
    test('a negative quantity is rejected', () => {
      assert.throws(() => v.price(1000, -2, '2026-12-10', '2026-12-10'));
    });
    test('a damaged (repairable) unit is charged 25%, not the full replacement cost', () => {
      assert.equal(v.damage(2, 1, 1, 0, 10000), 2500);
    });
    test('return counts that do not add up are rejected', () => {
      assert.throws(() => v.damage(4, 1, 0, 0, 10000));
    });
  });
}
