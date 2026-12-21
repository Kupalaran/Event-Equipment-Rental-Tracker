import { after, before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';

// Test settings must be in place before the app modules read them.
process.env.NODE_ENV = 'test';
process.env.XENDIT_SECRET_KEY = '';
process.env.XENDIT_CALLBACK_TOKEN = 'test-callback-token';
process.env.PAYMENT_SIMULATOR = 'true';

const { initDb, closeDb, getDb } = await import('../src/db/index.js');
const { seedDatabase, SAMPLE_PASSWORD } = await import('../src/db/seed.js');
const { createApp } = await import('../src/app.js');
const { clearHolidayCache } = await import('../src/services/holidays.js');
const { addDays, todayISO } = await import('../src/utils/dates.js');

let server;
let base;
let holidayApiDown = false;
let lastXenditInvoiceBody = null;
const realFetch = globalThis.fetch;
const today = todayISO();
// The next Christmas that is at least 2 days away (bookings can be made up to 365 days ahead).
const thisXmas = `${today.slice(0, 4)}-12-25`;
const XMAS = thisXmas > addDays(today, 2) ? thisXmas : `${Number(today.slice(0, 4)) + 1}-12-25`;

before(async () => {
  initDb(':memory:');
  await seedDatabase({ holidays: [] });
  // Items used only by these tests, so seed bookings on the same dates can never interfere.
  const { createEquipment } = await import('../src/models/equipment.js');
  createEquipment({ sku: 'TST-DJ', name: 'Test DJ controller', category: 'DJ', dailyRate: 2000, replacementCost: 70000, quantityTotal: 2 });
  createEquipment({ sku: 'TST-KAR', name: 'Test karaoke', category: 'Sound', dailyRate: 1500, replacementCost: 30000, quantityTotal: 5 });

  // Requests to our own test server go through; the holiday API is mocked (no internet needed).
  mock.method(globalThis, 'fetch', async (url, options) => {
    if (String(url).includes('date.nager.at')) {
      if (holidayApiDown) return { ok: false, status: 503, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => [{ date: XMAS, name: 'Christmas Day', localName: 'Araw ng Pasko' }] };
    }
    if (String(url).includes('api.resend.com')) {
      return { ok: true, status: 200, json: async () => ({ id: 'resend_mock_1' }) };
    }
    if (String(url).includes('api.xendit.co/v2/invoices')) {
      lastXenditInvoiceBody = JSON.parse(options.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ id: 'inv_redirect_test', invoice_url: 'https://checkout-staging.xendit.co/web/inv_redirect_test', status: 'PENDING' }),
      };
    }
    return realFetch(url, options);
  });

  server = createApp().listen(0); // port 0 = any free port
  await new Promise((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(() => {
  server.close();
  mock.restoreAll();
  closeDb();
});

/** Calls the API and returns { status, body, headers }. */
async function call(path, { method = 'GET', body, cookie, raw } = {}) {
  const response = await realFetch(`${base}${path}`, {
    method,
    headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(cookie && { Cookie: cookie }) },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: response.status, body: json, headers: response.headers };
}

async function login(email, password = SAMPLE_PASSWORD) {
  const res = await call('/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(res.status, 200, `login failed for ${email}`);
  return res.headers.get('set-cookie').split(';')[0];
}

const id = (sku) => getDb().prepare('SELECT id FROM equipment WHERE sku = ?').get(sku).id;
const customerId = (n) => getDb().prepare('SELECT id FROM users WHERE email = ?').get(`customer${n}@example.com`).id;

describe('health, 404 and error format', () => {
  test('GET /api/health returns ok', async () => {
    const res = await call('/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });
  test('unknown endpoint returns 404 JSON', async () => {
    const res = await call('/does-not-exist');
    assert.equal(res.status, 404);
    assert.match(res.body.error, /No API endpoint/);
  });
  test('malformed JSON returns 400 JSON', async () => {
    const res = await call('/auth/login', { method: 'POST', raw: '{bad json', body: {} });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: 'Request body is not valid JSON' });
  });
});

describe('auth and roles', () => {
  test('sample data has at least 20 users per role', () => {
    const counts = getDb().prepare('SELECT role, COUNT(*) AS n FROM users GROUP BY role').all();
    for (const { n } of counts) assert.ok(n >= 20);
    assert.equal(counts.length, 3);
  });
  test('wrong password is 401 with a generic message', async () => {
    const res = await call('/auth/login', { method: 'POST', body: { email: 'owner01@example.com', password: 'nope12345' } });
    assert.equal(res.status, 401);
    assert.equal(res.body.error, 'Incorrect email or password');
  });
  test('register a new customer with ID & terms (201), reject missing terms/ID (400), duplicate email (409), weak password (400)', async () => {
    const noTerms = await call('/auth/register', {
      method: 'POST',
      body: {
        name: 'No Terms',
        email: 'noterms@example.com',
        idType: 'PhilSys National ID',
        idNumber: 'PSN-0001-2222',
        password: 'Testing123',
      },
    });
    assert.equal(noTerms.status, 400);
    assert.match(noTerms.body.error, /Terms and Agreement/);

    const noId = await call('/auth/register', {
      method: 'POST',
      body: { name: 'No ID', email: 'noid@example.com', termsAccepted: true, password: 'Testing123' },
    });
    assert.equal(noId.status, 400);

    const created = await call('/auth/register', {
      method: 'POST',
      body: {
        name: 'Panel Tester',
        email: 'panel.tester@example.com',
        idType: 'PhilSys National ID',
        idNumber: 'PSN-1234-5678-9012',
        termsAccepted: true,
        password: 'Testing123',
      },
    });
    assert.equal(created.status, 201);
    assert.equal(created.body.user.role, 'customer');
    assert.match(created.body.user.user_code, /^USR-/);
    assert.equal(created.body.user.id_type, 'PhilSys National ID');
    assert.equal(created.body.user.id_number, 'PSN-1234-5678-9012');
    assert.ok(created.body.user.terms_accepted_at);
    assert.ok(created.headers.get('set-cookie').includes('HttpOnly'));
    assert.equal(created.body.user.password_hash, undefined);

    const dup = await call('/auth/register', {
      method: 'POST',
      body: {
        name: 'Again',
        email: 'PANEL.TESTER@example.com',
        idType: 'Passport',
        idNumber: 'P1234567',
        termsAccepted: true,
        password: 'Testing123',
      },
    });
    assert.equal(dup.status, 409);

    const weak = await call('/auth/register', {
      method: 'POST',
      body: {
        name: 'Weak',
        email: 'weak@example.com',
        idType: 'Passport',
        idNumber: 'P1234567',
        termsAccepted: true,
        password: 'short',
      },
    });
    assert.equal(weak.status, 400);
    assert.match(weak.body.error, /at least 8/);
  });
  test('protected endpoints need a session (401) and the right role (403)', async () => {
    assert.equal((await call('/rentals')).status, 401);
    const customer = await login('customer01@example.com');
    const res = await call('/reports/summary', { cookie: customer });
    assert.equal(res.status, 403);
  });
  test('logout ends the session', async () => {
    const cookie = await login('customer02@example.com');
    assert.equal((await call('/auth/logout', { method: 'POST', cookie })).status, 204);
    assert.equal((await call('/auth/me', { cookie })).status, 401);
  });
});

describe('equipment CRUD', () => {
  test('lists at least 20 items with categories', async () => {
    const cookie = await login('customer01@example.com');
    const res = await call('/equipment', { cookie });
    assert.equal(res.status, 200);
    assert.ok(res.body.equipment.length >= 20);
    assert.ok(res.body.categories.some((c) => c.category === 'Sound'));
  });
  test('create (201), validation (400), duplicate SKU (409), update (200), delete (204), then 404', async () => {
    const owner = await login('owner01@example.com');
    const item = { sku: 'TST-01', name: 'Test strobe', category: 'Lighting', dailyRate: 500, replacementCost: 9000, quantityTotal: 3 };

    const bad = await call('/equipment', { method: 'POST', cookie: owner, body: { ...item, quantityTotal: -1 } });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /Quantity on hand must be at least 0/);

    const created = await call('/equipment', { method: 'POST', cookie: owner, body: item });
    assert.equal(created.status, 201);
    const newId = created.body.equipment.id;

    assert.equal((await call('/equipment', { method: 'POST', cookie: owner, body: item })).status, 409);

    const updated = await call(`/equipment/${newId}`, { method: 'PUT', cookie: owner, body: { ...item, dailyRate: 650 } });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.equipment.daily_rate, 650);

    assert.equal((await call(`/equipment/${newId}`, { method: 'DELETE', cookie: owner })).status, 204);
    assert.equal((await call(`/equipment/${newId}`, { cookie: owner })).status, 404);
  });
  test('customers cannot change the catalog (403)', async () => {
    const customer = await login('customer01@example.com');
    const res = await call('/equipment', { method: 'POST', cookie: customer, body: {} });
    assert.equal(res.status, 403);
  });
  test('an item used in rentals cannot be deleted (409)', async () => {
    const owner = await login('owner01@example.com');
    const used = getDb().prepare('SELECT equipment_id FROM rental_items LIMIT 1').get().equipment_id;
    assert.equal((await call(`/equipment/${used}`, { method: 'DELETE', cookie: owner })).status, 409);
  });
});

describe('booking workflow', () => {
  const start = addDays(XMAS, -1);
  const end = addDays(XMAS, 1);
  let rentalId;

  test('validation errors return 400', async () => {
    const customer = await login('customer03@example.com');
    const noItems = await call('/rentals', { method: 'POST', cookie: customer, body: { eventName: 'Party', venue: 'Hall', startDate: start, endDate: end, items: [] } });
    assert.equal(noItems.status, 400);
    assert.equal(noItems.body.error, 'Add at least one item');

    const backwards = await call('/rentals', {
      method: 'POST',
      cookie: customer,
      body: { eventName: 'Party', venue: 'Hall', startDate: end, endDate: start, items: [{ equipmentId: id('SND-MICW'), quantity: 1 }] },
    });
    assert.equal(backwards.status, 400);
    assert.match(backwards.body.error, /before the start date/);
  });

  test('unknown equipment returns 404', async () => {
    const customer = await login('customer03@example.com');
    const res = await call('/rentals', {
      method: 'POST',
      cookie: customer,
      body: { eventName: 'Party', venue: 'Hall', startDate: start, endDate: end, items: [{ equipmentId: 99999, quantity: 1 }] },
    });
    assert.equal(res.status, 404);
  });

  test('customer books equipment (201) with a holiday surcharge from the mocked holiday API', async () => {
    const customer = await login('customer03@example.com');
    const res = await call('/rentals', {
      method: 'POST',
      cookie: customer,
      body: { eventName: 'Christmas concert', venue: 'Plaza', startDate: start, endDate: end, items: [{ equipmentId: id('TST-DJ'), quantity: 2 }] },
    });
    assert.equal(res.status, 201);
    rentalId = res.body.rental.id;
    assert.equal(res.body.rental.status, 'reserved');
    assert.equal(res.body.rental.days, 3);
    assert.equal(res.body.rental.subtotal, 12000); // 2 x 2000 x 3
    assert.equal(res.body.rental.holiday_surcharge, 400); // 4000/day x 10% x 1 holiday
    assert.equal(res.body.rental.deposit_required, 3720);
  });

  test('double booking the same units for overlapping dates is refused (409)', async () => {
    const staff = await login('staff01@example.com');
    const res = await call('/rentals', {
      method: 'POST',
      cookie: staff,
      body: { customerId: customerId('04'), eventName: 'Another gig', venue: 'Gym', startDate: XMAS, endDate: XMAS, items: [{ equipmentId: id('TST-DJ'), quantity: 1 }] },
    });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Not enough Test DJ controller/);
    assert.equal(res.body.details.shortages[0].available, 0);
  });

  test('availability shows 0 free units for those dates', async () => {
    const cookie = await login('customer04@example.com');
    const res = await call(`/equipment/availability?start=${XMAS}&end=${XMAS}`, { cookie });
    assert.equal(res.body.equipment.find((e) => e.sku === 'TST-DJ').available, 0);
  });

  test('another customer cannot see this rental (404); missing rental is 404', async () => {
    const other = await login('customer05@example.com');
    assert.equal((await call(`/rentals/${rentalId}`, { cookie: other })).status, 404);
    assert.equal((await call('/rentals/999999', { cookie: other })).status, 404);
  });

  test('customer edits the reserved booking (PUT 200)', async () => {
    const customer = await login('customer03@example.com');
    const res = await call(`/rentals/${rentalId}`, {
      method: 'PUT',
      cookie: customer,
      body: { eventName: 'Christmas concert', venue: 'City Plaza', startDate: start, endDate: end, items: [{ equipmentId: id('TST-DJ'), quantity: 1 }] },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.rental.venue, 'City Plaza');
    assert.equal(res.body.rental.units, 1);
  });

  test('equipment cannot be released before the deposit is paid (409)', async () => {
    const staff = await login('staff01@example.com');
    const res = await call(`/rentals/${rentalId}/status`, { method: 'PATCH', cookie: staff, body: { status: 'released' } });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /Collect the deposit first/);
  });

  test('payment validation: amount above the balance is refused (400)', async () => {
    const staff = await login('staff01@example.com');
    const res = await call(`/rentals/${rentalId}/payments`, { method: 'POST', cookie: staff, body: { kind: 'deposit', method: 'cash', amount: 999999 } });
    assert.equal(res.status, 400);
  });

  test('simulated online deposit, then release (200)', async () => {
    const customer = await login('customer03@example.com');
    const checkout = await call(`/rentals/${rentalId}/checkout`, { method: 'POST', cookie: customer });
    assert.equal(checkout.status, 201);
    assert.equal(checkout.body.mode, 'simulated');
    assert.equal(checkout.body.payment.status, 'pending');
    assert.equal(checkout.body.payment.amount, 1860); // 30% of (1 x 2000 x 3 + 200)

    const paid = await call(`/payments/${checkout.body.payment.id}/simulate`, { method: 'POST', cookie: customer, body: { outcome: 'paid' } });
    assert.equal(paid.status, 200);
    assert.equal(paid.body.payment.status, 'paid');

    const staff = await login('staff01@example.com');
    const released = await call(`/rentals/${rentalId}/status`, { method: 'PATCH', cookie: staff, body: { status: 'released' } });
    assert.equal(released.status, 200);
    assert.equal(released.body.rental.status, 'released');
  });

  test('return checklist: counts must add up (400), then damage is charged (200)', async () => {
    const staff = await login('staff01@example.com');
    const { body } = await call(`/rentals/${rentalId}`, { cookie: staff });
    const item = body.rental.items[0];

    const mismatch = await call(`/rentals/${rentalId}/return`, {
      method: 'POST',
      cookie: staff,
      body: { lines: [{ rentalItemId: item.id, returnedGood: 0, damaged: 0, missing: 0 }] },
    });
    assert.equal(mismatch.status, 400);
    assert.match(mismatch.body.error, /Count mismatch/);

    const ok = await call(`/rentals/${rentalId}/return`, {
      method: 'POST',
      cookie: staff,
      body: { lines: [{ rentalItemId: item.id, returnedGood: 0, damaged: 1, missing: 0, notes: 'Cracked fader' }] },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.rental.status, 'returned');
    assert.equal(ok.body.summary.damageTotal, 17500); // 25% of 70,000
    assert.equal(ok.body.rental.balance.balance, 6200 + 17500 - 1860);
  });

  test('a returned rental cannot be deleted (409)', async () => {
    const owner = await login('owner01@example.com');
    assert.equal((await call(`/rentals/${rentalId}`, { method: 'DELETE', cookie: owner })).status, 409);
  });

  test('a reserved booking without payments can be deleted by the owner (204)', async () => {
    const staff = await login('staff02@example.com');
    const created = await call('/rentals', {
      method: 'POST',
      cookie: staff,
      body: { customerId: customerId('06'), eventName: 'Short gig', venue: 'Court', startDate: addDays(today, 10), endDate: addDays(today, 10), items: [{ equipmentId: id('TST-KAR'), quantity: 1 }] },
    });
    assert.equal(created.status, 201);
    const owner = await login('owner01@example.com');
    assert.equal((await call(`/rentals/${created.body.rental.id}`, { method: 'DELETE', cookie: owner })).status, 204);
    assert.equal((await call(`/rentals/${created.body.rental.id}`, { cookie: owner })).status, 404);
  });

  test('booking still works when the holiday API is down (no surcharge, friendly note)', async () => {
    clearHolidayCache();
    holidayApiDown = true;
    mock.method(console, 'warn', () => {});
    try {
      const customer = await login('customer07@example.com');
      const res = await call('/rentals', {
        method: 'POST',
        cookie: customer,
        body: { eventName: 'Noche Buena', venue: 'Home', startDate: XMAS, endDate: XMAS, items: [{ equipmentId: id('TST-KAR'), quantity: 1 }] },
      });
      assert.equal(res.status, 201);
      assert.equal(res.body.rental.holiday_surcharge, 0);
      assert.match(res.body.holidayCheck, /unavailable/);
    } finally {
      holidayApiDown = false;
      clearHolidayCache();
    }
  });
});

describe('Xendit webhook', () => {
  test('rejects a request without the right token (401)', async () => {
    const res = await call('/payments/xendit/webhook', { method: 'POST', body: { external_id: 'x', status: 'PAID' } });
    assert.equal(res.status, 401);
  });

  test('marks a pending payment paid only with a valid token and matching amount', async () => {
    const rental = getDb().prepare("SELECT id FROM rentals WHERE status = 'reserved' LIMIT 1").get();
    getDb()
      .prepare("INSERT INTO payments (rental_id, kind, method, amount, reference, status) VALUES (?, 'deposit', 'xendit', 1000, 'PAY-WEBHOOK1', 'pending')")
      .run(rental.id);

    const response = await realFetch(`${base}/payments/xendit/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': 'test-callback-token' },
      body: JSON.stringify({ id: 'inv_1', external_id: 'PAY-WEBHOOK1', status: 'PAID', amount: 999 }),
    });
    assert.equal(response.status, 400); // amount does not match

    const ok = await realFetch(`${base}/payments/xendit/webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-callback-token': 'test-callback-token' },
      body: JSON.stringify({ id: 'inv_1', external_id: 'PAY-WEBHOOK1', status: 'PAID', amount: 1000 }),
    });
    assert.equal(ok.status, 200);
    assert.equal(getDb().prepare("SELECT status FROM payments WHERE reference = 'PAY-WEBHOOK1'").get().status, 'paid');
  });
});

describe('reports and external API endpoint', () => {
  test('utilization report as JSON and as a CSV download', async () => {
    const owner = await login('owner01@example.com');
    const json = await call(`/reports/utilization?from=${addDays(today, -60)}&to=${today}`, { cookie: owner });
    assert.equal(json.status, 200);
    assert.ok(json.body.report.rows.length >= 20);
    assert.ok(json.body.report.totals.revenue > 0);

    const csv = await call(`/reports/utilization?from=${addDays(today, -60)}&to=${today}&format=csv`, { cookie: owner });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    assert.match(csv.body, /^SKU,Item,Category/);

    const xlsxRes = await realFetch(`${base}/reports/utilization?from=${addDays(today, -60)}&to=${today}&format=xlsx`, {
      headers: { Cookie: owner },
    });
    assert.equal(xlsxRes.status, 200);
    assert.match(xlsxRes.headers.get('content-type'), /spreadsheetml\.sheet/);
    const buf = Buffer.from(await xlsxRes.arrayBuffer());
    assert.equal(buf.subarray(0, 2).toString(), 'PK');
  });

  test('asset units: unique IDs, stickers, and mini GPS tracker updates', async () => {
    const staff = await login('staff01@example.com');
    const listRes = await call('/equipment/units?gpsOnly=1', { cookie: staff });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.body.units.length > 0);
    assert.ok(listRes.body.units[0].unit_code);
    assert.ok(listRes.body.units[0].sticker_code);
    assert.ok(listRes.body.units[0].gps_tracker_id);

    const djId = id('TST-DJ');
    const createdUnit = await call(`/equipment/${djId}/units`, {
      method: 'POST',
      cookie: staff,
      body: { gpsTrackerId: 'GPS-TEST-99', gpsLastLocation: 'Urdaneta Cultural Center' },
    });
    assert.equal(createdUnit.status, 201);
    assert.match(createdUnit.body.unit.unit_code, /^AST-/);
    assert.match(createdUnit.body.unit.sticker_code, /^STK-/);
    assert.equal(createdUnit.body.unit.gps_tracker_id, 'GPS-TEST-99');

    const updatedUnit = await call(`/equipment/units/${createdUnit.body.unit.id}`, {
      method: 'PATCH',
      cookie: staff,
      body: { gpsStatus: 'active', gpsLastLocation: 'Dagupan City Plaza', gpsLat: 16.0439, gpsLng: 120.3358 },
    });
    assert.equal(updatedUnit.status, 200);
    assert.equal(updatedUnit.body.unit.gps_status, 'active');
    assert.equal(updatedUnit.body.unit.gps_last_location, 'Dagupan City Plaza');
  });

  test('late return penalty charges PHP 100 per day overdue on check-in', async () => {
    const staff = await login('staff01@example.com');
    // Find an overdue seeded rental (released, end_date < today)
    const overdueRow = getDb().prepare("SELECT id, end_date FROM rentals WHERE status = 'released' AND end_date < ? LIMIT 1").get(today);
    assert.ok(overdueRow, 'expected at least one overdue rental from seed');

    const detail = await call(`/rentals/${overdueRow.id}`, { cookie: staff });
    assert.equal(detail.status, 200);
    assert.ok(detail.body.rental.late_days >= 1);
    assert.equal(detail.body.rental.penalty_total, detail.body.rental.late_days * 100);

    const expectedPenalty = detail.body.rental.penalty_total;
    const lines = detail.body.rental.items.map((i) => ({
      rentalItemId: i.id,
      returnedGood: i.quantity,
      damaged: 0,
      missing: 0,
    }));
    const checkedIn = await call(`/rentals/${overdueRow.id}/return`, {
      method: 'POST',
      cookie: staff,
      body: { lines },
    });
    assert.equal(checkedIn.status, 200);
    assert.equal(checkedIn.body.rental.penalty_total, expectedPenalty);
    assert.equal(checkedIn.body.summary.penaltyTotal, expectedPenalty);
  });

  test('pagination works on rentals, equipment, asset units, payments and users', async () => {
    const owner = await login('owner01@example.com');

    const r1 = await call('/rentals?page=1&limit=10', { cookie: owner });
    const r2 = await call('/rentals?page=2&limit=10', { cookie: owner });
    assert.equal(r1.status, 200);
    assert.equal(r1.body.rentals.length, 10);
    assert.equal(r1.body.pagination.page, 1);
    assert.ok(r1.body.pagination.total >= 40);
    assert.equal(r1.body.pagination.hasNext, true);
    assert.notEqual(r1.body.rentals[0].id, r2.body.rentals[0].id);

    const eq = await call('/equipment?page=1&limit=8', { cookie: owner });
    assert.equal(eq.body.equipment.length, 8);
    assert.ok(eq.body.pagination.totalPages >= 3);

    const units = await call('/equipment/units?page=1&limit=15', { cookie: owner });
    assert.equal(units.body.units.length, 15);
    assert.ok(units.body.stats.total >= 100);

    const pays = await call('/payments?page=1&limit=10', { cookie: owner });
    assert.equal(pays.body.payments.length, 10);
    assert.ok(typeof pays.body.netCollected === 'number');

    const usrs = await call('/users?page=1&limit=15', { cookie: owner });
    assert.equal(usrs.body.users.length, 15);
    assert.ok(usrs.body.pagination.total >= 65);

    const badPage = await call('/rentals?page=0', { cookie: owner });
    assert.equal(badPage.status, 400);
  });

  test('email status and sending rental notice through Resend (mocked)', async () => {
    const staff = await login('staff01@example.com');
    const rental = getDb().prepare('SELECT id FROM rentals LIMIT 1').get();

    const statusRes = await call('/reports/email/status', { cookie: staff });
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.mode, 'outbox-log');

    process.env.RESEND_API_KEY = 're_test_api_key';
    try {
      const sent = await call(`/rentals/${rental.id}/notify`, {
        method: 'POST',
        cookie: staff,
        body: { to: 'verified@example.com', forceSend: true },
      });
      assert.equal(sent.status, 200);
      assert.equal(sent.body.result.mode, 'resend');
      assert.equal(sent.body.result.id, 'resend_mock_1');
    } finally {
      process.env.RESEND_API_KEY = '';
    }
  });

  test('Xendit checkout uses RENDER_EXTERNAL_URL instead of localhost when APP_URL is unset', async () => {
    const staff = await login('staff01@example.com');
    const unpaid = getDb()
      .prepare(
        `SELECT r.id FROM rentals r WHERE r.status = 'reserved'
         AND (SELECT COALESCE(SUM(p.amount), 0) FROM payments p WHERE p.rental_id = r.id AND p.status = 'paid') < r.total
         LIMIT 1`,
      )
      .get();
    assert.ok(unpaid);

    process.env.XENDIT_SECRET_KEY = 'xnd_development_test';
    process.env.APP_URL = '';
    process.env.RENDER_EXTERNAL_URL = 'https://event-equipment-rental-tracker.onrender.com';
    try {
      const res = await call(`/rentals/${unpaid.id}/checkout`, { method: 'POST', cookie: staff });
      assert.equal(res.status, 201);
      assert.equal(res.body.mode, 'xendit-test');
      assert.match(lastXenditInvoiceBody.success_redirect_url, /^https:\/\/event-equipment-rental-tracker\.onrender\.com\/app\.html#\/rentals\/\d+\?paid=\d+$/);
    } finally {
      process.env.XENDIT_SECRET_KEY = '';
      delete process.env.RENDER_EXTERNAL_URL;
      delete process.env.APP_URL;
    }
  });

  test('report with an invalid period returns 400', async () => {
    const owner = await login('owner01@example.com');
    const res = await call(`/reports/utilization?from=${today}&to=${addDays(today, -5)}`, { cookie: owner });
    assert.equal(res.status, 400);
  });

  test('GET /api/holidays returns 503 with a friendly message when the API is down', async () => {
    clearHolidayCache();
    holidayApiDown = true;
    try {
      const cookie = await login('customer01@example.com');
      const res = await call('/holidays?year=2030', { cookie });
      assert.equal(res.status, 503);
      assert.match(res.body.error, /Holiday calendar is unavailable/);
    } finally {
      holidayApiDown = false;
    }
  });
});
