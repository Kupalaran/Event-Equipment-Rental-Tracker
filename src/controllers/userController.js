import { hashPassword } from '../services/auth.js';
import {
  countUserRentals,
  createUser,
  deleteUser,
  findUserByEmail,
  findUserById,
  listUsers,
  updateUser,
} from '../models/users.js';
import { conflict, forbidden, notFound } from '../utils/httpError.js';
import {
  requireEmail,
  requireId,
  requireOneOf,
  requirePassword,
  requirePhone,
  requireString,
} from '../utils/validate.js';

const ROLES = ['owner', 'staff', 'customer'];

/** GET /api/users: owners see everyone; staff see customers only (for bookings at the counter). */
export function list(req, res) {
  const role = req.user.role === 'staff' ? 'customer' : req.query.role || undefined;
  if (role) requireOneOf(role, ROLES, 'role');
  res.json({ users: listUsers({ role, q: req.query.q?.toString().trim() || undefined }) });
}

export function getOne(req, res) {
  const user = findUserById(requireId(req.params.id));
  if (!user) throw notFound('User not found');
  if (req.user.role === 'staff' && user.role !== 'customer') throw forbidden();
  res.json({ user });
}

/** POST /api/users: owner creates any role; staff can register walk-in customers. */
export async function create(req, res) {
  const name = requireString(req.body?.name, 'Name', { min: 2, max: 80 });
  const email = requireEmail(req.body?.email);
  const phone = requirePhone(req.body?.phone);
  const role = requireOneOf(req.body?.role ?? 'customer', ROLES, 'role');
  const password = requirePassword(req.body?.password);
  if (req.user.role === 'staff' && role !== 'customer') throw forbidden('Staff can only create customer accounts');
  if (findUserByEmail(email)) throw conflict('An account with that email already exists');

  const user = createUser({ name, email, phone, role, passwordHash: await hashPassword(password) });
  res.status(201).json({ user });
}

/** PUT /api/users/:id: owner only. Password is optional (blank keeps the old one). */
export async function update(req, res) {
  const id = requireId(req.params.id);
  const existing = findUserById(id);
  if (!existing) throw notFound('User not found');

  const name = requireString(req.body?.name, 'Name', { min: 2, max: 80 });
  const email = requireEmail(req.body?.email);
  const phone = requirePhone(req.body?.phone);
  const role = requireOneOf(req.body?.role ?? existing.role, ROLES, 'role');
  const password = req.body?.password ? requirePassword(req.body.password) : null;

  if (id === req.user.id && role !== 'owner') throw conflict('You cannot remove your own owner role');
  const sameEmail = findUserByEmail(email);
  if (sameEmail && sameEmail.id !== id) throw conflict('An account with that email already exists');

  const user = updateUser(id, { name, email, phone, role, passwordHash: password ? await hashPassword(password) : null });
  res.json({ user });
}

/** DELETE /api/users/:id: owner only; customers with rental history are kept for the records. */
export function remove(req, res) {
  const id = requireId(req.params.id);
  if (!findUserById(id)) throw notFound('User not found');
  if (id === req.user.id) throw conflict('You cannot delete your own account');
  if (countUserRentals(id) > 0) throw conflict('This customer has rental history and cannot be deleted');
  deleteUser(id);
  res.status(204).end();
}
