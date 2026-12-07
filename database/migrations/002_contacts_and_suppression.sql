-- Contacts and independent suppression tables
CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  tags TEXT NOT NULL DEFAULT '[]',
  opted_out INTEGER NOT NULL DEFAULT 0 CHECK (opted_out IN (0, 1)),
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_contacts_name ON contacts (name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_contacts_opted_out ON contacts (opted_out);

-- Independent suppression list: survives contact deletion and re-import
CREATE TABLE IF NOT EXISTS suppression (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  reason TEXT NOT NULL DEFAULT 'opt_out',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Audit log for explicit resubscription confirmations
CREATE TABLE IF NOT EXISTS resubscription_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  reason TEXT NOT NULL,
  confirmed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
