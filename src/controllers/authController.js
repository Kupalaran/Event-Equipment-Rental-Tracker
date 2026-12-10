import { config, RULES } from '../config.js';
import { createSessionToken, hashPassword, verifyPassword } from '../services/auth.js';
import { createSession, createUser, deleteSession, findUserByEmail, findUserById } from '../models/users.js';
import { SESSION_COOKIE } from '../middleware/auth.js';
import { conflict, unauthorized } from '../utils/httpError.js';
import { requireEmail, requirePassword, requirePhone, requireString } from '../utils/validate.js';

function startSession(res, userId) {
  const { token, tokenHash } = createSessionToken();
  const expires = new Date(Date.now() + RULES.SESSION_HOURS * 60 * 60 * 1000);
  createSession(userId, tokenHash, expires.toISOString());
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript in the page cannot read it
    sameSite: 'lax',
    secure: config.isProduction,
    expires,
    path: '/',
  });
}

/** POST /api/auth/register: customers sign themselves up. Staff/owner accounts are created by an owner. */
export async function register(req, res) {
  const name = requireString(req.body?.name, 'Name', { min: 2, max: 80 });
  const email = requireEmail(req.body?.email);
  const phone = requirePhone(req.body?.phone);
  const password = requirePassword(req.body?.password);

  if (findUserByEmail(email)) throw conflict('An account with that email already exists');
  const user = createUser({ name, email, phone, role: 'customer', passwordHash: await hashPassword(password) });
  startSession(res, user.id);
  res.status(201).json({ user });
}

/** POST /api/auth/login */
export async function login(req, res) {
  const email = requireEmail(req.body?.email);
  const password = requireString(req.body?.password, 'Password', { max: 128 });
  const account = findUserByEmail(email);
  // Same message for "no such user" and "wrong password" so emails cannot be guessed.
  if (!account || !(await verifyPassword(password, account.password_hash))) {
    throw unauthorized('Incorrect email or password');
  }
  startSession(res, account.id);
  res.json({ user: findUserById(account.id) });
}

/** POST /api/auth/logout */
export function logout(req, res) {
  if (req.sessionTokenHash) deleteSession(req.sessionTokenHash);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
}

/** GET /api/auth/me */
export function me(req, res) {
  res.json({ user: req.user });
}
