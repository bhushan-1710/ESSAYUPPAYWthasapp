-- Non-sensitive application settings (key/value JSON)
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- OS-encrypted credential blobs only (never plaintext)
CREATE TABLE IF NOT EXISTS secure_credentials (
  key TEXT PRIMARY KEY,
  encrypted_blob TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
