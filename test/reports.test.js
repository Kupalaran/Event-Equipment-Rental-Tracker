import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildUtilizationWorkbook, toCSV, utilizationReport } from '../src/services/reports.js';

const equipment = [
  { id: 1, sku: 'MIX', name: 'Mixer', category: 'Sound', quantity_total: 2 },
  { id: 2, sku: 'CHR', name: 'Chair', category: 'Furniture', quantity_total: 100 },
  { id: 3, sku: 'FOG', name: 'Fog machine', category: 'Lighting', quantity_total: 1 },
];
const bookings = [
  // 2 mixers x 5 days, but only 3 days fall inside the period
  { equipment_id: 1, quantity: 2, daily_rate: 3500, start_date: '2026-11-28', end_date: '2026-12-02' },
  { equipment_id: 2, quantity: 50, daily_rate: 15, start_date: '2026-12-05', end_date: '2026-12-05' },
];

describe('utilizationReport', () => {
  const report = utilizationReport({ equipment, bookings, from: '2026-11-30', to: '2026-12-09' });
  test('computes unit-days, utilization % and revenue inside the period only', () => {
    const mixer = report.rows.find((r) => r.sku === 'MIX');
    assert.equal(report.periodDays, 10);
    assert.equal(mixer.unitDays, 6);
    assert.equal(mixer.capacityUnitDays, 20);
    assert.equal(mixer.utilizationPct, 30);
    assert.equal(mixer.revenue, 21000);
  });
  test('sorts busiest first, lists idle items and averages utilization', () => {
    assert.deepEqual(report.rows.map((r) => r.sku), ['MIX', 'CHR', 'FOG']);
    assert.deepEqual(report.idle, ['Fog machine']);
    assert.equal(report.totals.utilizationPct, 11.7); // (30 + 5 + 0) / 3
  });
  test('rejects a period that ends before it starts', () => {
    assert.throws(() => utilizationReport({ equipment, bookings, from: '2026-12-09', to: '2026-12-01' }), /end date/);
  });
  test('boundary: item with zero units owned has 0% instead of dividing by zero', () => {
    const r = utilizationReport({ equipment: [{ ...equipment[2], quantity_total: 0 }], bookings: [], from: '2026-12-01', to: '2026-12-01' });
    assert.equal(r.rows[0].utilizationPct, 0);
  });
});

describe('toCSV', () => {
  test('writes a header row and escapes commas and quotes', () => {
    const csv = toCSV([{ a: 'Mixer, 32ch', b: 'He said "hi"' }], [
      { key: 'a', label: 'Item' },
      { key: 'b', label: 'Note' },
    ]);
    assert.equal(csv, 'Item,Note\r\n"Mixer, 32ch","He said ""hi"""\r\n');
  });
  test('boundary: no rows gives just the header; null becomes empty', () => {
    assert.equal(toCSV([], [{ key: 'a', label: 'A' }]), 'A\r\n');
    assert.equal(toCSV([{ a: null }], [{ key: 'a', label: 'A' }]), 'A\r\n\r\n');
  });
});

describe('buildUtilizationWorkbook (Excel formatter)', () => {
  test('builds a formatted two-sheet xlsx workbook with currency and percentage formats', async () => {
    const report = utilizationReport({ equipment, bookings, from: '2026-11-30', to: '2026-12-09' });
    const buffer = await buildUtilizationWorkbook(report);
    assert.ok(Buffer.isBuffer(buffer));
    assert.equal(buffer.subarray(0, 2).toString(), 'PK'); // XLSX zip signature

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);
    assert.deepEqual(
      wb.worksheets.map((s) => s.name),
      ['By Item', 'By Category'],
    );
    const itemSheet = wb.getWorksheet('By Item');
    assert.match(String(itemSheet.getCell('A1').value), /Utilization Report/);
    assert.equal(itemSheet.getCell('A5').value, 'MIX');
    assert.equal(itemSheet.getCell('H5').numFmt, '0.0%');
    assert.equal(itemSheet.getCell('I5').numFmt, '"₱"#,##0.00');
  });
});
