import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { assessReturnLine, summarizeReturn } from '../src/services/returns.js';

describe('assessReturnLine', () => {
  test('all units back in good condition costs nothing', () => {
    const line = assessReturnLine({ quantityOut: 4, returnedGood: 4, damaged: 0, missing: 0, replacementCost: 15000 });
    assert.equal(line.damageCharge, 0);
  });
  test('damaged = 25% of replacement cost, missing = 100%', () => {
    const line = assessReturnLine({ quantityOut: 4, returnedGood: 2, damaged: 1, missing: 1, replacementCost: 15000 });
    assert.equal(line.damageCharge, 18750); // 3750 + 15000
  });
  test('rejects counts that do not add up or are negative', () => {
    assert.throws(() => assessReturnLine({ quantityOut: 4, returnedGood: 3, damaged: 0, missing: 0, replacementCost: 1 }), /Count mismatch/);
    assert.throws(() => assessReturnLine({ quantityOut: 1, returnedGood: 2, damaged: -1, missing: 0, replacementCost: 1 }), /damaged must be/);
    assert.throws(() => assessReturnLine({ quantityOut: 1, returnedGood: 0.5, damaged: 0.5, missing: 0, replacementCost: 1 }), /returnedGood must be/);
  });
  test('boundary: every unit missing charges the full replacement cost', () => {
    const line = assessReturnLine({ quantityOut: 2, returnedGood: 0, damaged: 0, missing: 2, replacementCost: 900 });
    assert.equal(line.damageCharge, 1800);
  });
});

describe('summarizeReturn', () => {
  test('adds up every line', () => {
    const summary = summarizeReturn([
      { returnedGood: 3, damaged: 1, missing: 0, damageCharge: 100.1 },
      { returnedGood: 0, damaged: 0, missing: 1, damageCharge: 200.2 },
    ]);
    assert.deepEqual(summary, { returnedGood: 3, damaged: 1, missing: 1, damageTotal: 300.3 });
  });
  test('boundary: empty checklist sums to zero', () => {
    assert.deepEqual(summarizeReturn([]), { returnedGood: 0, damaged: 0, missing: 0, damageTotal: 0 });
  });
});
