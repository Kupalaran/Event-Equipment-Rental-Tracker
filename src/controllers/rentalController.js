import { isStaff } from '../middleware/auth.js';
import { countRentals, deleteRental, listRentals } from '../models/rentals.js';
import { findUserById } from '../models/users.js';
import { rentalEvents } from '../services/events.js';
import { buildRentalNotice, sendEmail } from '../services/email.js';
import { computeLatePenalty } from '../services/pricing.js';
import * as rentalService from '../services/rentalService.js';
import { badRequest, conflict, forbidden, HttpError, notFound } from '../utils/httpError.js';
import { todayISO } from '../utils/dates.js';
import { paginationMeta, parsePagination } from '../utils/paginate.js';
import { requireDate, requireEmail, requireId, requireInt, requireOneOf, requireString } from '../utils/validate.js';

const STATUSES = ['reserved', 'released', 'returned', 'cancelled', 'overdue'];

/** Validates the booking fields shared by quote, create and update. */
function parseBookingFields(body = {}) {
  if (!Array.isArray(body.items) || body.items.length === 0) throw badRequest('Add at least one item');
  if (body.items.length > 50) throw badRequest('A booking can have at most 50 item lines');
  return {
    eventName: requireString(body.eventName, 'Event name', { min: 3, max: 100 }),
    venue: requireString(body.venue, 'Venue', { min: 3, max: 150 }),
    startDate: requireDate(body.startDate, 'Start date'),
    endDate: requireDate(body.endDate, 'End date'),
    notes: requireString(body.notes, 'Notes', { max: 500, optional: true }),
    items: body.items.map((item, index) => ({
      equipmentId: requireId(item?.equipmentId, `Item ${index + 1}`),
      quantity: requireInt(item?.quantity, `Quantity for item ${index + 1}`, { min: 1, max: 1000 }),
    })),
  };
}

/** Customers always book for themselves; staff choose an existing customer account. */
function resolveCustomerId(body = {}, user) {
  if (!isStaff(user)) return user.id;
  const customerId = requireId(body.customerId, 'Customer');
  const customer = findUserById(customerId);
  if (!customer || customer.role !== 'customer') throw badRequest('Choose an existing customer account');
  return customerId;
}

/** Loads a rental and makes sure the signed-in user may see it. */
function loadRentalFor(user, id) {
  const rental = rentalService.getRentalDetail(id);
  if (!rental) throw notFound('Rental not found');
  if (!isStaff(user) && rental.customer_id !== user.id) throw notFound('Rental not found');
  return rental;
}

/** GET /api/rentals?status=&q=&from=&to=&page=&limit= */
export function list(req, res) {
  const status = req.query.status ? requireOneOf(req.query.status, STATUSES, 'status') : undefined;
  const today = todayISO();
  const filter = {
    customerId: isStaff(req.user) ? undefined : req.user.id,
    status,
    q: req.query.q?.toString().trim() || undefined,
    from: req.query.from ? requireDate(req.query.from, 'from') : undefined,
    to: req.query.to ? requireDate(req.query.to, 'to') : undefined,
  };
  const paging = parsePagination(req.query, { defaultLimit: 10 });
  const total = paging.enabled ? countRentals(filter) : undefined;
  const pagination = paging.enabled ? paginationMeta({ page: paging.page, limit: paging.limit, total }) : undefined;
  const rows = listRentals({
    ...filter,
    ...(pagination && { limit: pagination.limit, offset: (pagination.page - 1) * pagination.limit }),
  }).map((r) => {
    const overdue = r.status === 'released' && r.end_date < today;
    const live = overdue ? computeLatePenalty(r.end_date, today) : null;
    return {
      ...r,
      overdue,
      late_days: live ? live.lateDays : r.late_days ?? 0,
      penalty_total: live ? live.penaltyTotal : r.penalty_total ?? 0,
    };
  });
  res.json(pagination ? { rentals: rows, pagination } : { rentals: rows });
}

/** GET /api/rentals/:id */
export function getOne(req, res) {
  res.json({ rental: loadRentalFor(req.user, requireId(req.params.id)) });
}

/** POST /api/rentals/quote: price preview, nothing saved. */
export async function quote(req, res) {
  res.json({ quote: await rentalService.quote(parseBookingFields(req.body)) });
}

/** POST /api/rentals */
export async function create(req, res) {
  const input = { customerId: resolveCustomerId(req.body, req.user), ...parseBookingFields(req.body) };
  const { rental, holidayCheck } = await rentalService.createRental(input, { createdBy: req.user.id });
  rentalEvents.emit('rental:created', { rental, customer: findUserById(rental.customer_id) });
  res.status(201).json({ rental, holidayCheck });
}

/** PUT /api/rentals/:id: edit a reserved booking (dates, items, details). */
export async function update(req, res) {
  const id = requireId(req.params.id);
  const current = loadRentalFor(req.user, id);
  const input = { customerId: current.customer_id, ...parseBookingFields(req.body) };
  res.json(await rentalService.updateRental(id, input));
}

/** PATCH /api/rentals/:id/status { status: "released" | "cancelled" } */
export function changeStatus(req, res) {
  const id = requireId(req.params.id);
  const current = loadRentalFor(req.user, id);
  const status = requireOneOf(req.body?.status, ['released', 'cancelled', 'returned'], 'status');
  if (!isStaff(req.user)) {
    if (status !== 'cancelled') throw forbidden('Only staff can release equipment');
    if (current.balance.paid > 0) throw conflict('This booking already has a payment. Please contact the shop to cancel.');
  }
  const rental = rentalService.changeStatus(id, status);
  rentalEvents.emit('rental:status', { rental, status });
  res.json({ rental });
}

/** POST /api/rentals/:id/return { lines: [{ rentalItemId, returnedGood, damaged, missing, notes }] } */
export function checkIn(req, res) {
  const id = requireId(req.params.id);
  loadRentalFor(req.user, id);
  const { rental, summary } = rentalService.checkInRental(id, req.body?.lines, req.user.id);
  rentalEvents.emit('rental:returned', { rental, customer: findUserById(rental.customer_id), summary });
  res.json({ rental, summary });
}

/** DELETE /api/rentals/:id: owner only; rentals with money or equipment movement stay on record. */
export function remove(req, res) {
  const id = requireId(req.params.id);
  const rental = loadRentalFor(req.user, id);
  if (!['reserved', 'cancelled'].includes(rental.status)) {
    throw conflict(`A ${rental.status} rental is part of the records and cannot be deleted`);
  }
  if (rental.payments.some((p) => p.status === 'paid')) {
    throw conflict('This rental has payments recorded. Cancel it instead of deleting it.');
  }
  deleteRental(id);
  res.status(204).end();
}

/** POST /api/rentals/:id/notify: sends an email notice via Resend (or outbox.log when unconfigured). */
export async function notify(req, res) {
  const rental = loadRentalFor(req.user, requireId(req.params.id));
  const defaults = buildRentalNotice(rental);
  const to = req.body?.to ? requireEmail(req.body.to, 'Recipient email') : rental.customer_email;
  const subject = req.body?.subject ? requireString(req.body.subject, 'Subject', { min: 2, max: 150 }) : defaults.subject;
  const text = req.body?.text ? requireString(req.body.text, 'Message', { min: 2, max: 3000 }) : defaults.text;

  try {
    const result = await sendEmail({ to, subject, text, bypassTestGuard: Boolean(req.body?.forceSend) });
    res.json({ to, subject, result });
  } catch (error) {
    throw new HttpError(502, `Could not send email: ${error.message}`);
  }
}
