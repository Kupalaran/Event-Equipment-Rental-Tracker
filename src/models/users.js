import { getDb } from '../db/index.js';

const PUBLIC_COLUMNS = 'id, name, email, phone, role, created_at';

export const findUserByEmail = (email) =>
  getDb().prepare('SELECT * FROM users WHERE email = ?').get(email);

export const findUserById = (id) =>
  getDb().prepare(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`).get(id);

export function listUsers({ role, q, limit = 200 } = {}) {
  const where = [];
  const params = [];
  if (role) {
    where.push('role = ?');
    params.push(role);
  }
  if (q) {
    where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const sql = `SELECT ${PUBLIC_COLUMNS},
      (SELECT COUNT(*) FROM rentals r WHERE r.customer_id = users.id) AS rental_count
    FROM users ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY role, name LIMIT ?`;
  return getDb().prepare(sql).all(...params, limit);
}

export function createUser({ name, email, phone, role, passwordHash }) {
  const result = getDb()
    .prepare('INSERT INTO users (name, email, phone, role, password_hash) VALUES (?, ?, ?, ?, ?)')
    .run(name, email, phone ?? null, role, passwordHash);
  return findUserById(Number(result.lastInsertRowid));
}

export function updateUser(id, { name, email, phone, role, passwordHash }) {
  getDb()
    .prepare(
      `UPDATE users SET name = ?, email = ?, phone = ?, role = ?,
         password_hash = COALESCE(?, password_hash) WHERE id = ?`,
    )
    .run(name, email, phone ?? null, role, passwordHash ?? null, id);
  return findUserById(id);
}

export const deleteUser = (id) => getDb().prepare('DELETE FROM users WHERE id = ?').run(id).changes;

export const countUserRentals = (id) =>
  getDb().prepare('SELECT COUNT(*) AS n FROM rentals WHERE customer_id = ?').get(id).n;

export const countUsersByRole = () =>
  getDb().prepare('SELECT role, COUNT(*) AS count FROM users GROUP BY role').all();

// Sessions ------------------------------------------------------------------

export function createSession(userId, tokenHash, expiresAt) {
  getDb()
    .prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash, userId, expiresAt);
}

export function findSessionUser(tokenHash) {
  return getDb()
    .prepare(
      `SELECT u.id, u.name, u.email, u.phone, u.role FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(tokenHash, new Date().toISOString());
}

export const deleteSession = (tokenHash) =>
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);

export const deleteExpiredSessions = () =>
  getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString()).changes;
