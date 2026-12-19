import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { listEquipment } from '../models/equipment.js';
import { bookingsInPeriod, rentalStats } from '../models/rentals.js';
import { paymentTotals } from '../models/payments.js';
import { countUsersByRole } from '../models/users.js';
import { toCSV, buildUtilizationWorkbook, utilizationReport } from '../services/reports.js';
import { emailMode } from '../services/email.js';
import { fetchPhHolidays } from '../services/holidays.js';
import { badRequest, HttpError } from '../utils/httpError.js';
import { addDays, daysInclusive, todayISO } from '../utils/dates.js';
import { requireDate, requireInt } from '../utils/validate.js';

const CSV_COLUMNS = [
  { key: 'sku', label: 'SKU' },
  { key: 'name', label: 'Item' },
  { key: 'category', label: 'Category' },
  { key: 'unitsOwned', label: 'Units owned' },
  { key: 'bookings', label: 'Bookings' },
  { key: 'unitDays', label: 'Unit-days rented' },
  { key: 'capacityUnitDays', label: 'Capacity (unit-days)' },
  { key: 'utilizationPct', label: 'Utilization %' },
  { key: 'revenue', label: 'Rental revenue (PHP)' },
];

/** GET /api/reports/utilization?from=&to=&format=csv */
export async function utilization(req, res) {
  const today = todayISO();
  const from = req.query.from ? requireDate(req.query.from, 'from') : addDays(today, -29);
  const to = req.query.to ? requireDate(req.query.to, 'to') : today;
  if (to < from) throw badRequest('Report end date cannot be before the start date');
  if (daysInclusive(from, to) > 366) throw badRequest('Report period can be at most 366 days');

  const report = utilizationReport({
    equipment: listEquipment({ includeInactive: true }),
    bookings: bookingsInPeriod(from, to),
    from,
    to,
  });

  if (req.query.format === 'xlsx') {
    const buffer = await buildUtilizationWorkbook(report);
    const fileName = `utilization_${from}_to_${to}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return res.send(buffer);
  }

  if (req.query.format !== 'csv') return res.json({ report });

  // CSV export: written to the exports/ folder with fs (non-blocking), then downloaded.
  await fs.mkdir(config.exportDir, { recursive: true });
  const fileName = `utilization_${from}_to_${to}.csv`;
  const filePath = path.join(config.exportDir, fileName);
  await fs.writeFile(filePath, toCSV(report.rows, CSV_COLUMNS), 'utf8');
  res.download(filePath, fileName);
}

/** GET /api/reports/summary: numbers for the dashboard cards. */
export function summary(req, res) {
  const today = todayISO();
  const stats = rentalStats(today);
  const byStatus = Object.fromEntries(stats.byStatus.map((s) => [s.status, s.count]));
  const users = Object.fromEntries(countUsersByRole().map((r) => [r.role, r.count]));
  const equipment = listEquipment();
  res.json({
    today,
    rentals: { ...byStatus, overdue: stats.overdue, startingSoon: stats.startingSoon },
    payments: paymentTotals(),
    users,
    equipment: {
      items: equipment.length,
      units: equipment.reduce((sum, e) => sum + e.quantity_total, 0),
      outOfService: equipment.reduce((sum, e) => sum + e.quantity_unavailable, 0),
    },
  });
}

/** GET /api/holidays?year=2026: PH holidays through our own server (cached). */
export async function holidays(req, res) {
  const year = req.query.year ? requireInt(req.query.year, 'year', { min: 2000, max: 2100 }) : Number(todayISO().slice(0, 4));
  try {
    res.json({ year, holidays: await fetchPhHolidays(year) });
  } catch (error) {
    throw new HttpError(503, `Holiday calendar is unavailable right now (${error.message}). Please try again later.`);
  }
}

/** GET /api/reports/email/status: shows whether Resend is active or using logs/outbox.log. */
export function emailStatus(req, res) {
  res.json({
    mode: emailMode(),
    configured: Boolean(config.resendApiKey),
    from: config.emailFrom,
  });
}
