import { daysInclusive, overlapDays } from '../utils/dates.js';
import { round2 } from '../utils/codes.js';

/**
 * Utilization report: how much of each item's capacity was rented out in [from, to].
 *   unit-days rented / (units owned x days in period) x 100
 *
 * @param {{ equipment: Array<{id, sku, name, category, quantity_total}>,
 *           bookings: Array<{equipment_id, quantity, daily_rate, start_date, end_date}>,
 *           from: string, to: string }} input
 */
export function utilizationReport({ equipment, bookings, from, to }) {
  if (to < from) throw new Error('Report end date cannot be before the start date');
  const periodDays = daysInclusive(from, to);

  const rows = equipment.map((item) => {
    const itemBookings = bookings.filter((b) => b.equipment_id === item.id);
    let unitDays = 0;
    let revenue = 0;
    for (const booking of itemBookings) {
      const days = overlapDays(booking.start_date, booking.end_date, from, to);
      unitDays += booking.quantity * days;
      revenue += booking.quantity * booking.daily_rate * days;
    }
    const capacity = item.quantity_total * periodDays;
    return {
      equipmentId: item.id,
      sku: item.sku,
      name: item.name,
      category: item.category,
      unitsOwned: item.quantity_total,
      bookings: itemBookings.filter((b) => overlapDays(b.start_date, b.end_date, from, to) > 0).length,
      unitDays,
      capacityUnitDays: capacity,
      utilizationPct: capacity > 0 ? Math.round((unitDays / capacity) * 1000) / 10 : 0,
      revenue: round2(revenue),
    };
  });

  rows.sort((a, b) => b.utilizationPct - a.utilizationPct || b.revenue - a.revenue);

  // Group by category with Object.entries to produce a per-category summary.
  const byCategory = {};
  for (const row of rows) {
    const group = (byCategory[row.category] ??= { unitDays: 0, capacityUnitDays: 0, revenue: 0 });
    group.unitDays += row.unitDays;
    group.capacityUnitDays += row.capacityUnitDays;
    group.revenue = round2(group.revenue + row.revenue);
  }
  const categories = Object.entries(byCategory)
    .map(([category, g]) => ({
      category,
      ...g,
      utilizationPct: g.capacityUnitDays > 0 ? Math.round((g.unitDays / g.capacityUnitDays) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.utilizationPct - a.utilizationPct);

  const totals = rows.reduce(
    (t, r) => ({
      unitDays: t.unitDays + r.unitDays,
      capacityUnitDays: t.capacityUnitDays + r.capacityUnitDays,
      revenue: round2(t.revenue + r.revenue),
    }),
    { unitDays: 0, capacityUnitDays: 0, revenue: 0 },
  );
  // Average of the item percentages, so 300 cheap chairs do not outweigh 2 mixers.
  totals.utilizationPct =
    rows.length > 0 ? Math.round((rows.reduce((sum, r) => sum + r.utilizationPct, 0) / rows.length) * 10) / 10 : 0;

  return {
    from,
    to,
    periodDays,
    rows,
    categories,
    totals,
    idle: rows.filter((r) => r.unitDays === 0).map((r) => r.name),
  };
}

/** Converts rows to CSV text. Values containing commas, quotes or line breaks are quoted. */
export function toCSV(rows, columns) {
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  const header = columns.map((c) => escape(c.label)).join(',');
  const body = rows.map((row) => columns.map((c) => escape(row[c.key])).join(','));
  return [header, ...body].join('\r\n') + '\r\n';
}
