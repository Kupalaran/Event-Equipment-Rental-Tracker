import { hashToken } from '../services/auth.js';
import { findSessionUser } from '../models/users.js';
import { forbidden, unauthorized } from '../utils/httpError.js';

export const SESSION_COOKIE = 'eert_session';

/** Reads cookies from the Cookie header with plain string methods (no extra package needed). */
export function parseCookies(header = '') {
  return Object.fromEntries(
    header
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.includes('='))
      .map((part) => {
        const index = part.indexOf('=');
        return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))];
      }),
  );
}

/** Attaches req.user when a valid session cookie is present. Never blocks the request. */
export function attachUser(req, res, next) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (token) {
    const user = findSessionUser(hashToken(token));
    if (user) {
      req.user = user;
      req.sessionTokenHash = hashToken(token);
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(unauthorized());
  next();
}

/** Role check, e.g. requireRole('owner', 'staff'). */
export const requireRole =
  (...roles) =>
  (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };

export const isStaff = (user) => user?.role === 'owner' || user?.role === 'staff';
