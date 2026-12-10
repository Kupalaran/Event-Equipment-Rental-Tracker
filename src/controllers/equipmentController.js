import {
  countEquipmentRentals,
  createEquipment,
  deleteEquipment,
  findEquipmentById,
  listCategories,
  listEquipment,
  updateEquipment,
} from '../models/equipment.js';
import { availabilityFor } from '../services/rentalService.js';
import { validateRentalPeriod } from '../services/availability.js';
import { isStaff } from '../middleware/auth.js';
import { badRequest, conflict, notFound } from '../utils/httpError.js';
import { requireId, requireInt, requireMoney, requireString } from '../utils/validate.js';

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

/** GET /api/equipment?q=&category=&includeInactive=1 */
export function list(req, res) {
  const includeInactive = isStaff(req.user) && req.query.includeInactive === '1';
  const equipment = listEquipment({
    q: req.query.q?.toString().trim() || undefined,
    category: req.query.category?.toString() || undefined,
    includeInactive,
  });
  res.json({ equipment, categories: listCategories() });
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
