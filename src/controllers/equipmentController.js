import {
  countEquipment,
  countEquipmentRentals,
  createEquipment,
  deleteEquipment,
  findEquipmentById,
  listCategories,
  listEquipment,
  updateEquipment,
} from '../models/equipment.js';
import {
  createEquipmentUnit,
  deleteEquipmentUnit,
  findUnitById,
  listAllUnits,
  listUnitsByEquipment,
  summarizeAllUnits,
  updateEquipmentUnit,
} from '../models/equipmentUnits.js';
import { availabilityFor } from '../services/rentalService.js';
import { validateRentalPeriod } from '../services/availability.js';
import { isStaff } from '../middleware/auth.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { randomCode } from '../utils/codes.js';
import { paginationMeta, parsePagination } from '../utils/paginate.js';
import { requireId, requireInt, requireMoney, requireOneOf, requireString } from '../utils/validate.js';

function parseEquipment(body = {}, existing = {}) {
  const quantityTotal = requireInt(body.quantityTotal, 'Quantity on hand', { min: 0, max: 10000 });
  const quantityUnavailable = requireInt(body.quantityUnavailable ?? existing.quantity_unavailable ?? 0, 'Units out of service', {
    min: 0,
    max: 10000,
  });
  if (quantityUnavailable > quantityTotal) {
    throw badRequest('Units out of service cannot be more than the quantity on hand');
  }
  const sku = requireString(body.sku, 'SKU', { min: 2, max: 20 }).toUpperCase();
  if (!/^[A-Z0-9-]+$/.test(sku)) throw badRequest('SKU may only contain letters, numbers and dashes');
  return {
    sku,
    name: requireString(body.name, 'Name', { min: 2, max: 80 }),
    category: requireString(body.category, 'Category', { min: 2, max: 40 }),
    description: requireString(body.description, 'Description', { max: 300, optional: true }),
    dailyRate: requireMoney(body.dailyRate, 'Daily rate', { min: 0, max: 1_000_000 }),
    replacementCost: requireMoney(body.replacementCost, 'Replacement cost', { min: 0, max: 10_000_000 }),
    quantityTotal,
    quantityUnavailable,
    active: body.active === undefined ? true : Boolean(body.active),
  };
}

/** GET /api/equipment?q=&category=&includeInactive=1&page=&limit= */
export function list(req, res) {
  const includeInactive = isStaff(req.user) && req.query.includeInactive === '1';
  const filter = {
    q: req.query.q?.toString().trim() || undefined,
    category: req.query.category?.toString() || undefined,
    includeInactive,
  };
  const paging = parsePagination(req.query, { defaultLimit: 12 });
  const total = paging.enabled ? countEquipment(filter) : undefined;
  const pagination = paging.enabled ? paginationMeta({ page: paging.page, limit: paging.limit, total }) : undefined;
  const equipment = listEquipment({
    ...filter,
    ...(pagination && { limit: pagination.limit, offset: (pagination.page - 1) * pagination.limit }),
  });
  res.json(pagination ? { equipment, categories: listCategories(), pagination } : { equipment, categories: listCategories() });
}

/** GET /api/equipment/availability?start=YYYY-MM-DD&end=YYYY-MM-DD[&excludeRentalId=] */
export function availability(req, res) {
  const start = req.query.start?.toString();
  const end = req.query.end?.toString();
  try {
    validateRentalPeriod(start, end, { allowPast: true });
  } catch (error) {
    throw badRequest(error.message);
  }
  const excludeRentalId = req.query.excludeRentalId ? requireId(req.query.excludeRentalId, 'excludeRentalId') : null;
  const items = availabilityFor(listEquipment({ q: req.query.q?.toString().trim() || undefined }), start, end, excludeRentalId);
  res.json({ start, end, equipment: items });
}

export function getOne(req, res) {
  const item = findEquipmentById(requireId(req.params.id));
  if (!item || (!item.active && !isStaff(req.user))) throw notFound('Equipment not found');
  res.json({ equipment: item });
}

export function create(req, res) {
  const item = createEquipment(parseEquipment(req.body));
  res.status(201).json({ equipment: item });
}

export function update(req, res) {
  const id = requireId(req.params.id);
  const existing = findEquipmentById(id);
  if (!existing) throw notFound('Equipment not found');
  res.json({ equipment: updateEquipment(id, parseEquipment(req.body, existing)) });
}

/** DELETE /api/equipment/:id: only items that were never rented; otherwise deactivate them. */
export function remove(req, res) {
  const id = requireId(req.params.id);
  if (!findEquipmentById(id)) throw notFound('Equipment not found');
  if (countEquipmentRentals(id) > 0) {
    throw conflict('This item appears in past rentals. Mark it inactive instead of deleting it.');
  }
  deleteEquipment(id);
  res.status(204).end();
}

// Tracked physical units: unique identifiers, asset stickers, and mini GPS trackers

export function listUnits(req, res) {
  const status = req.query.status ? requireOneOf(req.query.status, ['available', 'rented', 'maintenance', 'missing'], 'status') : undefined;
  const filter = {
    q: req.query.q?.toString().trim() || undefined,
    gpsOnly: req.query.gpsOnly === '1',
    status,
  };
  const stats = summarizeAllUnits(filter);
  const paging = parsePagination(req.query, { defaultLimit: 15 });
  const pagination = paging.enabled ? paginationMeta({ page: paging.page, limit: paging.limit, total: stats.total }) : undefined;
  const units = listAllUnits({
    ...filter,
    ...(pagination && { limit: pagination.limit, offset: (pagination.page - 1) * pagination.limit }),
  });
  res.json(pagination ? { units, stats, pagination } : { units, stats });
}

export function listItemUnits(req, res) {
  const item = findEquipmentById(requireId(req.params.id));
  if (!item || (!item.active && !isStaff(req.user))) throw notFound('Equipment not found');
  res.json({ equipment: item, units: listUnitsByEquipment(item.id) });
}

export function createUnit(req, res) {
  const item = findEquipmentById(requireId(req.params.id));
  if (!item) throw notFound('Equipment not found');
  const unitCode = (requireString(req.body?.unitCode, 'Unique ID', { min: 3, max: 30, optional: true }) ?? randomCode('AST')).toUpperCase();
  const stickerCode = (requireString(req.body?.stickerCode, 'Sticker code', { min: 3, max: 30, optional: true }) ?? randomCode('STK')).toUpperCase();
  const gpsTrackerId = requireString(req.body?.gpsTrackerId, 'Mini GPS Tracker ID', { min: 3, max: 30, optional: true })?.toUpperCase() ?? null;
  const gpsLastLocation = requireString(req.body?.gpsLastLocation, 'GPS location', { max: 120, optional: true });
  const notes = requireString(req.body?.notes, 'Notes', { max: 200, optional: true });

  const unit = createEquipmentUnit({
    equipmentId: item.id,
    unitCode,
    stickerCode,
    gpsTrackerId,
    gpsLastLocation,
    notes,
  });
  res.status(201).json({ unit });
}

export function updateUnit(req, res) {
  const id = requireId(req.params.unitId);
  const existing = findUnitById(id);
  if (!existing) throw notFound('Asset unit not found');

  const patch = {};
  if (req.body?.unitCode !== undefined) patch.unitCode = requireString(req.body.unitCode, 'Unique ID', { min: 3, max: 30 }).toUpperCase();
  if (req.body?.stickerCode !== undefined) patch.stickerCode = requireString(req.body.stickerCode, 'Sticker code', { min: 3, max: 30 }).toUpperCase();
  if (req.body?.gpsTrackerId !== undefined) {
    const raw = requireString(req.body.gpsTrackerId, 'Mini GPS Tracker ID', { min: 3, max: 30, optional: true });
    patch.gpsTrackerId = raw ? raw.toUpperCase() : null;
  }
  if (req.body?.gpsStatus !== undefined) {
    patch.gpsStatus = requireOneOf(req.body.gpsStatus, ['none', 'standby', 'active', 'offline'], 'GPS status');
  }
  if (req.body?.gpsLastLocation !== undefined) {
    patch.gpsLastLocation = requireString(req.body.gpsLastLocation, 'GPS location', { max: 120, optional: true });
  }
  if (req.body?.gpsLat !== undefined && req.body.gpsLat !== '' && req.body.gpsLat !== null) {
    const lat = Number(req.body.gpsLat);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) throw badRequest('Latitude must be between -90 and 90');
    patch.gpsLat = Math.round(lat * 1e6) / 1e6;
  }
  if (req.body?.gpsLng !== undefined && req.body.gpsLng !== '' && req.body.gpsLng !== null) {
    const lng = Number(req.body.gpsLng);
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) throw badRequest('Longitude must be between -180 and 180');
    patch.gpsLng = Math.round(lng * 1e6) / 1e6;
  }
  if (req.body?.status !== undefined) {
    patch.status = requireOneOf(req.body.status, ['available', 'rented', 'maintenance', 'missing'], 'Unit status');
  }
  if (req.body?.notes !== undefined) patch.notes = requireString(req.body.notes, 'Notes', { max: 200, optional: true });

  res.json({ unit: updateEquipmentUnit(id, patch) });
}

export function removeUnit(req, res) {
  const id = requireId(req.params.unitId);
  const existing = findUnitById(id);
  if (!existing) throw notFound('Asset unit not found');
  if (existing.status === 'rented') throw conflict('This unit is currently rented out and cannot be removed');
  deleteEquipmentUnit(id);
  res.status(204).end();
}
