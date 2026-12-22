import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/**
 * SQLite storage (Node's built-in node:sqlite, no native build step).
 * Every table is scoped by owner_phone so one deployment can serve many shops.
 * Money is stored in whole paisa (integers) to avoid floating-point drift.
 */
const SCHEMA = `
CREATE TABLE IF NOT EXISTS products (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_phone   TEXT NOT NULL,
  name          TEXT NOT NULL,          -- canonical key, e.g. "sugar"
  display_name  TEXT NOT NULL,          -- what we say back, e.g. "cheeni"
  unit          TEXT NOT NULL DEFAULT 'piece',
  stock_qty     REAL NOT NULL DEFAULT 0,
  sale_price    INTEGER,                -- paisa per unit (last known)
  avg_cost      INTEGER,                -- paisa per unit (weighted average)
  created_at    TEXT NOT NULL,
  UNIQUE(owner_phone, name)
);

CREATE TABLE IF NOT EXISTS parties (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_phone   TEXT NOT NULL,
  name          TEXT NOT NULL,          -- lower-case key
  display_name  TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN ('customer','supplier')),
  balance       INTEGER NOT NULL DEFAULT 0, -- paisa: customer owes us / we owe supplier
  UNIQUE(owner_phone, name, kind)
);

CREATE TABLE IF NOT EXISTS transactions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_phone   TEXT NOT NULL,
  kind          TEXT NOT NULL CHECK (kind IN
                  ('sale','purchase','expense','payment_in','payment_out','stock_adjust')),
  product_id    INTEGER REFERENCES products(id),
  party_id      INTEGER REFERENCES parties(id),
  quantity      REAL,
  unit_price    INTEGER,                -- paisa
  unit_cost     INTEGER,                -- paisa, cost snapshot for profit on sales
  amount        INTEGER NOT NULL DEFAULT 0, -- paisa
  payment_mode  TEXT NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash','credit')),
  category      TEXT,
  raw_text      TEXT,                   -- what the owner said (audit trail)
  business_date TEXT NOT NULL,          -- YYYY-MM-DD in the shop's time zone
  created_at    TEXT NOT NULL,
  voided        INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_tx_owner_date ON transactions(owner_phone, business_date);

CREATE TABLE IF NOT EXISTS conversation_state (
  owner_phone   TEXT PRIMARY KEY,
  pending_json  TEXT,                   -- partially understood intent awaiting clarification
  language      TEXT,
  updated_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS processed_messages (
  message_id    TEXT PRIMARY KEY,       -- WhatsApp retries webhooks; dedupe by id
  received_at   TEXT NOT NULL
);
`;

export type DB = DatabaseSync;

export function openDatabase(file: string): DB {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA);
  return db;
}

/** Run fn inside a transaction; roll back on any error. */
export function inTransaction<T>(db: DB, fn: () => T): T {
  db.exec("BEGIN");
  try {
    const result = fn();
    db.exec("COMMIT");
    return result;
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}
