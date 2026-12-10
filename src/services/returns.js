import { RULES } from '../config.js';
import { round2 } from '../utils/codes.js';

/**
 * Checks one line of the return checklist and computes its damage charge.
 *  - every unit that went out must be counted as returned-good, damaged or missing
 *  - damaged unit: 25% of replacement cost (repair fee)
 *  - missing unit: 100% of replacement cost
 */
export function assessReturnLine({ quantityOut, returnedGood, damaged, missing, replacementCost }) {
  const counts = { returnedGood, damaged, missing };
  for (const [field, value] of Object.entries(counts)) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${field} must be a whole number of 0 or more`);
    }
  }
  const counted = returnedGood + damaged + missing;
  if (counted !== quantityOut) {
    throw new Error(`Count mismatch: ${quantityOut} out but ${counted} counted (good + damaged + missing)`);
  }
  const damageCharge = round2(damaged * replacementCost * RULES.DAMAGE_FEE_RATE + missing * replacementCost);
  return { quantityOut, returnedGood, damaged, missing, damageCharge };
}

/** Totals for the whole checklist. */
export function summarizeReturn(lines) {
  return lines.reduce(
    (summary, line) => ({
      returnedGood: summary.returnedGood + line.returnedGood,
      damaged: summary.damaged + line.damaged,
      missing: summary.missing + line.missing,
      damageTotal: round2(summary.damageTotal + line.damageCharge),
    }),
    { returnedGood: 0, damaged: 0, missing: 0, damageTotal: 0 },
  );
}
