import { getDb } from '../db/index.js';

export function listEquipment({ q, category, includeInactive = false, limit = 500, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('active = 1');
  if (category) {
    where.push('category = ?');
    params.push(category);
  }
  if (q) {
    where.push('(name LIKE ? OR sku LIKE ? OR description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const sql = `SELECT e.*,
      (SELECT COUNT(*) FROM equipment_units u WHERE u.equipment_id = e.id) AS tracked_units,
      (SELECT COUNT(*) FROM equipment_units u WHERE u.equipment_id = e.id AND u.gps_tracker_id IS NOT NULL) AS gps_units
    FROM equipment e ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.category, e.name LIMIT ? OFFSET ?`;
  return getDb().prepare(sql).all(...params, limit, offset);
}

export function countEquipment({ q, category, includeInactive = false } = {}) {
  const where = [];
  const params = [];
  if (!includeInactive) where.push('active = 1');
  if (category) {
    where.push('category = ?');
    params.push(category);
  }
  if (q) {
    where.push('(name LIKE ? OR sku LIKE ? OR description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  return getDb().prepare(`SELECT COUNT(*) AS n FROM equipment ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`).get(...params).n;
}

export const findEquipmentById = (id) => getDb().prepare('SELECT * FROM equipment WHERE id = ?').get(id);

export function findEquipmentByIds(ids) {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  return getDb().prepare(`SELECT * FROM equipment WHERE id IN (${placeholders})`).all(...ids);
}

export const listCategories = () =>
  getDb()
    .prepare('SELECT category, COUNT(*) AS count FROM equipment WHERE active = 1 GROUP BY category ORDER BY category')
    .all();

export function createEquipment(item) {
  const result = getDb()
    .prepare(
      `INSERT INTO equipment (sku, name, category, description, daily_rate, replacement_cost, quantity_total, quantity_unavailable, active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      item.sku,
      item.name,
      item.category,
      item.description ?? null,
      item.dailyRate,
      item.replacementCost,
      item.quantityTotal,
      item.quantityUnavailable ?? 0,
      item.active === false ? 0 : 1,
    );
  return findEquipmentById(Number(result.lastInsertRowid));
}

export function updateEquipment(id, item) {
  getDb()
    .prepare(
      `UPDATE equipment SET sku = ?, name = ?, category = ?, description = ?, daily_rate = ?,
         replacement_cost = ?, quantity_total = ?, quantity_unavailable = ?, active = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(
      item.sku,
      item.name,
      item.category,
      item.description ?? null,
      item.dailyRate,
      item.replacementCost,
      item.quantityTotal,
      item.quantityUnavailable,
      item.active ? 1 : 0,
      id,
    );
  return findEquipmentById(id);
}

export const deleteEquipment = (id) => getDb().prepare('DELETE FROM equipment WHERE id = ?').run(id).changes;

export const countEquipmentRentals = (id) =>
  getDb().prepare('SELECT COUNT(*) AS n FROM rental_items WHERE equipment_id = ?').get(id).n;

/** Moves units out of service after a return (damaged or missing). */
export function addUnavailable(id, units) {
  getDb()
    .prepare(
      `UPDATE equipment SET quantity_unavailable = MIN(quantity_total, quantity_unavailable + ?),
       updated_at = datetime('now') WHERE id = ?`,
    )
    .run(units, id);
}

/**
 * Active bookings (reserved or released) that overlap [start, end] for the given items.
 * Returned and cancelled rentals no longer hold stock.
 */
export function activeBookings(equipmentIds, start, end, excludeRentalId = null) {
  if (equipmentIds.length === 0) return [];
  const placeholders = equipmentIds.map(() => '?').join(',');
  return getDb()
    .prepare(
      `SELECT ri.equipment_id, ri.quantity, r.start_date, r.end_date, r.id AS rental_id
       FROM rental_items ri JOIN rentals r ON r.id = ri.rental_id
       WHERE ri.equipment_id IN (${placeholders})
         AND r.status IN ('reserved', 'released')
         AND r.start_date <= ? AND r.end_date >= ?
         AND r.id IS NOT ?`,
    )
    .all(...equipmentIds, end, start, excludeRentalId);
}
