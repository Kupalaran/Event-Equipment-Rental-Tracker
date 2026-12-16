import { getDb } from '../db/index.js';

const RENTAL_SELECT = `
  SELECT r.*, u.user_code AS customer_code, u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
    (SELECT COALESCE(SUM(CASE WHEN p.kind = 'refund' THEN -p.amount ELSE p.amount END), 0)
       FROM payments p WHERE p.rental_id = r.id AND p.status = 'paid') AS amount_paid,
    (SELECT COUNT(*) FROM rental_items ri WHERE ri.rental_id = r.id) AS item_lines,
    (SELECT COALESCE(SUM(ri.quantity), 0) FROM rental_items ri WHERE ri.rental_id = r.id) AS units
  FROM rentals r JOIN users u ON u.id = r.customer_id`;

export function listRentals({ customerId, status, q, from, to, limit = 500, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (customerId) {
    where.push('r.customer_id = ?');
    params.push(customerId);
  }
  if (status === 'overdue') {
    where.push("r.status = 'released' AND r.end_date < ?");
    params.push(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()));
  } else if (status) {
    where.push('r.status = ?');
    params.push(status);
  }
  if (q) {
    where.push('(r.code LIKE ? OR r.event_name LIKE ? OR r.venue LIKE ? OR u.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (from) {
    where.push('r.end_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('r.start_date <= ?');
    params.push(to);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sql = `${RENTAL_SELECT} ${whereSql}
    ORDER BY r.start_date DESC, r.id DESC LIMIT ? OFFSET ?`;
  return getDb().prepare(sql).all(...params, limit, offset);
}

export function countRentals({ customerId, status, q, from, to } = {}) {
  const where = [];
  const params = [];
  if (customerId) {
    where.push('r.customer_id = ?');
    params.push(customerId);
  }
  if (status === 'overdue') {
    where.push("r.status = 'released' AND r.end_date < ?");
    params.push(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()));
  } else if (status) {
    where.push('r.status = ?');
    params.push(status);
  }
  if (q) {
    where.push('(r.code LIKE ? OR r.event_name LIKE ? OR r.venue LIKE ? OR u.name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (from) {
    where.push('r.end_date >= ?');
    params.push(from);
  }
  if (to) {
    where.push('r.start_date <= ?');
    params.push(to);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  return getDb().prepare(`SELECT COUNT(*) AS n FROM rentals r JOIN users u ON u.id = r.customer_id ${whereSql}`).get(...params).n;
}

export const findRentalById = (id) => getDb().prepare(`${RENTAL_SELECT} WHERE r.id = ?`).get(id);

export const findRentalByCode = (code) => getDb().prepare(`${RENTAL_SELECT} WHERE r.code = ?`).get(code);

export const listRentalItems = (rentalId) =>
  getDb()
    .prepare(
      `SELECT ri.*, e.name, e.sku, e.category, e.replacement_cost
       FROM rental_items ri JOIN equipment e ON e.id = ri.equipment_id
       WHERE ri.rental_id = ? ORDER BY ri.id`,
    )
    .all(rentalId);

export const listReturnChecks = (rentalId) =>
  getDb()
    .prepare(
      `SELECT rc.*, e.name, e.sku, u.name AS checked_by_name FROM return_checks rc
       JOIN equipment e ON e.id = rc.equipment_id
       LEFT JOIN users u ON u.id = rc.checked_by
       WHERE rc.rental_id = ? ORDER BY rc.id`,
    )
    .all(rentalId);

/** Inserts the rental and its item lines. Call inside transaction(). */
export function insertRental(rental, lines) {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO rentals (code, customer_id, event_name, venue, start_date, end_date, status, days, subtotal,
         holiday_days, holiday_surcharge, total, deposit_required, notes, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      rental.code,
      rental.customerId,
      rental.eventName,
      rental.venue,
      rental.startDate,
      rental.endDate,
      rental.status ?? 'reserved',
      rental.days,
      rental.subtotal,
      rental.holidayDays,
      rental.holidaySurcharge,
      rental.total,
      rental.depositRequired,
      rental.notes ?? null,
      rental.createdBy ?? null,
    );
  const rentalId = Number(result.lastInsertRowid);
  insertItems(rentalId, lines);
  return rentalId;
}

function insertItems(rentalId, lines) {
  const insert = getDb().prepare(
    'INSERT INTO rental_items (rental_id, equipment_id, quantity, daily_rate, line_total) VALUES (?, ?, ?, ?, ?)',
  );
  for (const line of lines) insert.run(rentalId, line.equipmentId, line.quantity, line.dailyRate, line.lineTotal);
}

/** Replaces dates, details and items of a reserved rental. Call inside transaction(). */
export function replaceRental(id, rental, lines) {
  const db = getDb();
  db.prepare(
    `UPDATE rentals SET event_name = ?, venue = ?, start_date = ?, end_date = ?, days = ?, subtotal = ?,
       holiday_days = ?, holiday_surcharge = ?, total = ?, deposit_required = ?, notes = ?, updated_at = datetime('now')
     WHERE id = ?`,
  ).run(
    rental.eventName,
    rental.venue,
    rental.startDate,
    rental.endDate,
    rental.days,
    rental.subtotal,
    rental.holidayDays,
    rental.holidaySurcharge,
    rental.total,
    rental.depositRequired,
    rental.notes ?? null,
    id,
  );
  db.prepare('DELETE FROM rental_items WHERE rental_id = ?').run(id);
  insertItems(id, lines);
}

export function setRentalStatus(id, status) {
  const stamp = status === 'released' ? ', released_at = datetime(\'now\')' : status === 'returned' ? ', returned_at = datetime(\'now\')' : '';
  getDb().prepare(`UPDATE rentals SET status = ?, updated_at = datetime('now') ${stamp} WHERE id = ?`).run(status, id);
}

export function insertReturnCheck(check) {
  getDb()
    .prepare(
      `INSERT INTO return_checks (rental_id, rental_item_id, equipment_id, quantity_out, returned_good, damaged, missing, damage_charge, notes, checked_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      check.rentalId,
      check.rentalItemId,
      check.equipmentId,
      check.quantityOut,
      check.returnedGood,
      check.damaged,
      check.missing,
      check.damageCharge,
      check.notes ?? null,
      check.checkedBy ?? null,
    );
}

export const setDamageTotal = (id, damageTotal) =>
  getDb().prepare("UPDATE rentals SET damage_total = ?, updated_at = datetime('now') WHERE id = ?").run(damageTotal, id);

export const setPenalty = (id, lateDays, penaltyTotal) =>
  getDb()
    .prepare("UPDATE rentals SET late_days = ?, penalty_total = ?, updated_at = datetime('now') WHERE id = ?")
    .run(lateDays, penaltyTotal, id);

export const deleteRental = (id) => getDb().prepare('DELETE FROM rentals WHERE id = ?').run(id).changes;

/** Item-level bookings for the utilization report (everything except cancelled rentals). */
export const bookingsInPeriod = (from, to) =>
  getDb()
    .prepare(
      `SELECT ri.equipment_id, ri.quantity, ri.daily_rate, r.start_date, r.end_date
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id
       WHERE r.status != 'cancelled' AND r.start_date <= ? AND r.end_date >= ?`,
    )
    .all(to, from);

export function rentalStats(today) {
  const db = getDb();
  const byStatus = db.prepare('SELECT status, COUNT(*) AS count FROM rentals GROUP BY status').all();
  const overdue = db
    .prepare("SELECT COUNT(*) AS n FROM rentals WHERE status = 'released' AND end_date < ?")
    .get(today).n;
  const startingSoon = db
    .prepare(
      "SELECT COUNT(*) AS n FROM rentals WHERE status = 'reserved' AND start_date BETWEEN ? AND date(?, '+7 days')",
    )
    .get(today, today).n;
  return { byStatus, overdue, startingSoon };
}
