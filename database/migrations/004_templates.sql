-- WhatsApp message templates local cache & metadata
CREATE TABLE IF NOT EXISTS templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  official_template_id TEXT,
  waba_id TEXT NOT NULL,
  name TEXT NOT NULL,
  language TEXT NOT NULL,
  category TEXT NOT NULL,
  sub_category TEXT,
  components TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'PENDING',
  quality_rating TEXT,
  rejection_reason TEXT,
  previous_category TEXT,
  message_send_ttl_seconds INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_synced_at TEXT,
  UNIQUE (waba_id, name, language)
);

CREATE INDEX IF NOT EXISTS idx_templates_waba_id ON templates (waba_id);
CREATE INDEX IF NOT EXISTS idx_templates_name ON templates (name);
CREATE INDEX IF NOT EXISTS idx_templates_language ON templates (language);
CREATE INDEX IF NOT EXISTS idx_templates_status ON templates (status);
CREATE INDEX IF NOT EXISTS idx_templates_category ON templates (category);
