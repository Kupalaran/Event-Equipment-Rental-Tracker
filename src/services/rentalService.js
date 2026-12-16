import { getDb, transaction } from '../db/index.js';
import { activeBookings, addUnavailable, findEquipmentByIds } from '../models/equipment.js';
import { assignUnitsForRental, releaseUnitsFromRental } from '../models/equipmentUnits.js';
import {
  findRentalById,
  insertRental,
  insertReturnCheck,
  listRentalItems,
  listReturnChecks,
  replaceRental,
  setDamageTotal,
  setPenalty,
  setRentalStatus,
} from '../models/rentals.js';
import { listRentalPayments } from '../models/payments.js';
import { availableQuantity, findShortages, mergeItemLines, validateRentalPeriod } from './availability.js';
import { computeBalance, computeLatePenalty, nextAmountDue, quoteRental } from './pricing.js';
import { assessReturnLine, summarizeReturn } from './returns.js';
import { getHolidaysInRange } from './holidays.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { randomCode } from '../utils/codes.js';
import { todayISO } from '../utils/dates.js';

// Allowed status changes. "returned" is reached only through the return checklist.
export const STATUS_TRANSITIONS = Object.freeze({
  reserved: ['released', 'cancelled'],
  released: ['returned'],
  returned: [],
  cancelled: [],
});

export function canTransition(from, to) {
  return (STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/** Free units per item for a period (used by the catalog's availability check). */
export function availabilityFor(equipment, startDate, endDate, excludeRentalId = null) {
  const ids = equipment.map((e) => e.id);
  const bookings = activeBookings(ids, startDate, endDate, excludeRentalId);
  return equipment.map((item) => ({
    ...item,
    available: availableQuantity({
      quantityTotal: item.quantity_total,
      quantityUnavailable: item.quantity_unavailable,
      bookings: bookings.filter((b) => b.equipment_id === item.id),
      start: startDate,
      end: endDate,
    }),
  }));
}

/**
 * Validates a booking request and prices it. Throws 400 for bad input and
 * 409 when the shop does not have enough units for those dates.
 */
export function prepareBooking(input, { holidays = [], excludeRentalId = null, today = todayISO(), allowPast = false } = {}) {
  try {
    validateRentalPeriod(input.startDate, input.endDate, { today, allowPast });
  } catch (error) {
    throw badRequest(error.message);
  }

  const requested = mergeItemLines(input.items);
  const equipment = findEquipmentByIds(requested.map((i) => i.equipmentId));
  const byId = new Map(equipment.map((e) => [e.id, e]));

  for (const { equipmentId } of requested) {
    const item = byId.get(equipmentId);
    if (!item) throw notFound(`Equipment #${equipmentId} was not found`);
    if (!item.active) throw badRequest(`${item.name} is not available for rent`);
  }

  const withStock = availabilityFor(equipment, input.startDate, input.endDate, excludeRentalId);
  const stock = new Map(withStock.map((e) => [e.id, { name: e.name, available: e.available }]));
  const shortages = findShortages(requested, stock);
  if (shortages.length > 0) {
    const first = shortages[0];
    throw conflict(
      `Not enough ${first.name} for those dates: ${first.requested} requested, ${first.available} available`,
      { shortages },
    );
  }

  const quote = quoteRental({
    items: requested.map(({ equipmentId, quantity }) => ({
      equipmentId,
      name: byId.get(equipmentId).name,
      quantity,
      dailyRate: byId.get(equipmentId).daily_rate,
    })),
    startDate: input.startDate,
    endDate: input.endDate,
    holidays,
  });
  return quote;
}

/** Price preview without saving. */
export async function quote(input) {
  const holidayInfo = await getHolidaysInRange(input.startDate, input.endDate);
  const result = prepareBooking(input, { holidays: holidayInfo.holidays });
  return { ...result, holidayCheck: holidayInfo.available ? 'ok' : holidayInfo.message };
}

/** Creates a rental. Availability is re-checked inside the transaction so two bookings cannot take the same unit. */
export async function createRental(input, { createdBy, holidays, today, allowPast = false, status = 'reserved' } = {}) {
  let holidayInfo = { available: true, holidays: holidays ?? [] };
  if (!holidays) holidayInfo = await getHolidaysInRange(input.startDate, input.endDate);

  const rentalId = transaction(() => {
    const priced = prepareBooking(input, { holidays: holidayInfo.holidays, today, allowPast });
    return insertRental(
      {
        code: randomCode('RNT'),
        customerId: input.customerId,
        eventName: input.eventName,
        venue: input.venue,
        startDate: input.startDate,
        endDate: input.endDate,
        status,
        days: priced.days,
        subtotal: priced.subtotal,
        holidayDays: priced.holidayDays,
        holidaySurcharge: priced.holidaySurcharge,
        total: priced.total,
        depositRequired: priced.depositRequired,
        notes: input.notes,
        createdBy,
      },
      priced.lines,
    );
  });
  return { rental: getRentalDetail(rentalId), holidayCheck: holidayInfo.available ? 'ok' : holidayInfo.message };
}

/** Changes dates/items of a rental that has not left the shop yet. */
export async function updateRental(rentalId, input) {
  const current = findRentalById(rentalId);
  if (!current) throw notFound('Rental not found');
  if (current.status !== 'reserved') throw conflict(`Only reserved rentals can be edited (this one is ${current.status})`);

  const holidayInfo = await getHolidaysInRange(input.startDate, input.endDate);
  transaction(() => {
    const priced = prepareBooking(input, {
      holidays: holidayInfo.holidays,
      excludeRentalId: rentalId,
      // keep an already-started booking editable even if its start date is now in the past
      allowPast: input.startDate === current.start_date,
    });
    replaceRental(
      rentalId,
      {
        eventName: input.eventName,
        venue: input.venue,
        startDate: input.startDate,
        endDate: input.endDate,
        days: priced.days,
        subtotal: priced.subtotal,
        holidayDays: priced.holidayDays,
        holidaySurcharge: priced.holidaySurcharge,
        total: priced.total,
        depositRequired: priced.depositRequired,
        notes: input.notes,
      },
      priced.lines,
    );
  });
  return { rental: getRentalDetail(rentalId), holidayCheck: holidayInfo.available ? 'ok' : holidayInfo.message };
}

/** Full rental record: items, payments, return checklist and money summary. */
export function getRentalDetail(rentalId) {
  const rental = findRentalById(rentalId);
  if (!rental) return null;
  const payments = listRentalPayments(rentalId);
  const today = todayISO();
  const liveLate = rental.status === 'released' ? computeLatePenalty(rental.end_date, today) : null;
  const lateDays = rental.status === 'released' ? liveLate.lateDays : rental.late_days ?? 0;
  const penaltyTotal = rental.status === 'released' ? liveLate.penaltyTotal : rental.penalty_total ?? 0;

  const balance = computeBalance({
    total: rental.total,
    damageTotal: rental.damage_total,
    penaltyTotal,
    depositRequired: rental.deposit_required,
    payments,
  });
  const trackedUnits = getDb()
    .prepare(
      `SELECT u.id, u.equipment_id, u.unit_code, u.sticker_code, u.gps_tracker_id, u.gps_status, u.gps_last_location, u.status, e.name AS equipment_name
       FROM equipment_units u JOIN equipment e ON e.id = u.equipment_id
       WHERE u.rental_id = ? ORDER BY u.unit_code`,
    )
    .all(rentalId);

  return {
    ...rental,
    late_days: lateDays,
    penalty_total: penaltyTotal,
    overdue: rental.status === 'released' && rental.end_date < today,
    items: listRentalItems(rentalId),
    trackedUnits,
    payments,
    returnChecks: listReturnChecks(rentalId),
    balance,
    nextPayment: ['reserved', 'released', 'returned'].includes(rental.status) ? nextAmountDue(balance) : null,
  };
}

/** reserved -> released (deposit must be paid) or reserved -> cancelled. */
export function changeStatus(rentalId, nextStatus) {
  const rental = getRentalDetail(rentalId);
  if (!rental) throw notFound('Rental not found');
  if (nextStatus === 'returned') throw badRequest('Use the return checklist to check equipment back in');
  if (!canTransition(rental.status, nextStatus)) {
    throw conflict(`A ${rental.status} rental cannot be changed to ${nextStatus}`);
  }
  if (nextStatus === 'released' && !rental.balance.depositPaid) {
    throw conflict(`Collect the deposit first: ${rental.balance.depositRemaining.toFixed(2)} still due`);
  }
  transaction(() => {
    setRentalStatus(rentalId, nextStatus);
    if (nextStatus === 'released') assignUnitsForRental(rentalId, rental.items, rental.venue);
  });
  return getRentalDetail(rentalId);
}

/**
 * Return checklist: every item line must be counted. Damaged/missing units are taken
 * out of service and their charges (plus PHP 100/day late penalty if overdue) are added.
 *
 * @param {Array<{rentalItemId:number, returnedGood:number, damaged:number, missing:number, notes?:string}>} lines
 */
export function checkInRental(rentalId, lines, checkedBy, { returnDate = todayISO() } = {}) {
  const rental = getRentalDetail(rentalId);
  if (!rental) throw notFound('Rental not found');
  if (rental.status !== 'released') throw conflict(`Only released rentals can be checked in (this one is ${rental.status})`);
  if (!Array.isArray(lines) || lines.length === 0) throw badRequest('The return checklist is empty');

  const linesByItem = new Map(lines.map((l) => [Number(l.rentalItemId), l]));
  const assessed = rental.items.map((item) => {
    const line = linesByItem.get(item.id);
    if (!line) throw badRequest(`Checklist is missing ${item.name}`);
    try {
      return {
        item,
        notes: typeof line.notes === 'string' ? line.notes.trim().slice(0, 300) : null,
        ...assessReturnLine({
          quantityOut: item.quantity,
          returnedGood: Number(line.returnedGood),
          damaged: Number(line.damaged),
          missing: Number(line.missing),
          replacementCost: item.replacement_cost,
        }),
      };
    } catch (error) {
      throw badRequest(`${item.name}: ${error.message}`);
    }
  });
  if (linesByItem.size !== rental.items.length) throw badRequest('Checklist has lines that are not part of this rental');

  const summary = summarizeReturn(assessed);
  const { lateDays, penaltyTotal } = computeLatePenalty(rental.end_date, returnDate);
  transaction(() => {
    for (const line of assessed) {
      insertReturnCheck({
        rentalId,
        rentalItemId: line.item.id,
        equipmentId: line.item.equipment_id,
        quantityOut: line.quantityOut,
        returnedGood: line.returnedGood,
        damaged: line.damaged,
        missing: line.missing,
        damageCharge: line.damageCharge,
        notes: line.notes,
        checkedBy,
      });
      if (line.damaged + line.missing > 0) addUnavailable(line.item.equipment_id, line.damaged + line.missing);
    }
    setDamageTotal(rentalId, summary.damageTotal);
    setPenalty(rentalId, lateDays, penaltyTotal);
    setRentalStatus(rentalId, 'returned');
    releaseUnitsFromRental(rentalId, assessed);
  });
  return { rental: getRentalDetail(rentalId), summary: { ...summary, lateDays, penaltyTotal } };
}
