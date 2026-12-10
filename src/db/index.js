import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

// SQLite through Node's built-in node:sqlite module (Node 22.13+): no native build step.
// Queries are synchronous, but they run against a local file and finish in microseconds,
// so they do not noticeably block the event loop. Slow work (HTTP calls, password hashing,
// file writes) is done asynchronously elsewhere.

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT    NOT NULL,
  email         TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  phone         TEXT,
  role          TEXT    NOT NULL CHECK (role IN ('owner', 'staff', 'customer')),
  password_hash TEXT    NOT NULL,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS equipment (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  sku                  TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name                 TEXT    NOT NULL,
  category             TEXT    NOT NULL,
  description          TEXT,
  daily_rate           REAL    NOT NULL CHECK (daily_rate >= 0),
  replacement_cost     REAL    NOT NULL CHECK (replacement_cost >= 0),
  quantity_total       INTEGER NOT NULL CHECK (quantity_total >= 0),
  quantity_unavailable INTEGER NOT NULL DEFAULT 0 CHECK (quantity_unavailable >= 0),
  active               INTEGER NOT NULL DEFAULT 1,
  created_at           TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at           TEXT    NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS rentals (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  code              TEXT    NOT NULL UNIQUE,
  customer_id       INTEGER NOT NULL REFERENCES users(id),
  event_name        TEXT    NOT NULL,
  venue             TEXT    NOT NULL,
  start_date        TEXT    NOT NULL,
  end_date          TEXT    NOT NULL,
  status            TEXT    NOT NULL DEFAULT 'reserved'
                    CHECK (status IN ('reserved', 'released', 'returned', 'cancelled')),
  days              INTEGER NOT NULL,
  subtotal          REAL    NOT NULL,
  holiday_days      INTEGER NOT NULL DEFAULT 0,
  holiday_surcharge REAL    NOT NULL DEFAULT 0,
  total             REAL    NOT NULL,
  deposit_required  REAL    NOT NULL,
  damage_total      REAL    NOT NULL DEFAULT 0,
  notes             TEXT,
  created_by        INTEGER REFERENCES users(id),
  released_at       TEXT,
  returned_at       TEXT,
  created_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  updated_at        TEXT    NOT NULL DEFAULT (datetime('now')),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_rentals_dates ON rentals(start_date, end_date);
CREATE INDEX IF NOT EXISTS idx_rentals_customer ON rentals(customer_id);

CREATE TABLE IF NOT EXISTS rental_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  rental_id    INTEGER NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  quantity     INTEGER NOT NULL CHECK (quantity > 0),
  daily_rate   REAL    NOT NULL,
  line_total   REAL    NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_equipment ON rental_items(equipment_id);

CREATE TABLE IF NOT EXISTS payments (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  rental_id           INTEGER NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  kind                TEXT    NOT NULL CHECK (kind IN ('deposit', 'balance', 'damage', 'refund')),
  method              TEXT    NOT NULL CHECK (method IN ('cash', 'gcash', 'bank', 'xendit', 'simulated')),
  amount              REAL    NOT NULL CHECK (amount > 0),
  reference           TEXT    NOT NULL UNIQUE,
  status              TEXT    NOT NULL DEFAULT 'paid' CHECK (status IN ('pending', 'paid', 'failed', 'expired')),
  provider_invoice_id TEXT,
  checkout_url        TEXT,
  received_by         INTEGER REFERENCES users(id),
  created_at          TEXT    NOT NULL DEFAULT (datetime('now')),
  paid_at             TEXT
);
CREATE INDEX IF NOT EXISTS idx_payments_rental ON payments(rental_id);

CREATE TABLE IF NOT EXISTS return_checks (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  rental_id      INTEGER NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  rental_item_id INTEGER NOT NULL REFERENCES rental_items(id) ON DELETE CASCADE,
  equipment_id   INTEGER NOT NULL REFERENCES equipment(id),
  quantity_out   INTEGER NOT NULL,
  returned_good  INTEGER NOT NULL,
  damaged        INTEGER NOT NULL,
  missing        INTEGER NOT NULL,
  damage_charge  REAL    NOT NULL,
  notes          TEXT,
  checked_by     INTEGER REFERENCES users(id),
  created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
);
`;

let db = null;

/** Opens (or reuses) the database and creates the tables. Pass ':memory:' in tests. */
export function initDb(file = config.dbFile) {
  if (db) return db;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

export function getDb() {
  return db ?? initDb();
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

/** Runs fn inside BEGIN/COMMIT; rolls back if fn throws so no half-saved rental is left behind. */
export function transaction(fn) {
  const database = getDb();
  database.exec('BEGIN');
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (error) {
    database.exec('ROLLBACK');
    throw error;
  }
}

export const isEmpty = () => getDb().prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
