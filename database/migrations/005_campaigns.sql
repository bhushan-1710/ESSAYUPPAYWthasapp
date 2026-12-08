-- Campaigns and frozen per-recipient message snapshots
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  template_id INTEGER REFERENCES templates(id) ON DELETE SET NULL,
  template_name TEXT NOT NULL,
  template_language TEXT NOT NULL,
  template_category TEXT NOT NULL,
  waba_id TEXT NOT NULL,
  sender_phone_number TEXT NOT NULL,
  audience_type TEXT NOT NULL CHECK (audience_type IN ('ALL', 'TAGS', 'PASTED')),
  audience_filter TEXT NOT NULL DEFAULT '{}',
  variable_mapping TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (
    status IN ('DRAFT', 'READY', 'SCHEDULED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED', 'FAILED')
  ),
  scheduled_at TEXT,
  estimated_recipient_count INTEGER NOT NULL DEFAULT 0,
  estimated_cost REAL,
  currency TEXT,
  cost_rate_per_message REAL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_campaigns_status ON campaigns (status);
CREATE INDEX IF NOT EXISTS idx_campaigns_scheduled_at ON campaigns (scheduled_at);

CREATE TABLE IF NOT EXISTS campaign_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  contact_id INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
  recipient_name_snapshot TEXT NOT NULL,
  recipient_phone_snapshot TEXT NOT NULL,
  rendered_variables TEXT NOT NULL DEFAULT '{}',
  rendered_message_snapshot TEXT NOT NULL,
  ycloud_message_id TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (
    status IN ('PENDING', 'QUEUED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'SKIPPED')
  ),
  error_code TEXT,
  error_message TEXT,
  queued_at TEXT,
  sent_at TEXT,
  delivered_at TEXT,
  read_at TEXT,
  failed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (campaign_id, recipient_phone_snapshot)
);

CREATE INDEX IF NOT EXISTS idx_campaign_messages_campaign_id ON campaign_messages (campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_messages_status ON campaign_messages (status);
