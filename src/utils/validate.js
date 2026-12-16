import { badRequest } from './httpError.js';
import { isISODate } from './dates.js';

// Small validators used by every POST/PUT. Each returns the cleaned value or throws a 400.

export function requireString(value, field, { min = 1, max = 200, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    throw badRequest(`${field} is required`);
  }
  if (typeof value !== 'string') throw badRequest(`${field} must be text`);
  const trimmed = value.trim();
  if (trimmed.length < min) {
    if (optional && trimmed.length === 0) return null;
    throw badRequest(`${field} must be at least ${min} characters`);
  }
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed;
}

export function requireInt(value, field, { min = 0, max = Number.MAX_SAFE_INTEGER, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    throw badRequest(`${field} is required`);
  }
  const number = typeof value === 'string' ? Number(value) : value;
  if (!Number.isInteger(number)) throw badRequest(`${field} must be a whole number`);
  if (number < min) throw badRequest(`${field} must be at least ${min}`);
  if (number > max) throw badRequest(`${field} must be at most ${max}`);
  return number;
}

export function requireMoney(value, field, { min = 0, max = 10_000_000, optional = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (optional) return null;
    throw badRequest(`${field} is required`);
  }
  const number = typeof value === 'string' ? Number(value) : value;
  if (typeof number !== 'number' || !Number.isFinite(number)) throw badRequest(`${field} must be a number`);
  if (number < min) throw badRequest(`${field} must be at least ${min}`);
  if (number > max) throw badRequest(`${field} must be at most ${max}`);
  if (Math.abs(number * 100 - Math.round(number * 100)) > 1e-6) {
    throw badRequest(`${field} can have at most 2 decimal places`);
  }
  return Math.round(number * 100) / 100;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function requireEmail(value, field = 'Email') {
  const email = requireString(value, field, { max: 120 }).toLowerCase();
  if (!EMAIL.test(email)) throw badRequest(`${field} must be a valid email address`);
  return email;
}

export function requirePhone(value, field = 'Phone', { optional = true } = {}) {
  const phone = requireString(value, field, { min: 7, max: 20, optional });
  if (phone === null) return null;
  if (!/^[0-9+\-\s()]+$/.test(phone)) throw badRequest(`${field} may only contain digits, spaces, +, - and ()`);
  return phone;
}

export function requireDate(value, field) {
  if (!isISODate(value)) throw badRequest(`${field} must be a valid date (YYYY-MM-DD)`);
  return value;
}

export function requireOneOf(value, allowed, field) {
  if (!allowed.includes(value)) throw badRequest(`${field} must be one of: ${allowed.join(', ')}`);
  return value;
}

export function requirePassword(value) {
  const password = typeof value === 'string' ? value : '';
  if (password.length < 8) throw badRequest('Password must be at least 8 characters');
  if (password.length > 128) throw badRequest('Password must be at most 128 characters');
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw badRequest('Password must contain at least one letter and one number');
  }
  return password;
}

export function requireId(value, field = 'id') {
  return requireInt(value, field, { min: 1 });
}

export function requireAccepted(value, message = 'You must agree to continue') {
  if (value === true || value === 'true' || value === '1' || value === 'on') return true;
  throw badRequest(message);
}
