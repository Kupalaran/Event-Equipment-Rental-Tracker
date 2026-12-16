import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeBalance, computeLatePenalty, nextAmountDue, quoteRental } from '../src/services/pricing.js';

const items = [
  { equipmentId: 1, name: 'Line array', quantity: 2, dailyRate: 2500 },
  { equipmentId: 2, name: 'Mic', quantity: 4, dailyRate: 600 },
];

describe('quoteRental', () => {
  test('prices quantity x rate x days and a 30% deposit', () => {
    const q = quoteRental({ items, startDate: '2026-12-10', endDate: '2026-12-12' });
    assert.equal(q.days, 3);
    assert.equal(q.subtotal, 22200); // (5000 + 2400) x 3
    assert.equal(q.holidaySurcharge, 0);
    assert.equal(q.total, 22200);
    assert.equal(q.depositRequired, 6660);
  });
  test('adds 10% of a day per holiday inside the period', () => {
    const holidays = [
      { date: '2026-12-25', name: 'Christmas Day' },
      { date: '2026-12-30', name: 'Rizal Day' },
    ];
    const q = quoteRental({ items, startDate: '2026-12-24', endDate: '2026-12-26', holidays });
    assert.equal(q.holidayDays, 1);
    assert.equal(q.holidaySurcharge, 740); // 7400/day x 10%
    assert.equal(q.total, 22940);
    assert.deepEqual(q.holidaysInRange.map((h) => h.name), ['Christmas Day']);
  });
  test('rejects empty items and bad quantities', () => {
    assert.throws(() => quoteRental({ items: [], startDate: '2026-12-10', endDate: '2026-12-10' }), /at least one item/);
    assert.throws(() => quoteRental({ items: [{ ...items[0], quantity: 0 }], startDate: '2026-12-10', endDate: '2026-12-10' }), /Quantity/);
  });
  test('boundary: a one-day rental of a free item costs nothing', () => {
    const q = quoteRental({ items: [{ equipmentId: 9, quantity: 1, dailyRate: 0 }], startDate: '2026-12-10', endDate: '2026-12-10' });
    assert.equal(q.days, 1);
    assert.equal(q.total, 0);
    assert.equal(q.depositRequired, 0);
  });
});

describe('computeBalance', () => {
  const rental = { total: 10000, damageTotal: 0, depositRequired: 3000 };
  test('subtracts paid payments only', () => {
    const b = computeBalance({
      ...rental,
      payments: [
        { kind: 'deposit', amount: 3000, status: 'paid' },
        { kind: 'balance', amount: 2000, status: 'pending' },
      ],
    });
    assert.equal(b.paid, 3000);
    assert.equal(b.balance, 7000);
    assert.equal(b.depositPaid, true);
  });
  test('refunds reduce the amount paid; overpayment shows as credit', () => {
    const b = computeBalance({
      ...rental,
      payments: [
        { kind: 'deposit', amount: 12000, status: 'paid' },
        { kind: 'refund', amount: 1000, status: 'paid' },
      ],
    });
    assert.equal(b.paid, 11000);
    assert.equal(b.balance, 0);
    assert.equal(b.credit, 1000);
  });
  test('boundary: paying exactly the deposit counts as deposit paid', () => {
    const b = computeBalance({ ...rental, damageTotal: 500, payments: [{ kind: 'deposit', amount: 2999.99, status: 'paid' }] });
    assert.equal(b.depositPaid, false);
    assert.equal(b.depositRemaining, 0.01);
    const b2 = computeBalance({ ...rental, payments: [{ kind: 'deposit', amount: 3000, status: 'paid' }] });
    assert.equal(b2.depositPaid, true);
    assert.equal(b2.depositRemaining, 0);
  });
});

describe('nextAmountDue', () => {
  test('asks for the rest of the deposit first', () => {
    assert.deepEqual(nextAmountDue({ depositRemaining: 500, balance: 9000 }), { kind: 'deposit', amount: 500 });
  });
  test('then the balance', () => {
    assert.deepEqual(nextAmountDue({ depositRemaining: 0, balance: 9000 }), { kind: 'balance', amount: 9000 });
  });
  test('boundary: nothing due returns null', () => {
    assert.equal(nextAmountDue({ depositRemaining: 0, balance: 0 }), null);
  });
});

describe('computeLatePenalty', () => {
  test('charges PHP 100 per late day (1 day = 100, 3 days = 300)', () => {
    assert.deepEqual(computeLatePenalty('2026-12-10', '2026-12-11'), { lateDays: 1, penaltyTotal: 100 });
    assert.deepEqual(computeLatePenalty('2026-12-10', '2026-12-13'), { lateDays: 3, penaltyTotal: 300 });
  });
  test('boundary: on-time or early return has zero penalty', () => {
    assert.deepEqual(computeLatePenalty('2026-12-10', '2026-12-10'), { lateDays: 0, penaltyTotal: 0 });
    assert.deepEqual(computeLatePenalty('2026-12-10', '2026-12-09'), { lateDays: 0, penaltyTotal: 0 });
  });
  test('computeBalance includes late penalty in amountDue and balance', () => {
    const b = computeBalance({
      total: 1000,
      damageTotal: 0,
      penaltyTotal: 100,
      depositRequired: 300,
      payments: [{ kind: 'deposit', amount: 300, status: 'paid' }],
    });
    assert.equal(b.amountDue, 1100);
    assert.equal(b.balance, 800);
  });
});
