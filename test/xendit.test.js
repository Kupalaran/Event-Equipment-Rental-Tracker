import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { createInvoice, getInvoice, mapInvoiceStatus, verifyCallbackToken } from '../src/services/xendit.js';

beforeEach(() => {
  process.env.XENDIT_SECRET_KEY = 'xnd_development_fake_key_for_tests';
  process.env.XENDIT_CALLBACK_TOKEN = 'test-callback-token';
});
afterEach(() => mock.restoreAll());

describe('Xendit service (mocked, test mode)', () => {
  test('createInvoice sends the amount with Basic auth and returns the checkout URL', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => ({
      ok: true,
      status: 200,
      json: async () => ({ id: 'inv_123', invoice_url: 'https://checkout-staging.xendit.co/web/inv_123', status: 'PENDING' }),
    }));
    const invoice = await createInvoice({ externalId: 'PAY-ABC', amount: 4800, payerEmail: 'customer01@example.com', description: 'Deposit' });
    assert.deepEqual(invoice, { id: 'inv_123', url: 'https://checkout-staging.xendit.co/web/inv_123', status: 'PENDING' });
    const [url, options] = fetchMock.mock.calls[0].arguments;
    assert.equal(url, 'https://api.xendit.co/v2/invoices');
    assert.equal(JSON.parse(options.body).amount, 4800);
    assert.match(options.headers.Authorization, /^Basic /);
  });

  test('rejects with the provider message when Xendit returns an error', async () => {
    mock.method(globalThis, 'fetch', async () => ({ ok: false, status: 400, json: async () => ({ message: 'Invalid amount' }) }));
    await assert.rejects(getInvoice('inv_123'), /Payment provider error \(400\): Invalid amount/);
  });

  test('rejects with a friendly message when the provider is unreachable', async () => {
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });
    await assert.rejects(getInvoice('inv_123'), /unreachable/);
  });

  test('webhook token must match exactly', () => {
    assert.equal(verifyCallbackToken('test-callback-token'), true);
    assert.equal(verifyCallbackToken('wrong'), false);
    assert.equal(verifyCallbackToken(undefined), false);
  });

  test('maps Xendit statuses to ours', () => {
    assert.equal(mapInvoiceStatus('PAID'), 'paid');
    assert.equal(mapInvoiceStatus('SETTLED'), 'paid');
    assert.equal(mapInvoiceStatus('EXPIRED'), 'expired');
    assert.equal(mapInvoiceStatus('SOMETHING_ELSE'), 'failed');
  });
});
