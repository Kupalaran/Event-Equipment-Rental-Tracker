import { getDb } from '../db/index.js';

const UNIT_SELECT = `
  SELECT u.*, e.sku, e.name AS equipment_name, e.category,
         r.code AS rental_code, r.event_name AS rental_event_name, r.venue AS rental_venue
  FROM equipment_units u
  JOIN equipment e ON e.id = u.equipment_id
  LEFT JOIN rentals r ON r.id = u.rental_id`;

export function listUnitsByEquipment(equipmentId) {
  return getDb()
    .prepare(`${UNIT_SELECT} WHERE u.equipment_id = ? ORDER BY u.unit_code`)
    .all(equipmentId);
}

export function listAllUnits({ q, gpsOnly = false, status, limit = 500, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (gpsOnly) where.push('u.gps_tracker_id IS NOT NULL');
  if (status) {
    where.push('u.status = ?');
    params.push(status);
  }
  if (q) {
    where.push(
      '(u.unit_code LIKE ? OR u.sticker_code LIKE ? OR u.gps_tracker_id LIKE ? OR e.name LIKE ? OR e.sku LIKE ? OR u.gps_last_location LIKE ?)',
    );
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  return getDb()
    .prepare(`${UNIT_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY e.name, u.unit_code LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
}

export function summarizeAllUnits({ q, gpsOnly = false, status } = {}) {
  const where = [];
  const params = [];
  if (gpsOnly) where.push('u.gps_tracker_id IS NOT NULL');
  if (status) {
    where.push('u.status = ?');
    params.push(status);
  }
  if (q) {
    where.push(
      '(u.unit_code LIKE ? OR u.sticker_code LIKE ? OR u.gps_tracker_id LIKE ? OR e.name LIKE ? OR e.sku LIKE ? OR u.gps_last_location LIKE ?)',
    );
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  return getDb()
    .prepare(
      `SELECT COUNT(*) AS total,
         SUM(CASE WHEN u.gps_tracker_id IS NOT NULL THEN 1 ELSE 0 END) AS gpsCount,
         SUM(CASE WHEN u.gps_status = 'active' THEN 1 ELSE 0 END) AS gpsActive,
         SUM(CASE WHEN u.status = 'rented' THEN 1 ELSE 0 END) AS rentedCount,
         SUM(CASE WHEN u.status = 'missing' OR u.gps_status = 'offline' THEN 1 ELSE 0 END) AS alertCount
       FROM equipment_units u JOIN equipment e ON e.id = u.equipment_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`,
    )
    .get(...params);
}

export const findUnitById = (id) => getDb().prepare(`${UNIT_SELECT} WHERE u.id = ?`).get(id);

export const findUnitByAnyCode = (code) =>
  getDb()
    .prepare(`${UNIT_SELECT} WHERE u.unit_code = ? OR u.sticker_code = ? OR u.gps_tracker_id = ?`)
    .get(code, code, code);

export function createEquipmentUnit(unit) {
  const result = getDb()
    .prepare(
      `INSERT INTO equipment_units
         (equipment_id, unit_code, sticker_code, gps_tracker_id, gps_status, gps_last_location, gps_lat, gps_lng, gps_updated_at, status, rental_id, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      unit.equipmentId,
      unit.unitCode,
      unit.stickerCode,
      unit.gpsTrackerId ?? null,
      unit.gpsTrackerId ? (unit.gpsStatus ?? 'standby') : 'none',
      unit.gpsLastLocation ?? (unit.gpsTrackerId ? 'Shop Warehouse (Dagupan)' : null),
      unit.gpsLat ?? (unit.gpsTrackerId ? 16.0433 : null),
      unit.gpsLng ?? (unit.gpsTrackerId ? 120.3333 : null),
      unit.gpsTrackerId ? new Date().toISOString() : null,
      unit.status ?? 'available',
      unit.rentalId ?? null,
      unit.notes ?? null,
    );
  return findUnitById(Number(result.lastInsertRowid));
}

export function updateEquipmentUnit(id, patch) {
  const existing = findUnitById(id);
  if (!existing) return null;
  const gpsTrackerId = patch.gpsTrackerId !== undefined ? patch.gpsTrackerId : existing.gps_tracker_id;
  const gpsStatus = gpsTrackerId
    ? (patch.gpsStatus ?? (existing.gps_status === 'none' ? 'standby' : existing.gps_status))
    : 'none';
  const gpsLocation = patch.gpsLastLocation !== undefined ? patch.gpsLastLocation : existing.gps_last_location;
  const gpsLat = patch.gpsLat !== undefined ? patch.gpsLat : existing.gps_lat;
  const gpsLng = patch.gpsLng !== undefined ? patch.gpsLng : existing.gps_lng;
  const gpsTouched =
    patch.gpsTrackerId !== undefined ||
    patch.gpsStatus !== undefined ||
    patch.gpsLastLocation !== undefined ||
    patch.gpsLat !== undefined ||
    patch.gpsLng !== undefined;

  getDb()
    .prepare(
      `UPDATE equipment_units
       SET unit_code = ?, sticker_code = ?, gps_tracker_id = ?, gps_status = ?,
           gps_last_location = ?, gps_lat = ?, gps_lng = ?,
           gps_updated_at = COALESCE(?, gps_updated_at),
           status = ?, rental_id = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
    )
    .run(
      patch.unitCode ?? existing.unit_code,
      patch.stickerCode ?? existing.sticker_code,
      gpsTrackerId ?? null,
      gpsStatus,
      gpsLocation ?? null,
      gpsLat ?? null,
      gpsLng ?? null,
      gpsTouched ? new Date().toISOString() : null,
      patch.status ?? existing.status,
      patch.rentalId !== undefined ? patch.rentalId : existing.rental_id,
      patch.notes !== undefined ? patch.notes : existing.notes,
      id,
    );
  return findUnitById(id);
}

export const deleteEquipmentUnit = (id) =>
  getDb().prepare('DELETE FROM equipment_units WHERE id = ?').run(id).changes;

/** Marks up to `quantity` available tracked units as rented when a rental is released. */
export function assignUnitsForRental(rentalId, items, venue) {
  const db = getDb();
  const findFree = db.prepare(
    "SELECT id, gps_tracker_id FROM equipment_units WHERE equipment_id = ? AND status = 'available' ORDER BY id LIMIT ?",
  );
  const assign = db.prepare(
    `UPDATE equipment_units
     SET status = 'rented', rental_id = ?,
         gps_status = CASE WHEN gps_tracker_id IS NOT NULL THEN 'active' ELSE 'none' END,
         gps_last_location = CASE WHEN gps_tracker_id IS NOT NULL THEN ? ELSE gps_last_location END,
         gps_updated_at = CASE WHEN gps_tracker_id IS NOT NULL THEN ? ELSE gps_updated_at END,
         updated_at = datetime('now')
     WHERE id = ?`,
  );
  const now = new Date().toISOString();
  for (const item of items) {
    const units = findFree.all(item.equipment_id ?? item.equipmentId, item.quantity);
    for (const unit of units) assign.run(rentalId, venue, now, unit.id);
  }
}

/** Releases tracked units back to the shop when a rental is checked in. */
export function releaseUnitsFromRental(rentalId, assessedLines = []) {
  const db = getDb();
  const linked = db
    .prepare('SELECT id, equipment_id, gps_tracker_id FROM equipment_units WHERE rental_id = ? ORDER BY id')
    .all(rentalId);
  if (linked.length === 0) return;

  const missingLeft = new Map();
  const damagedLeft = new Map();
  for (const line of assessedLines) {
    const eqId = line.item.equipment_id;
    missingLeft.set(eqId, (missingLeft.get(eqId) ?? 0) + line.missing);
    damagedLeft.set(eqId, (damagedLeft.get(eqId) ?? 0) + line.damaged);
  }

  const update = db.prepare(
    `UPDATE equipment_units
     SET status = ?, rental_id = NULL,
         gps_status = CASE WHEN gps_tracker_id IS NOT NULL THEN ? ELSE 'none' END,
         gps_last_location = CASE WHEN gps_tracker_id IS NOT NULL THEN ? ELSE gps_last_location END,
         gps_updated_at = CASE WHEN gps_tracker_id IS NOT NULL THEN ? ELSE gps_updated_at END,
         updated_at = datetime('now')
     WHERE id = ?`,
  );
  const now = new Date().toISOString();
  for (const unit of linked) {
    let nextStatus = 'available';
    if ((missingLeft.get(unit.equipment_id) ?? 0) > 0) {
      nextStatus = 'missing';
      missingLeft.set(unit.equipment_id, missingLeft.get(unit.equipment_id) - 1);
    } else if ((damagedLeft.get(unit.equipment_id) ?? 0) > 0) {
      nextStatus = 'maintenance';
      damagedLeft.set(unit.equipment_id, damagedLeft.get(unit.equipment_id) - 1);
    }
    const nextGpsStatus = nextStatus === 'missing' ? 'offline' : 'standby';
    const nextLoc = nextStatus === 'missing' ? 'Last ping: Unreturned (Check GPS)' : 'Shop Warehouse (Dagupan)';
    update.run(nextStatus, nextGpsStatus, nextLoc, now, unit.id);
  }
}
