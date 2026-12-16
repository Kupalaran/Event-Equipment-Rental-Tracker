import { getDb } from '../db/index.js';

const PUBLIC_COLUMNS = 'id, user_code, name, email, phone, id_type, id_number, terms_accepted_at, role, created_at';

export const findUserByEmail = (email) =>
  getDb().prepare('SELECT * FROM users WHERE email = ?').get(email);

export const findUserById = (id) =>
  getDb().prepare(`SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ?`).get(id);

export function listUsers({ role, q, limit = 200, offset = 0 } = {}) {
  const where = [];
  const params = [];
  if (role) {
    where.push('role = ?');
    params.push(role);
  }
  if (q) {
    where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR user_code LIKE ? OR id_number LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const sql = `SELECT ${PUBLIC_COLUMNS},
      (SELECT COUNT(*) FROM rentals r WHERE r.customer_id = users.id) AS rental_count
    FROM users ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY role, name LIMIT ? OFFSET ?`;
  return getDb().prepare(sql).all(...params, limit, offset);
}

export function countUsers({ role, q } = {}) {
  const where = [];
  const params = [];
  if (role) {
    where.push('role = ?');
    params.push(role);
  }
  if (q) {
    where.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR user_code LIKE ? OR id_number LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  return getDb().prepare(`SELECT COUNT(*) AS n FROM users ${where.length ? `WHERE ${where.join(' AND ')}` : ''}`).get(...params).n;
}

export function createUser({ userCode, name, email, phone, idType, idNumber, termsAcceptedAt, role, passwordHash }) {
  const db = getDb();
  const result = db
    .prepare(
      `INSERT INTO users (user_code, name, email, phone, id_type, id_number, terms_accepted_at, role, password_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(userCode ?? null, name, email, phone ?? null, idType ?? null, idNumber ?? null, termsAcceptedAt ?? null, role, passwordHash);
  const id = Number(result.lastInsertRowid);
  if (!userCode) {
    db.prepare('UPDATE users SET user_code = ? WHERE id = ?').run(`USR-${String(id).padStart(4, '0')}`, id);
  }
  return findUserById(id);
}

export function updateUser(id, { name, email, phone, idType, idNumber, role, passwordHash }) {
  getDb()
    .prepare(
      `UPDATE users SET name = ?, email = ?, phone = ?, id_type = COALESCE(?, id_type), id_number = COALESCE(?, id_number), role = ?,
         password_hash = COALESCE(?, password_hash) WHERE id = ?`,
    )
    .run(name, email, phone ?? null, idType ?? null, idNumber ?? null, role, passwordHash ?? null, id);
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
      `SELECT u.id, u.user_code, u.name, u.email, u.phone, u.id_type, u.id_number, u.terms_accepted_at, u.role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
    )
    .get(tokenHash, new Date().toISOString());
}

export const deleteSession = (tokenHash) =>
  getDb().prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);

export const deleteExpiredSessions = () =>
  getDb().prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString()).changes;
