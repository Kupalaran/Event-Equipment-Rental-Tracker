import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Project root, computed from this file's location (works no matter where `npm start` is run from).
export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Settings are read from process.env every time they are accessed (getters),
 * so tests can change an environment variable before creating the app.
 */
export const config = {
  get port() {
    return Number(process.env.PORT) || 3000;
  },
  get env() {
    return process.env.NODE_ENV || 'development';
  },
  get isProduction() {
    return this.env === 'production';
  },
  get isTest() {
    return this.env === 'test';
  },
  get appUrl() {
    return (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${this.port}`).replace(/\/+$/, '');
  },
  get dbFile() {
    return process.env.DB_FILE || path.join(ROOT_DIR, 'data', 'rental.db');
  },
  get logDir() {
    return process.env.LOG_DIR || path.join(ROOT_DIR, 'logs');
  },
  get exportDir() {
    return path.join(ROOT_DIR, 'exports');
  },
  get holidayApiUrl() {
    return (process.env.HOLIDAY_API_URL || 'https://date.nager.at/api/v3').replace(/\/+$/, '');
  },
  get xenditSecretKey() {
    return process.env.XENDIT_SECRET_KEY || '';
  },
  get xenditCallbackToken() {
    return process.env.XENDIT_CALLBACK_TOKEN || '';
  },
  get paymentSimulator() {
    return process.env.PAYMENT_SIMULATOR !== 'false';
  },
  get resendApiKey() {
    return process.env.RESEND_API_KEY || '';
  },
  get emailFrom() {
    return process.env.EMAIL_FROM || 'Rental Desk <onboarding@resend.dev>';
  },
};

// Business rules in one place so the owner's policy is easy to find and explain.
export const RULES = Object.freeze({
  DEPOSIT_RATE: 0.3, // 30% of the rental total must be paid before equipment is released
  HOLIDAY_SURCHARGE_RATE: 0.1, // +10% on every rental day that is a PH public holiday
  DAMAGE_FEE_RATE: 0.25, // damaged unit = 25% of replacement cost (repair fee)
  LATE_PENALTY_PER_DAY: 100, // PHP 100 penalty for every day past the return date
  MAX_RENTAL_DAYS: 30,
  MAX_ADVANCE_DAYS: 365,
  SESSION_HOURS: 12,
});

export const VALID_ID_TYPES = Object.freeze([
  'PhilSys National ID',
  "Driver's License",
  'Passport',
  'UMID',
  'Postal ID',
  'Student ID',
  "Voter's ID",
]);
