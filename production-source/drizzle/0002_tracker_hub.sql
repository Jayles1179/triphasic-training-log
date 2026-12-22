-- Tracker hub. Additive only; worker/connected.mjs runs this once on first use.
-- tracker_webhook_events is created LAST on purpose: its presence means every
-- statement above it (and the Phase 1 backfill) has finished. A later schema
-- change needs its own migration file and its own marker.
CREATE TABLE IF NOT EXISTS connected_sources (
 user_id TEXT NOT NULL, source TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL, PRIMARY KEY (user_id, source)
);
CREATE TABLE IF NOT EXISTS external_workouts (
 user_id TEXT NOT NULL,
 source TEXT NOT NULL CHECK (source IN ('apple_health','health_connect','strava','file_import','manual')),
 external_id TEXT NOT NULL,
 dedupe_key TEXT NOT NULL,
 origin_app TEXT,
 sport TEXT NOT NULL,
 workout_date TEXT NOT NULL,
 started_at TEXT,
 duration_s INTEGER NOT NULL CHECK (duration_s > 0),
 distance_m REAL, calories INTEGER, avg_hr INTEGER, max_hr INTEGER,
 is_ai_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_ai_restricted IN (0,1)),
 retention_expires_at TEXT,
 imported_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 PRIMARY KEY (user_id, source, external_id),
 -- Strava rows can never be stored without the AI restriction and an expiry.
 CHECK (source <> 'strava' OR (is_ai_restricted = 1 AND retention_expires_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS external_workouts_day ON external_workouts (user_id, workout_date);
CREATE INDEX IF NOT EXISTS external_workouts_expiry ON external_workouts (retention_expires_at) WHERE retention_expires_at IS NOT NULL;
CREATE TABLE IF NOT EXISTS tracker_connections (
 user_id TEXT NOT NULL,
 source TEXT NOT NULL CHECK (source IN ('apple_health','health_connect','strava','file_import','manual')),
 status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none','connected','revoking')),
 priority INTEGER,
 external_athlete_id TEXT, scope TEXT,
 access_token_enc TEXT, refresh_token_enc TEXT, token_expires_at INTEGER,
 connected_at TEXT, last_sync_at TEXT, updated_at TEXT NOT NULL,
 PRIMARY KEY (user_id, source)
);
CREATE UNIQUE INDEX IF NOT EXISTS tracker_connections_athlete ON tracker_connections (source, external_athlete_id) WHERE external_athlete_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS tracker_webhook_events (
 source TEXT NOT NULL, athlete_ref TEXT NOT NULL, object_type TEXT NOT NULL, object_id TEXT NOT NULL,
 aspect TEXT NOT NULL, event_time INTEGER NOT NULL, received_at TEXT NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, outcome TEXT,
 PRIMARY KEY (source, athlete_ref, object_type, object_id, aspect, event_time)
);
