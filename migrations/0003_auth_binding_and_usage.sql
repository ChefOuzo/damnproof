ALTER TABLE installations ADD COLUMN updated_at TEXT;
ALTER TABLE usage_counters ADD COLUMN created_at TEXT;
ALTER TABLE usage_counters ADD COLUMN updated_at TEXT;
ALTER TABLE repositories ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_installations_github_active
  ON installations (github_installation_id, uninstalled_at);
