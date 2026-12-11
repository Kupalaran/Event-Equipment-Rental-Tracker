import { config } from '../config.js';
import { safeEqual } from './auth.js';

// Xendit Invoices API in TEST mode (https://developers.xendit.co/api-reference/#create-invoice).
// The secret key stays on the server (.env); the browser only receives the hosted checkout URL,
// so card and e-wallet details never touch this system.

const XENDIT_API = 'https://api.xendit.co';

export const isXenditConfigured = () => Boolean(config.xenditSecretKey);

function authHeader() {
  return `Basic ${Buffer.from(`${config.xenditSecretKey}:`).toString('base64')}`;
}

async function xenditRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(`${XENDIT_API}${path}`, {
      ...options,
      headers: { Authorization: authHeader(), 'Content-Type': 'application/json', ...options.headers },
      signal: AbortSignal.timeout(10000),
    });
  } catch (error) {
    throw new Error(error.name === 'TimeoutError' ? 'Payment provider timed out' : 'Payment provider is unreachable', {
      cause: error,
    });
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`Payment provider error (${response.status}): ${data.message ?? 'unknown error'}`);
  }
  return data;
}

/** Creates a hosted invoice. The amount always comes from our database, never from the browser. */
export async function createInvoice({ externalId, amount, payerEmail, description, successUrl, failureUrl }) {
  const invoice = await xenditRequest('/v2/invoices', {
    method: 'POST',
    body: JSON.stringify({
      external_id: externalId,
      amount,
      currency: 'PHP',
      payer_email: payerEmail,
      description,
      invoice_duration: 86400,
      success_redirect_url: successUrl,
      failure_redirect_url: failureUrl,
    }),
  });
  return { id: invoice.id, url: invoice.invoice_url, status: invoice.status };
}

/** Asks Xendit directly for an invoice's status (used after the redirect back). */
export async function getInvoice(invoiceId) {
  const invoice = await xenditRequest(`/v2/invoices/${encodeURIComponent(invoiceId)}`);
  return { id: invoice.id, status: invoice.status, externalId: invoice.external_id, amount: invoice.amount };
}

/** Webhook check: Xendit sends the account's verification token in the x-callback-token header. */
export function verifyCallbackToken(headerValue) {
  if (!config.xenditCallbackToken || !headerValue) return false;
  return safeEqual(headerValue, config.xenditCallbackToken);
}

/** Maps Xendit invoice statuses to ours. */
export function mapInvoiceStatus(status) {
  switch (String(status).toUpperCase()) {
    case 'PAID':
    case 'SETTLED':
      return 'paid';
    case 'EXPIRED':
      return 'expired';
    case 'PENDING':
      return 'pending';
    default:
      return 'failed';
  }
}
