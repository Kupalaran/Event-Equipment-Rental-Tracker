import { config } from '../config.js';

// Philippine public holidays from Nager.Date (https://date.nager.at, free, no key).
// Holidays change once a year, so responses are cached in memory for 12 hours to stay
// well inside the free limits. Concurrent requests for the same year share one fetch.

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const cache = new Map(); // year -> { holidays, expiresAt }
const inFlight = new Map(); // year -> Promise

export const HOLIDAY_UNAVAILABLE_MESSAGE =
  'The holiday calendar is unavailable right now, so holiday surcharges were not applied. Staff can review the booking later.';

export function clearHolidayCache() {
  cache.clear();
  inFlight.clear();
}

/**
 * Fetches PH holidays for a year. Resolves to [{ date, name, localName }].
 * Rejects when the API times out, returns a non-200 status or bad JSON.
 * Written as a .then/.catch/.finally chain on purpose (course topic: Promises).
 */
export function fetchPhHolidays(year) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    return Promise.reject(new Error(`Invalid holiday year: ${year}`));
  }
  const cached = cache.get(year);
  if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.holidays);
  if (inFlight.has(year)) return inFlight.get(year);

  const url = `${config.holidayApiUrl}/PublicHolidays/${year}/PH`;
  const request = fetch(url, { signal: AbortSignal.timeout(5000), headers: { Accept: 'application/json' } })
    .then((response) => {
      if (response.status === 429) throw new Error('Holiday API rate limit reached');
      if (!response.ok) throw new Error(`Holiday API returned ${response.status}`);
      return response.json();
    })
    .then((data) => {
      if (!Array.isArray(data)) throw new Error('Holiday API returned an unexpected format');
      const holidays = data.map((h) => ({ date: h.date, name: h.name, localName: h.localName }));
      cache.set(year, { holidays, expiresAt: Date.now() + CACHE_TTL_MS });
      return holidays;
    })
    .catch((error) => {
      const reason = error.name === 'TimeoutError' ? 'Holiday API timed out' : error.message;
      throw new Error(reason, { cause: error });
    })
    .finally(() => {
      inFlight.delete(year);
    });

  inFlight.set(year, request);
  return request;
}

/**
 * Holidays between two dates (may span two years). Never throws: when the API fails
 * it returns { available: false, message } so booking still works (async/await version).
 */
export async function getHolidaysInRange(startDate, endDate) {
  const startYear = Number(startDate.slice(0, 4));
  const endYear = Number(endDate.slice(0, 4));
  const years = [];
  for (let year = startYear; year <= endYear; year++) years.push(year);

  try {
    const perYear = await Promise.all(years.map((year) => fetchPhHolidays(year)));
    const holidays = perYear.flat().filter((h) => h.date >= startDate && h.date <= endDate);
    return { available: true, holidays };
  } catch (error) {
    console.warn(`[holidays] ${error.message}`);
    return { available: false, holidays: [], message: HOLIDAY_UNAVAILABLE_MESSAGE };
  }
}
