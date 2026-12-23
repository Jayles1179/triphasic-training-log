CREATE TABLE IF NOT EXISTS risk_ack_documents (
  version TEXT PRIMARY KEY NOT NULL,
  content_sha256 TEXT NOT NULL,
  text TEXT NOT NULL CHECK (json_valid(text)),
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS risk_acknowledgments (
  user_id TEXT NOT NULL,
  document_version TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, document_version)
);
CREATE INDEX IF NOT EXISTS risk_acknowledgments_user ON risk_acknowledgments (user_id, accepted_at);
