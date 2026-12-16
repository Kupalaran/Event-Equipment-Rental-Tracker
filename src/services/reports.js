import ExcelJS from 'exceljs';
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

const THIN_BORDER = {
  top: { style: 'thin', color: { argb: 'FFC3C9D1' } },
  left: { style: 'thin', color: { argb: 'FFC3C9D1' } },
  bottom: { style: 'thin', color: { argb: 'FFC3C9D1' } },
  right: { style: 'thin', color: { argb: 'FFC3C9D1' } },
};

function styleHeaderRow(row) {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF131D2E' } };
    cell.alignment = { vertical: 'middle', horizontal: cell.col >= 4 ? 'right' : 'left' };
    cell.border = THIN_BORDER;
  });
}

/**
 * Formats the utilization report as a styled two-sheet Excel (.xlsx) workbook buffer.
 */
export async function buildUtilizationWorkbook(report) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Event Equipment Rental Tracker';
  wb.created = new Date();

  const itemSheet = wb.addWorksheet('By Item', { views: [{ state: 'frozen', ySplit: 4 }] });
  itemSheet.columns = [
    { key: 'sku', width: 14 },
    { key: 'name', width: 32 },
    { key: 'category', width: 14 },
    { key: 'unitsOwned', width: 13 },
    { key: 'bookings', width: 11 },
    { key: 'unitDays', width: 16 },
    { key: 'capacityUnitDays', width: 19 },
    { key: 'utilization', width: 14 },
    { key: 'revenue', width: 18 },
  ];

  itemSheet.mergeCells('A1:I1');
  itemSheet.getCell('A1').value = 'Event Equipment Rental Tracker — Utilization Report';
  itemSheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF131D2E' } };
  itemSheet.mergeCells('A2:I2');
  itemSheet.getCell('A2').value = `Period: ${report.from} to ${report.to} (${report.periodDays} days)`;
  itemSheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF5B6473' } };

  const header = itemSheet.getRow(4);
  header.values = ['SKU', 'Item', 'Category', 'Units Owned', 'Bookings', 'Unit-Days Rented', 'Capacity (Unit-Days)', 'Utilization %', 'Rental Revenue'];
  styleHeaderRow(header);
  itemSheet.autoFilter = 'A4:I4';

  report.rows.forEach((r, idx) => {
    const row = itemSheet.addRow({
      sku: r.sku,
      name: r.name,
      category: r.category,
      unitsOwned: r.unitsOwned,
      bookings: r.bookings,
      unitDays: r.unitDays,
      capacityUnitDays: r.capacityUnitDays,
      utilization: r.utilizationPct / 100,
      revenue: r.revenue,
    });
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF131D2E' } };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F7F8' } };
    });
    for (const col of [4, 5, 6, 7]) row.getCell(col).numFmt = '#,##0';
    row.getCell(8).numFmt = '0.0%';
    row.getCell(9).numFmt = '"₱"#,##0.00';
  });

  const totalRow = itemSheet.addRow({
    sku: 'TOTAL',
    name: `${report.rows.length} items (${report.idle.length} idle)`,
    category: '',
    unitsOwned: report.rows.reduce((s, r) => s + r.unitsOwned, 0),
    bookings: report.rows.reduce((s, r) => s + r.bookings, 0),
    unitDays: report.totals.unitDays,
    capacityUnitDays: report.totals.capacityUnitDays,
    utilization: report.totals.utilizationPct / 100,
    revenue: report.totals.revenue,
  });
  totalRow.eachCell((cell) => {
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF131D2E' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFDF6DC' } };
    cell.border = { top: { style: 'medium', color: { argb: 'FF131D2E' } }, bottom: { style: 'double', color: { argb: 'FF131D2E' } } };
  });
  for (const col of [4, 5, 6, 7]) totalRow.getCell(col).numFmt = '#,##0';
  totalRow.getCell(8).numFmt = '0.0%';
  totalRow.getCell(9).numFmt = '"₱"#,##0.00';

  const catSheet = wb.addWorksheet('By Category', { views: [{ state: 'frozen', ySplit: 4 }] });
  catSheet.columns = [
    { key: 'category', width: 18 },
    { key: 'unitDays', width: 18 },
    { key: 'capacityUnitDays', width: 20 },
    { key: 'utilization', width: 15 },
    { key: 'revenue', width: 18 },
  ];
  catSheet.mergeCells('A1:E1');
  catSheet.getCell('A1').value = 'Utilization Summary by Category';
  catSheet.getCell('A1').font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FF131D2E' } };
  catSheet.mergeCells('A2:E2');
  catSheet.getCell('A2').value = `Period: ${report.from} to ${report.to}`;
  catSheet.getCell('A2').font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF5B6473' } };

  const catHeader = catSheet.getRow(4);
  catHeader.values = ['Category', 'Unit-Days Rented', 'Capacity (Unit-Days)', 'Utilization %', 'Rental Revenue'];
  styleHeaderRow(catHeader);

  report.categories.forEach((c, idx) => {
    const row = catSheet.addRow({
      category: c.category,
      unitDays: c.unitDays,
      capacityUnitDays: c.capacityUnitDays,
      utilization: c.utilizationPct / 100,
      revenue: c.revenue,
    });
    row.eachCell((cell) => {
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF131D2E' } };
      cell.border = THIN_BORDER;
      if (idx % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF6F7F8' } };
    });
    row.getCell(2).numFmt = '#,##0';
    row.getCell(3).numFmt = '#,##0';
    row.getCell(4).numFmt = '0.0%';
    row.getCell(5).numFmt = '"₱"#,##0.00';
  });

  return Buffer.from(await wb.xlsx.writeBuffer());
}
