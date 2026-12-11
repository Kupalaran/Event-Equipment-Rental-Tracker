import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearHolidayCache, fetchPhHolidays, getHolidaysInRange } from '../src/services/holidays.js';

// The real Nager.Date API is never called: fetch is replaced with a mock.
const SAMPLE = [
  { date: '2026-12-25', localName: 'Araw ng Pasko', name: 'Christmas Day' },
  { date: '2026-12-30', localName: 'Araw ni Rizal', name: 'Rizal Day' },
];
const okResponse = (data) => ({ ok: true, status: 200, json: async () => data });

beforeEach(() => clearHolidayCache());
afterEach(() => mock.restoreAll());

describe('fetchPhHolidays', () => {
  test('resolves with mapped holidays (resolved Promise)', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => okResponse(SAMPLE));
    const holidays = await fetchPhHolidays(2026);
    assert.deepEqual(holidays[0], { date: '2026-12-25', name: 'Christmas Day', localName: 'Araw ng Pasko' });
    assert.match(fetchMock.mock.calls[0].arguments[0], /PublicHolidays\/2026\/PH$/);
  });

  test('caches the result: a second call does not hit the API', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => okResponse(SAMPLE));
    await fetchPhHolidays(2026);
    await fetchPhHolidays(2026);
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test('rejects when the API returns an error status (rejected Promise)', async () => {
    mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 500, json: async () => ({}) }));
    await assert.rejects(fetchPhHolidays(2026), /Holiday API returned 500/);
  });

  test('rejects with a friendly message on timeout and rate limit', async () => {
    mock.method(globalThis, 'fetch', async () => {
      throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    });
    await assert.rejects(fetchPhHolidays(2026), /timed out/);
    mock.restoreAll();
    mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 429 }));
    await assert.rejects(fetchPhHolidays(2027), /rate limit/);
  });

  test('rejects an invalid year without calling the API', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => okResponse(SAMPLE));
    await assert.rejects(fetchPhHolidays(1999), /Invalid holiday year/);
    assert.equal(fetchMock.mock.callCount(), 0);
  });
});

describe('getHolidaysInRange', () => {
  test('filters to the requested dates and spans two years', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async (url) =>
      okResponse(url.includes('/2027/') ? [{ date: '2027-01-01', name: "New Year's Day", localName: 'Bagong Taon' }] : SAMPLE),
    );
    const result = await getHolidaysInRange('2026-12-29', '2027-01-02');
    assert.equal(result.available, true);
    assert.deepEqual(result.holidays.map((h) => h.date), ['2026-12-30', '2027-01-01']);
    assert.equal(fetchMock.mock.callCount(), 2);
  });

  test('never throws: falls back to "unavailable" when the API is down', async () => {
    mock.method(console, 'warn', () => {});
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });
    const result = await getHolidaysInRange('2026-12-24', '2026-12-26');
    assert.equal(result.available, false);
    assert.deepEqual(result.holidays, []);
    assert.match(result.message, /unavailable/);
  });
});
