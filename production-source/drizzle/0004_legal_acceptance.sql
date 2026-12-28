CREATE TABLE IF NOT EXISTS legal_documents (
  kind TEXT NOT NULL,
  version TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  text TEXT NOT NULL CHECK (json_valid(text)),
  legal_entity TEXT,
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (kind, version)
);
CREATE TABLE IF NOT EXISTS legal_acceptances (
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  document_version TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  accepted_at TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, document_version)
);
CREATE INDEX IF NOT EXISTS legal_acceptances_user ON legal_acceptances (user_id, kind, accepted_at);
