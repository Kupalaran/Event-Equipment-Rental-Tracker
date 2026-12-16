import { getDb } from '../db/index.js';

export const listRentalPayments = (rentalId) =>
  getDb()
    .prepare(
      `SELECT p.*, u.name AS received_by_name FROM payments p LEFT JOIN users u ON u.id = p.received_by
       WHERE p.rental_id = ? ORDER BY p.created_at, p.id`,
    )
    .all(rentalId);

export function listPayments({ customerId, status, method, limit = 500, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (customerId) {
    where.push('r.customer_id = ?');
    params.push(customerId);
  }
  if (status) {
    where.push('p.status = ?');
    params.push(status);
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  const sql = `SELECT p.*, r.code AS rental_code, r.event_name, u.name AS customer_name
    FROM payments p JOIN rentals r ON r.id = p.rental_id JOIN users u ON u.id = r.customer_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY p.created_at DESC, p.id DESC LIMIT ? OFFSET ?`;
  return getDb().prepare(sql).all(...params, limit, offset);
}

export function summarizePayments({ customerId, status, method } = {}) {
  const where = [];
  const params = [];
  if (customerId) {
    where.push('r.customer_id = ?');
    params.push(customerId);
  }
  if (status) {
    where.push('p.status = ?');
    params.push(status);
  }
  if (method) {
    where.push('p.method = ?');
    params.push(method);
  }
  return getDb()
    .prepare(
      `SELECT COUNT(*) AS total,
         COALESCE(SUM(CASE WHEN p.status = 'paid' THEN (CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END) ELSE 0 END), 0) AS netCollected
       FROM payments p JOIN rentals r ON r.id = p.rental_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
    )
    .get(...params);
}

export const findPaymentById = (id) => getDb().prepare('SELECT * FROM payments WHERE id = ?').get(id);

export const findPaymentByReference = (reference) =>
  getDb().prepare('SELECT * FROM payments WHERE reference = ?').get(reference);

export function insertPayment(payment) {
  const result = getDb()
    .prepare(
      `INSERT INTO payments (rental_id, kind, method, amount, reference, status, provider_invoice_id, checkout_url, received_by, paid_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))`,
    )
    .run(
      payment.rentalId,
      payment.kind,
      payment.method,
      payment.amount,
      payment.reference,
      payment.status ?? 'paid',
      payment.providerInvoiceId ?? null,
      payment.checkoutUrl ?? null,
      payment.receivedBy ?? null,
      payment.status === 'pending' ? null : (payment.paidAt ?? new Date().toISOString()),
      payment.createdAt ?? null,
    );
  return findPaymentById(Number(result.lastInsertRowid));
}

export function updatePaymentStatus(id, status, { providerInvoiceId, checkoutUrl } = {}) {
  getDb()
    .prepare(
      `UPDATE payments SET status = ?,
         provider_invoice_id = COALESCE(?, provider_invoice_id),
         checkout_url = COALESCE(?, checkout_url),
         paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, ?) ELSE paid_at END
       WHERE id = ?`,
    )
    .run(status, providerInvoiceId ?? null, checkoutUrl ?? null, status, new Date().toISOString(), id);
  return findPaymentById(id);
}

export function paymentTotals() {
  return getDb()
    .prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN status = 'paid' AND kind != 'refund' THEN amount END), 0) AS collected,
         COALESCE(SUM(CASE WHEN status = 'paid' AND kind = 'refund' THEN amount END), 0) AS refunded,
         COALESCE(SUM(CASE WHEN status = 'paid' AND kind = 'damage' THEN amount END), 0) AS damage_collected,
         COUNT(CASE WHEN status = 'pending' THEN 1 END) AS pending
       FROM payments`,
    )
    .get();
}
