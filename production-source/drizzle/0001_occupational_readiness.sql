-- Additive only. The authenticated readiness endpoint initializes this schema on first use.
CREATE TABLE IF NOT EXISTS readiness_profiles (
 user_id TEXT PRIMARY KEY NOT NULL,
 job_tier INTEGER CHECK(job_tier IN (1,2,3)),
 sleep_target_hrs REAL NOT NULL DEFAULT 8 CHECK(sleep_target_hrs>0),
 updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS daily_readiness_checkins (
 user_id TEXT NOT NULL, checkin_id TEXT NOT NULL, local_date TEXT NOT NULL,
 inputs TEXT NOT NULL CHECK(json_valid(inputs)), created_at TEXT NOT NULL,
 PRIMARY KEY(user_id,checkin_id)
);
CREATE INDEX IF NOT EXISTS readiness_checkins_by_day ON daily_readiness_checkins(user_id,local_date);
CREATE TABLE IF NOT EXISTS daily_readiness_results (
 user_id TEXT NOT NULL, checkin_id TEXT NOT NULL, config_version TEXT NOT NULL,
 result TEXT NOT NULL CHECK(json_valid(result)), total REAL NOT NULL CHECK(total BETWEEN 0 AND 100),
 tier INTEGER NOT NULL CHECK(tier BETWEEN 1 AND 4), created_at TEXT NOT NULL,
 PRIMARY KEY(user_id,checkin_id,config_version),
 FOREIGN KEY(user_id,checkin_id) REFERENCES daily_readiness_checkins(user_id,checkin_id)
);
CREATE TABLE IF NOT EXISTS readiness_biometrics (
 user_id TEXT NOT NULL, local_date TEXT NOT NULL, source TEXT NOT NULL,
 hrv_type TEXT NOT NULL CHECK(hrv_type IN ('SDNN','RMSSD')),
 hrv REAL, rhr REAL, sleep_hours REAL, sleep_efficiency REAL, non_gym_steps INTEGER,
 PRIMARY KEY(user_id,local_date,source,hrv_type)
);
