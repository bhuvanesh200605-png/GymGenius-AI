import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

/**
 * SQLite schema. Each entry is applied once, in order, tracked by PRAGMA user_version.
 * Written to be forward-only so existing installs upgrade safely.
 */
const MIGRATIONS = [
  `
  CREATE TABLE users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'member',
    created_at    TEXT NOT NULL,
    updated_at    TEXT NOT NULL
  );

  CREATE TABLE profiles (
    user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    name            TEXT,
    sex             TEXT,
    age             INTEGER,
    height_cm       REAL,
    weight_kg       REAL,
    target_weight_kg REAL,
    body_fat_pct    REAL,
    goal            TEXT,
    activity_level  TEXT,
    experience      TEXT,
    days_per_week   INTEGER,
    session_minutes INTEGER,
    equipment       TEXT NOT NULL DEFAULT '[]',
    injuries        TEXT NOT NULL DEFAULT '[]',
    diet_style      TEXT NOT NULL DEFAULT 'omnivore',
    allergies       TEXT NOT NULL DEFAULT '[]',
    dislikes        TEXT NOT NULL DEFAULT '[]',
    units           TEXT NOT NULL DEFAULT 'metric',
    timezone        TEXT NOT NULL DEFAULT 'UTC',
    onboarded       INTEGER NOT NULL DEFAULT 0,
    updated_at      TEXT
  );

  CREATE TABLE sessions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX idx_sessions_user ON sessions(user_id);

  CREATE TABLE programs (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    goal          TEXT NOT NULL,
    weeks         INTEGER NOT NULL,
    days_per_week INTEGER NOT NULL,
    split         TEXT NOT NULL,
    plan          TEXT NOT NULL,
    active        INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL
  );
  CREATE INDEX idx_programs_user ON programs(user_id, active);

  CREATE TABLE workouts (
    id             TEXT PRIMARY KEY,
    user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    program_id     TEXT REFERENCES programs(id) ON DELETE SET NULL,
    week           INTEGER NOT NULL DEFAULT 1,
    day_index      INTEGER NOT NULL DEFAULT 0,
    name           TEXT NOT NULL,
    focus          TEXT,
    status         TEXT NOT NULL DEFAULT 'planned',
    scheduled_date TEXT,
    started_at     TEXT,
    completed_at   TEXT,
    duration_min   INTEGER,
    readiness      REAL,
    notes          TEXT
  );
  CREATE INDEX idx_workouts_user_date ON workouts(user_id, scheduled_date);

  CREATE TABLE sets (
    id            TEXT PRIMARY KEY,
    workout_id    TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    exercise_id   TEXT NOT NULL,
    exercise_name TEXT NOT NULL,
    set_index     INTEGER NOT NULL,
    weight_kg     REAL NOT NULL DEFAULT 0,
    reps          INTEGER NOT NULL DEFAULT 0,
    rpe           REAL,
    is_warmup     INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL
  );
  CREATE INDEX idx_sets_user_exercise ON sets(user_id, exercise_id);
  CREATE INDEX idx_sets_workout ON sets(workout_id);

  CREATE TABLE weight_logs (
    id           TEXT PRIMARY KEY,
    user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date         TEXT NOT NULL,
    weight_kg    REAL NOT NULL,
    body_fat_pct REAL,
    note         TEXT,
    created_at   TEXT NOT NULL,
    UNIQUE(user_id, date)
  );

  CREATE TABLE measurements (
    id        TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date      TEXT NOT NULL,
    waist_cm  REAL,
    chest_cm  REAL,
    arm_cm    REAL,
    thigh_cm  REAL,
    hips_cm   REAL,
    created_at TEXT NOT NULL,
    UNIQUE(user_id, date)
  );

  CREATE TABLE food_logs (
    id        TEXT PRIMARY KEY,
    user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date      TEXT NOT NULL,
    meal      TEXT NOT NULL,
    food_id   TEXT NOT NULL,
    name      TEXT NOT NULL,
    grams     REAL NOT NULL,
    kcal      REAL NOT NULL,
    protein_g REAL NOT NULL,
    carbs_g   REAL NOT NULL,
    fat_g     REAL NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_food_logs_user_date ON food_logs(user_id, date);

  CREATE TABLE meal_plans (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date       TEXT NOT NULL,
    target     TEXT NOT NULL,
    plan       TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_meal_plans_user ON meal_plans(user_id, date);

  CREATE TABLE checkins (
    id              TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date            TEXT NOT NULL,
    sleep_hours     REAL NOT NULL,
    soreness        REAL NOT NULL,
    stress          REAL NOT NULL,
    energy          REAL NOT NULL,
    resting_hr      REAL,
    readiness       REAL NOT NULL,
    load_adjustment REAL NOT NULL,
    created_at      TEXT NOT NULL,
    UNIQUE(user_id, date)
  );

  CREATE TABLE chat_messages (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    content    TEXT NOT NULL,
    intent     TEXT,
    confidence REAL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_chat_user ON chat_messages(user_id, created_at);

  CREATE TABLE form_sessions (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    exercise   TEXT NOT NULL,
    score      REAL NOT NULL,
    reps       INTEGER NOT NULL,
    issues     TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );

  CREATE TABLE events (
    id         TEXT PRIMARY KEY,
    user_id    TEXT,
    type       TEXT NOT NULL,
    payload    TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
  );
  CREATE INDEX idx_events_type ON events(type, created_at);
  `,
];

export function openDb({ file = path.join(config.dataDir, 'gymgenius.db'), memory = false } = {}) {
  if (!memory) fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(memory ? ':memory:' : file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (!memory) {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

export function migrate(db) {
  const row = db.prepare('PRAGMA user_version').get();
  let version = Number(row.user_version || 0);
  for (let i = version; i < MIGRATIONS.length; i += 1) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
  return MIGRATIONS.length;
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
