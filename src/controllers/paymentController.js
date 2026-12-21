import { config } from '../config.js';
import { isStaff } from '../middleware/auth.js';
import {
  findPaymentById,
  findPaymentByReference,
  insertPayment,
  listPayments,
  summarizePayments,
  updatePaymentStatus,
} from '../models/payments.js';
import { findUserById } from '../models/users.js';
import { rentalEvents } from '../services/events.js';
import { getRentalDetail } from '../services/rentalService.js';
import * as xendit from '../services/xendit.js';
import { badRequest, conflict, HttpError, notFound, unauthorized } from '../utils/httpError.js';
import { randomCode } from '../utils/codes.js';
import { paginationMeta, parsePagination } from '../utils/paginate.js';
import { requireId, requireMoney, requireOneOf, requireString } from '../utils/validate.js';

export const onlinePaymentMode = () =>
  xendit.isXenditConfigured() ? 'xendit-test' : config.paymentSimulator ? 'simulated' : 'disabled';

function resolveReturnBaseUrl(req) {
  const configured = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (configured && !/^https?:\/\/localhost(?::\d+)?$/i.test(configured)) return configured;
  if (process.env.RENDER_EXTERNAL_URL) return process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '');
  const host = req.get('host');
  return host ? `${req.protocol}://${host}` : config.appUrl;
}

function loadRentalFor(user, rentalId) {
  const rental = getRentalDetail(rentalId);
  if (!rental || (!isStaff(user) && rental.customer_id !== user.id)) throw notFound('Rental not found');
  return rental;
}

function announcePaid(payment) {
  const rental = getRentalDetail(payment.rental_id);
  rentalEvents.emit('payment:received', { rental, customer: findUserById(rental.customer_id), payment });
}

/** GET /api/payments?status=&method=&page=&limit= */
export function list(req, res) {
  const filter = {
    customerId: isStaff(req.user) ? undefined : req.user.id,
    status: req.query.status ? requireOneOf(req.query.status, ['pending', 'paid', 'failed', 'expired'], 'status') : undefined,
    method: req.query.method?.toString() || undefined,
  };
  const summary = summarizePayments(filter);
  const paging = parsePagination(req.query, { defaultLimit: 12 });
  const pagination = paging.enabled ? paginationMeta({ page: paging.page, limit: paging.limit, total: summary.total }) : undefined;
  const payments = listPayments({
    ...filter,
    ...(pagination && { limit: pagination.limit, offset: (pagination.page - 1) * pagination.limit }),
  });
  res.json(pagination ? { payments, netCollected: summary.netCollected, pagination } : { payments, netCollected: summary.netCollected });
}

/** GET /api/payments/online/status: which online payment mode is active (no secrets). */
export function onlineStatus(req, res) {
  res.json({ mode: onlinePaymentMode(), provider: 'Xendit', testMode: true });
}

/** POST /api/rentals/:id/payments: staff record a counter payment (cash, GCash, bank) or a refund. */
export function record(req, res) {
  const rental = loadRentalFor(req.user, requireId(req.params.id));
  if (rental.status === 'cancelled') throw conflict('This rental is cancelled');
  const kind = requireOneOf(req.body?.kind, ['deposit', 'balance', 'damage', 'penalty', 'refund'], 'kind');
  const method = requireOneOf(req.body?.method, ['cash', 'gcash', 'bank'], 'method');
  const amount = requireMoney(req.body?.amount, 'Amount', { min: 0.01 });
  const reference = requireString(req.body?.reference, 'Reference number', { max: 40, optional: true });

  if (kind === 'refund') {
    if (amount > rental.balance.paid) throw badRequest(`Refund cannot be more than the amount paid (${rental.balance.paid})`);
  } else if (amount > rental.balance.balance) {
    throw badRequest(
      rental.balance.balance === 0 ? 'Nothing is due on this rental' : `Amount cannot be more than the balance due (${rental.balance.balance})`,
    );
  }

  const payment = insertPayment({
    rentalId: rental.id,
    kind,
    method,
    amount,
    reference: reference ? `${method.toUpperCase()}-${reference}` : randomCode('OR'),
    status: 'paid',
    receivedBy: req.user.id,
  });
  announcePaid(payment);
  res.status(201).json({ payment, rental: getRentalDetail(rental.id) });
}

/**
 * POST /api/rentals/:id/checkout: starts an online payment for what is due next.
 * The amount comes from the database, never from the browser.
 */
export async function checkout(req, res) {
  const rental = loadRentalFor(req.user, requireId(req.params.id));
  if (rental.status === 'cancelled') throw conflict('This rental is cancelled');
  if (!rental.nextPayment) throw conflict('Nothing is due on this rental');
  const mode = onlinePaymentMode();
  if (mode === 'disabled') throw new HttpError(503, 'Online payment is not switched on. Please pay at the counter.');

  const { kind, amount } = rental.nextPayment;
  const reference = randomCode('PAY');
  const payment = insertPayment({
    rentalId: rental.id,
    kind,
    method: mode === 'xendit-test' ? 'xendit' : 'simulated',
    amount,
    reference,
    status: 'pending',
  });

  if (mode === 'simulated') {
    const checkoutUrl = `/pay-simulator.html?payment=${payment.id}`;
    updatePaymentStatus(payment.id, 'pending', { checkoutUrl });
    return res.status(201).json({ payment: findPaymentById(payment.id), checkoutUrl, mode });
  }

  const baseUrl = resolveReturnBaseUrl(req);
  try {
    const invoice = await xendit.createInvoice({
      externalId: reference,
      amount,
      payerEmail: rental.customer_email,
      description: `${kind === 'deposit' ? 'Deposit' : 'Balance'} for ${rental.code} (${rental.event_name})`,
      successUrl: `${baseUrl}/app.html#/rentals/${rental.id}?paid=${payment.id}`,
      failureUrl: `${baseUrl}/app.html#/rentals/${rental.id}?failed=${payment.id}`,
    });
    updatePaymentStatus(payment.id, 'pending', { providerInvoiceId: invoice.id, checkoutUrl: invoice.url });
    res.status(201).json({ payment: findPaymentById(payment.id), checkoutUrl: invoice.url, mode });
  } catch (error) {
    updatePaymentStatus(payment.id, 'failed');
    throw new HttpError(502, `Could not start the online payment: ${error.message}. Please try again or pay at the counter.`);
  }
}

/**
 * POST /api/payments/:id/verify: after the redirect back from checkout, ask Xendit itself
 * whether the invoice is paid. The redirect alone is never trusted.
 */
export async function verify(req, res) {
  const payment = findPaymentById(requireId(req.params.id));
  if (!payment) throw notFound('Payment not found');
  loadRentalFor(req.user, payment.rental_id);
  if (payment.status !== 'pending' || payment.method !== 'xendit' || !payment.provider_invoice_id) {
    return res.json({ payment });
  }
  let invoice;
  try {
    invoice = await xendit.getInvoice(payment.provider_invoice_id);
  } catch (error) {
    throw new HttpError(502, `Could not confirm the payment yet: ${error.message}`);
  }
  const status = xendit.mapInvoiceStatus(invoice.status);
  const updated = updatePaymentStatus(payment.id, status);
  if (status === 'paid') announcePaid(updated);
  res.json({ payment: updated });
}

/**
 * POST /api/payments/xendit/webhook: Xendit calls this when an invoice is paid or expires.
 * The x-callback-token header must match our verification token before anything changes.
 */
export function webhook(req, res) {
  if (!xendit.verifyCallbackToken(req.get('x-callback-token'))) throw unauthorized('Invalid webhook token');
  const externalId = requireString(req.body?.external_id, 'external_id', { max: 60 });
  const payment = findPaymentByReference(externalId);
  if (!payment) throw notFound('Payment not found');
  if (req.body?.amount !== undefined && Number(req.body.amount) !== payment.amount) {
    throw badRequest('Amount does not match the payment on record');
  }
  if (payment.status === 'paid') return res.json({ received: true, alreadyPaid: true });

  const status = xendit.mapInvoiceStatus(req.body?.status);
  const updated = updatePaymentStatus(payment.id, status, { providerInvoiceId: req.body?.id });
  if (status === 'paid') announcePaid(updated);
  res.json({ received: true, status });
}

/** GET /api/payments/:id: used by the simulated checkout page. */
export function getOne(req, res) {
  const payment = findPaymentById(requireId(req.params.id));
  if (!payment) throw notFound('Payment not found');
  const rental = loadRentalFor(req.user, payment.rental_id);
  res.json({ payment, rental: { id: rental.id, code: rental.code, event_name: rental.event_name } });
}

/**
 * POST /api/payments/:id/simulate { outcome: "paid" | "failed" }
 * Only works in SIMULATED mode (no Xendit key configured). Clearly labeled as a demo.
 */
export function simulate(req, res) {
  if (onlinePaymentMode() !== 'simulated') throw conflict('The payment simulator is switched off');
  const payment = findPaymentById(requireId(req.params.id));
  if (!payment) throw notFound('Payment not found');
  loadRentalFor(req.user, payment.rental_id);
  if (payment.method !== 'simulated') throw conflict('Only simulated payments can be completed here');
  if (payment.status !== 'pending') throw conflict(`This payment is already ${payment.status}`);
  const outcome = requireOneOf(req.body?.outcome, ['paid', 'failed'], 'outcome');
  const updated = updatePaymentStatus(payment.id, outcome);
  if (outcome === 'paid') announcePaid(updated);
  res.json({ payment: updated });
}
