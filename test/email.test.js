import { afterEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRentalNotice, emailMode, sendEmail } from '../src/services/email.js';

describe('Resend email service (mocked)', () => {
  const prevKey = process.env.RESEND_API_KEY;

  afterEach(() => {
    mock.restoreAll();
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
  });

  test('sendEmail posts to Resend API with Bearer token and returns id', async () => {
    process.env.RESEND_API_KEY = 're_test_12345';
    assert.equal(emailMode(), 'resend');

    let calledUrl = '';
    let headers = {};
    mock.method(globalThis, 'fetch', async (url, options) => {
      calledUrl = url;
      headers = options.headers;
      return { ok: true, status: 200, json: async () => ({ id: 'email_abc123' }) };
    });

    const result = await sendEmail({
      to: 'customer@example.com',
      subject: 'Test notice',
      text: 'Hello from Rental Desk',
      bypassTestGuard: true,
    });
    assert.equal(calledUrl, 'https://api.resend.com/emails');
    assert.equal(headers.Authorization, 'Bearer re_test_12345');
    assert.deepEqual(result, { delivered: true, mode: 'resend', id: 'email_abc123' });
  });

  test('sendEmail rejects with Resend error message on 403/422', async () => {
    process.env.RESEND_API_KEY = 're_test_12345';
    mock.method(globalThis, 'fetch', async () => ({
      ok: false,
      status: 403,
      json: async () => ({ message: 'You can only send testing emails to your own email address' }),
    }));

    await assert.rejects(
      sendEmail({ to: 'other@example.com', subject: 'Hi', text: 'Test', bypassTestGuard: true }),
      /Resend error \(403\)/,
    );
  });

  test('sendEmail rejects cleanly when Resend is unreachable', async () => {
    process.env.RESEND_API_KEY = 're_test_12345';
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });

    await assert.rejects(
      sendEmail({ to: 'c@example.com', subject: 'Hi', text: 'Test', bypassTestGuard: true }),
      /unreachable/,
    );
  });

  test('buildRentalNotice highlights overdue penalty and balance', () => {
    const notice = buildRentalNotice({
      code: 'RNT-1234',
      event_name: 'Fiesta',
      customer_name: 'Juan',
      venue: 'Plaza',
      start_date: '2026-12-10',
      end_date: '2026-12-11',
      status: 'released',
      overdue: true,
      late_days: 2,
      penalty_total: 200,
      balance: { balance: 1200 },
    });
    assert.match(notice.subject, /Overdue notice/);
    assert.match(notice.text, /2 day\(s\) overdue/);
    assert.match(notice.text, /200/);
  });
});
