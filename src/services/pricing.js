import { RULES } from '../config.js';
import { daysInclusive, eachDay } from '../utils/dates.js';
import { round2 } from '../utils/codes.js';

/**
 * Prices a rental.
 *  - line total = quantity x daily rate x number of days
 *  - holiday surcharge = 10% of one day's rate for every rental day that is a PH holiday
 *  - deposit = 30% of the total, due before the equipment leaves the shop
 *
 * @param {{ items: Array<{equipmentId:number, name?:string, quantity:number, dailyRate:number}>,
 *           startDate: string, endDate: string, holidays?: Array<{date:string, name:string}> }} input
 */
export function quoteRental({ items, startDate, endDate, holidays = [] }) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Add at least one item to quote');
  const days = daysInclusive(startDate, endDate);
  if (days < 1) throw new Error('End date cannot be before the start date');

  const lines = items.map((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error('Quantity must be at least 1');
    }
    if (typeof item.dailyRate !== 'number' || item.dailyRate < 0) {
      throw new Error('Daily rate must be zero or more');
    }
    return { ...item, lineTotal: round2(item.quantity * item.dailyRate * days) };
  });

  const holidayDates = new Set(holidays.map((h) => h.date));
  const holidaysInRange = holidays.filter((h) => h.date >= startDate && h.date <= endDate);
  const holidayDays = eachDay(startDate, endDate).filter((day) => holidayDates.has(day)).length;

  const subtotal = round2(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const perDayRate = lines.reduce((sum, line) => sum + line.quantity * line.dailyRate, 0);
  const holidaySurcharge = round2(perDayRate * holidayDays * RULES.HOLIDAY_SURCHARGE_RATE);
  const total = round2(subtotal + holidaySurcharge);
  const depositRequired = round2(total * RULES.DEPOSIT_RATE);

  return { days, lines, subtotal, holidayDays, holidaysInRange, holidaySurcharge, total, depositRequired };
}

/**
 * Late return penalty: PHP 100 per day past the scheduled end date (e.g. 1 day late = PHP 100).
 */
export function computeLatePenalty(endDate, returnDate, ratePerDay = RULES.LATE_PENALTY_PER_DAY) {
  if (!endDate || !returnDate || returnDate <= endDate) return { lateDays: 0, penaltyTotal: 0 };
  const lateDays = daysInclusive(endDate, returnDate) - 1;
  return { lateDays, penaltyTotal: round2(lateDays * ratePerDay) };
}

/**
 * Money owed on a rental, from its payments.
 * Refunds are money going back to the customer, so they reduce "paid".
 *
 * @param {{ total:number, damageTotal?:number, penaltyTotal?:number, depositRequired:number,
 *           payments: Array<{kind:string, amount:number, status:string}> }} rental
 */
export function computeBalance({ total, damageTotal = 0, penaltyTotal = 0, depositRequired, payments }) {
  let paid = 0;
  for (const payment of payments) {
    if (payment.status !== 'paid') continue;
    paid += payment.kind === 'refund' ? -payment.amount : payment.amount;
  }
  paid = round2(paid);
  const amountDue = round2(total + damageTotal + penaltyTotal);
  const balance = round2(amountDue - paid);
  return {
    amountDue,
    paid,
    balance: Math.max(0, balance),
    credit: balance < 0 ? round2(-balance) : 0, // overpaid: shop owes the customer this much
    depositPaid: paid >= depositRequired,
    depositRemaining: round2(Math.max(0, depositRequired - paid)),
  };
}

/** Amount the customer should pay online next: the rest of the deposit first, then the balance. */
export function nextAmountDue(balanceInfo) {
  if (balanceInfo.depositRemaining > 0) return { kind: 'deposit', amount: balanceInfo.depositRemaining };
  if (balanceInfo.balance > 0) return { kind: 'balance', amount: balanceInfo.balance };
  return null;
}
