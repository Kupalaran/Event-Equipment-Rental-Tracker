import { RULES } from '../config.js';
import { addDays, daysInclusive, eachDay, parseISODate } from '../utils/dates.js';

/**
 * Checks a requested rental period against the shop's rules.
 * Throws an Error whose message mentions "date" so callers/tests can recognise it.
 * Returns the number of rental days.
 */
export function validateRentalPeriod(startDate, endDate, { today, allowPast = false } = {}) {
  if (!parseISODate(startDate)) throw new Error('Start date must be a valid date (YYYY-MM-DD)');
  if (!parseISODate(endDate)) throw new Error('End date must be a valid date (YYYY-MM-DD)');
  if (endDate < startDate) throw new Error('End date cannot be before the start date');
  if (!allowPast && today && startDate < today) throw new Error('Start date cannot be in the past');
  if (today && startDate > addDays(today, RULES.MAX_ADVANCE_DAYS)) {
    throw new Error(`Start date can be at most ${RULES.MAX_ADVANCE_DAYS} days from today`);
  }
  const days = daysInclusive(startDate, endDate);
  if (days > RULES.MAX_RENTAL_DAYS) {
    throw new Error(`A rental can last at most ${RULES.MAX_RENTAL_DAYS} days per booking date range`);
  }
  return days;
}

/**
 * Highest number of units booked on any single day of [start, end].
 * Using the per-day peak (not the plain sum) means two bookings that do not overlap
 * each other can share the same unit, which is how a real rental shop works.
 *
 * @param {Array<{start_date: string, end_date: string, quantity: number}>} bookings
 */
export function peakUsage(bookings, start, end) {
  let peak = 0;
  for (const day of eachDay(start, end)) {
    const used = bookings
      .filter((b) => b.start_date <= day && b.end_date >= day)
      .reduce((sum, b) => sum + b.quantity, 0);
    if (used > peak) peak = used;
  }
  return peak;
}

/** Units of one item that are still free for the whole period. Never negative. */
export function availableQuantity({ quantityTotal, quantityUnavailable = 0, bookings, start, end }) {
  const usable = quantityTotal - quantityUnavailable;
  return Math.max(0, usable - peakUsage(bookings, start, end));
}

/**
 * Compares requested items with stock. Returns a list of shortages (empty list = OK).
 *
 * @param {Array<{equipmentId: number, quantity: number}>} requested
 * @param {Map<number, {name: string, available: number}>} stock
 */
export function findShortages(requested, stock) {
  const shortages = [];
  for (const { equipmentId, quantity } of requested) {
    const item = stock.get(equipmentId);
    if (!item) {
      shortages.push({ equipmentId, requested: quantity, available: 0, name: 'Unknown item' });
    } else if (quantity > item.available) {
      shortages.push({ equipmentId, name: item.name, requested: quantity, available: item.available });
    }
  }
  return shortages;
}

/** Merges duplicate lines for the same item ("2 mics" + "3 mics" -> "5 mics"). */
export function mergeItemLines(items) {
  const totals = {};
  items.forEach(({ equipmentId, quantity }) => {
    totals[equipmentId] = (totals[equipmentId] ?? 0) + quantity;
  });
  return Object.entries(totals).map(([equipmentId, quantity]) => ({
    equipmentId: Number(equipmentId),
    quantity,
  }));
}
