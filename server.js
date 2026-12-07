import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { loadModel, respond, SUGGESTIONS } from './src/ai/coach.js';
import { predict } from './src/ai/model.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ======================================================
// CONFIGURATION
// ======================================================

const config = {
  dataDir: path.join(__dirname, 'data'),
  publicDir: path.join(__dirname, 'public'),
  port: Number(process.env.PORT || 3002),
  host: process.env.HOST || '127.0.0.1',
  demoEmail: 'demo@gymgenius.ai',
  demoPassword: 'GymGenius123!',
  isProd: process.env.NODE_ENV === 'production',
  sessionDuration: 30 * 24 * 60 * 60 * 1000,
  maxBodySize: 1_000_000,
  cookieName: 'gg_session',
  corsOrigins: (process.env.CORS_ORIGIN || '*')
    .split(',').map(o => o.trim()).filter(Boolean),
};

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
  throw new Error('Invalid PORT configuration');
}
if (config.isProd && config.corsOrigins.includes('*')) {
  throw new Error('Set CORS_ORIGIN to your actual frontend origin in production.');
}

fs.mkdirSync(config.dataDir, { recursive: true });

// ======================================================
// DATABASE
// ======================================================

const DB_PATH = path.join(config.dataDir, 'gymgenius.db');

const SCHEMA_SQL = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    password_salt TEXT,
    role TEXT NOT NULL DEFAULT 'member',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS profiles (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    name TEXT,
    sex TEXT,
    age INTEGER,
    height_cm REAL,
    weight_kg REAL,
    body_fat_pct REAL,
    goal TEXT,
    activity_level TEXT,
    experience TEXT,
    days_per_week INTEGER,
    session_minutes INTEGER,
    equipment TEXT NOT NULL DEFAULT '[]',
    injuries TEXT NOT NULL DEFAULT '[]',
    diet_style TEXT NOT NULL DEFAULT 'omnivore',
    allergies TEXT NOT NULL DEFAULT '[]',
    dislikes TEXT NOT NULL DEFAULT '[]',
    units TEXT NOT NULL DEFAULT 'metric',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    onboarded INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at TEXT NOT NULL,
    user_agent TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

  CREATE TABLE IF NOT EXISTS weight_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    weight_kg REAL NOT NULL,
    body_fat_pct REAL,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_weight_user_date ON weight_logs(user_id, date);

  CREATE TABLE IF NOT EXISTS health_checkins (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    sleep_hours REAL,
    soreness REAL,
    stress REAL,
    energy REAL,
    resting_hr REAL,
    readiness REAL,
    load_adjustment TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_checkins_user_date ON health_checkins(user_id, date);

  CREATE TABLE IF NOT EXISTS food_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    meal TEXT,
    food_id TEXT,
    grams REAL,
    name TEXT,
    kcal REAL,
    protein_g REAL,
    carbs_g REAL,
    fat_g REAL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_food_user_date ON food_logs(user_id, date);
`;

function openDatabase() {
  let handle = new DatabaseSync(DB_PATH);
  try {
    handle.exec(SCHEMA_SQL);
    return handle;
  } catch (error) {
    // The existing file was made by an older version with a different schema.
    // Back it up and start with a fresh database.
    console.warn('Existing database has an incompatible schema (' + error.message + ').');
    try { handle.close(); } catch {}
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    for (const suffix of ['', '-wal', '-shm']) {
      const file = DB_PATH + suffix;
      if (fs.existsSync(file)) {
        try { fs.renameSync(file, `${DB_PATH}${suffix}.backup-${stamp}`); } catch (e) {
          throw new Error(`Could not back up old database (${file}). Close other programs using it, or delete the data folder. ${e.message}`);
        }
      }
    }
    console.warn('Old database backed up as gymgenius.db.backup-' + stamp + '. Creating a new one.');
    handle = new DatabaseSync(DB_PATH);
    handle.exec(SCHEMA_SQL);
    return handle;
  }
}

const db = openDatabase();

function runTransaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try { db.exec('ROLLBACK'); } catch {}
    throw error;
  }
}


// ---------- Migrations ----------

function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!columns.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

ensureColumn('users', 'password_salt', 'TEXT');
ensureColumn('users', 'role', "TEXT NOT NULL DEFAULT 'member'");
ensureColumn('users', 'created_at', "TEXT NOT NULL DEFAULT ''");
ensureColumn('users', 'updated_at', "TEXT NOT NULL DEFAULT ''");

db.exec(`
  UPDATE users SET role = 'member' WHERE role IS NULL OR role = '';
  UPDATE users SET created_at = datetime('now') WHERE created_at IS NULL OR created_at = '';
  UPDATE users SET updated_at = datetime('now') WHERE updated_at IS NULL OR updated_at = '';
`);

// ======================================================
// PASSWORD SECURITY
// ======================================================

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  if (typeof password !== 'string' || !hash || !salt) return false;
  try {
    const actual = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function verifyLegacyPassword(password, hash) {
  if (!password || !hash) return false;
  try {
    const actual = crypto.scryptSync(String(password), 'salt', 32);
    const expected = Buffer.from(hash, 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

// ======================================================
// SESSION MANAGEMENT (header token OR cookie)
// ======================================================

function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie;
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function extractToken(req) {
  let token = req.headers['x-session-token'];
  if (typeof token !== 'string' || !token) {
    token = parseCookies(req)[config.cookieName];
  }
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) return null;
  return token;
}

function sessionCookie(token, maxAgeSeconds) {
  return `${config.cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}` +
    (config.isProd ? '; Secure' : '');
}

function createSessionToken(userId, userAgent = '') {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + config.sessionDuration).toISOString();
  db.prepare(`
    INSERT INTO sessions (token, user_id, expires_at, user_agent) VALUES (?, ?, ?, ?)
  `).run(hashSessionToken(token), userId, expiresAt, String(userAgent).slice(0, 500));
  return token;
}

function getSession(req) {
  const token = extractToken(req);
  if (!token) return null;

  const tokenHash = hashSessionToken(token);
  const session = db.prepare(
    'SELECT token, user_id, expires_at FROM sessions WHERE token = ?'
  ).get(tokenHash);
  if (!session) return null;

  if (Date.parse(session.expires_at) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash);
    return null;
  }

  const user = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(session.user_id);
  if (!user) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(tokenHash);
    return null;
  }

  const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(user.id);
  return { token, tokenHash, user, profile };
}

function deleteSession(req) {
  const token = extractToken(req);
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(hashSessionToken(token));
}

function cleanupSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(new Date().toISOString());
}
cleanupSessions();

// ======================================================
// DEMO ACCOUNT
// ======================================================

const DEMO_PROFILE = {
  name: 'Demo User', sex: 'male', age: 28, height_cm: 175, weight_kg: 75,
  goal: 'recomp', activity_level: 'moderate', experience: 'beginner',
  days_per_week: 3, session_minutes: 45, equipment: '["dumbbell"]',
};

function initDemoAccount() {
  const now = new Date().toISOString();
  let user = db.prepare('SELECT id FROM users WHERE email = ?').get(config.demoEmail);

  if (!user) {
    const id = crypto.randomUUID();
    const { hash, salt } = hashPassword(config.demoPassword);
    runTransaction(() => {
      db.prepare(`
        INSERT INTO users (id, email, password_hash, password_salt, role, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'member', ?, ?)
      `).run(id, config.demoEmail, hash, salt, now, now);

      db.prepare(`
        INSERT INTO profiles (user_id, name, onboarded, updated_at) VALUES (?, ?, 1, ?)
      `).run(id, DEMO_PROFILE.name, now);
    });
    user = { id };
  }

  // Make sure the demo profile has usable data.
  const profile = db.prepare('SELECT weight_kg FROM profiles WHERE user_id = ?').get(user.id);
  if (!profile) {
    db.prepare('INSERT INTO profiles (user_id, name, onboarded, updated_at) VALUES (?, ?, 1, ?)')
      .run(user.id, DEMO_PROFILE.name, now);
  }
  if (!profile || profile.weight_kg == null) {
    const p = DEMO_PROFILE;
    db.prepare(`
      UPDATE profiles SET name=?, sex=?, age=?, height_cm=?, weight_kg=?, goal=?,
        activity_level=?, experience=?, days_per_week=?, session_minutes=?,
        equipment=?, onboarded=1, updated_at=? WHERE user_id=?
    `).run(p.name, p.sex, p.age, p.height_cm, p.weight_kg, p.goal, p.activity_level,
      p.experience, p.days_per_week, p.session_minutes, p.equipment, now, user.id);
  }
}
initDemoAccount();

console.log('SQLite database initialized');

// ======================================================
// RESPONSE HELPERS
// ======================================================

function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded || res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function sendError(res, status, message) {
  return sendJson(res, status, { ok: false, error: message });
}

function requireAuth(req, res) {
  const auth = getSession(req);
  if (!auth) {
    sendError(res, 401, 'Not authenticated');
    return null;
  }
  return auth;
}

// ======================================================
// REQUEST BODY
// ======================================================

async function readBody(req) {
  const chunks = [];
  let size = 0;

  for await (const chunk of req) {
    size += chunk.length;
    if (size > config.maxBodySize) {
      throw Object.assign(new Error('Request body too large'), { status: 413 });
    }
    chunks.push(chunk);
  }

  if (!chunks.length) return {};

  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw Object.assign(new Error('Invalid JSON request body'), { status: 400 });
  }
}

// ======================================================
// GENERAL HELPERS
// ======================================================

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function cleanProfile(profile) {
  if (!profile) return null;
  return {
    ...profile,
    equipment: parseJsonArray(profile.equipment),
    injuries: parseJsonArray(profile.injuries),
    allergies: parseJsonArray(profile.allergies),
    dislikes: parseJsonArray(profile.dislikes),
    onboarded: Boolean(profile.onboarded),
  };
}

function isValidNumber(value, min = 0, max = Infinity) {
  if (value === null || value === undefined || value === '') return false;
  const n = Number(value);
  return Number.isFinite(n) && n >= min && n <= max;
}

function optionalNumber(value, min = 0, max = Infinity) {
  if (value === null || value === undefined || value === '') return null;
  if (!isValidNumber(value, min, max)) return undefined;
  return Number(value);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function cleanUser(user) {
  return { id: user.id, email: user.email, role: user.role || 'member' };
}

// First defined value among several possible field names.
function pick(body, ...names) {
  for (const n of names) if (body[n] !== undefined && body[n] !== null && body[n] !== '') return body[n];
  return undefined;
}

// ======================================================
// CALORIE AND MACRO CALCULATOR
// ======================================================

function buildTargets(profile) {
  const weight = Number(profile.weight_kg);
  const height = Number(profile.height_cm);
  const age = Number(profile.age);

  if (!(weight > 0) || !(height > 0) || !(age > 0)) {
    throw new Error('Complete your age, height, and weight in your profile first.');
  }

  const sex = profile.sex || 'other';
  const bmr = Math.round(
    10 * weight + 6.25 * height - 5 * age +
    (sex === 'male' ? 5 : sex === 'female' ? -161 : -78)
  );

  const factors = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 };
  const tdee = Math.round(bmr * (factors[profile.activity_level] || 1.55));

  const adjustments = { fat_loss: -0.18, recomp: -0.05, maintain: 0, muscle_gain: 0.1, performance: 0.05 };
  const calories = Math.max(0, Math.round(tdee * (1 + (adjustments[profile.goal] || 0))));

  const proteinG = Math.round(weight * 2);
  const fatG = Math.round(Math.max(calories * 0.25, weight * 0.6 * 9) / 9);
  const carbsG = Math.max(0, Math.round((calories - proteinG * 4 - fatG * 9) / 4));

  return {
    calories, proteinG, fatG, carbsG,
    fiberG: Math.round(calories / 1000 * 14),
    waterMl: Math.round(weight * 35),
    bmi: Math.round(weight / Math.pow(height / 100, 2) * 10) / 10,
    bodyFatPct: profile.body_fat_pct ?? null,
    goalLabel: profile.goal || 'maintain',
    tdee,
  };
}

// ======================================================
// STATIC FILE SERVER
// ======================================================

const MISSING_INDEX_HTML = `<!doctype html><meta charset="utf-8"><title>GymGenius AI</title>
<body style="font-family:sans-serif;max-width:640px;margin:60px auto;padding:0 16px">
<h1>GymGenius AI server is running</h1>
<p>But <code>public/index.html</code> was not found, so there is no frontend to show.</p>
<p>Make sure your project has a <code>public</code> folder next to <code>server.js</code> containing <code>index.html</code>.</p>
<p>API check: <a href="/api/auth/status">/api/auth/status</a></p></body>`;

function serveFile(res, filePath, contentType) {
  try {
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': contentType,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });
    res.end(content);
  } catch {
    sendError(res, 404, 'Not found');
  }
}

function serveIndex(res) {
  const indexPath = path.join(config.publicDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(MISSING_INDEX_HTML);
  }
  return serveFile(res, indexPath, 'text/html; charset=utf-8');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
};

function servePublicFile(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendError(res, 400, 'Invalid URL path');
  }

  const publicRoot = path.resolve(config.publicDir);
  const candidate = path.resolve(publicRoot, `.${decoded}`);

  if (candidate !== publicRoot && !candidate.startsWith(publicRoot + path.sep)) {
    return sendError(res, 403, 'Forbidden');
  }

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    const ext = path.extname(candidate).toLowerCase();
    return serveFile(res, candidate, MIME_TYPES[ext] || 'application/octet-stream');
  }

  if (decoded === '/favicon.ico') { res.writeHead(204); return res.end(); }

  if (path.extname(decoded)) return sendError(res, 404, 'File not found');

  return serveIndex(res);
}

// ======================================================
// AUTH RATE LIMITING
// ======================================================

const authAttempts = new Map();

function checkAuthRateLimit(req) {
  const ip = req.socket.remoteAddress || 'unknown';
  const now = Date.now();
  const existing = authAttempts.get(ip);

  if (!existing || now - existing.startedAt > 15 * 60 * 1000) {
    authAttempts.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  existing.count++;
  return existing.count <= 20;
}

// ======================================================
// AUTHENTICATION ROUTES
// ======================================================

function authRoutes(req, res, pathname, body) {
  const method = req.method;

  // ---- STATUS (always 200; never 401) ----
  if (method === 'GET' && pathname === '/api/auth/status') {
    const auth = getSession(req);
    return sendJson(res, 200, {
      ok: true,
      authenticated: Boolean(auth),
      user: auth ? cleanUser(auth.user) : null,
      profile: auth ? cleanProfile(auth.profile) : null,
    });
  }

  // ---- REGISTER ----
  if (method === 'POST' && pathname === '/api/auth/register') {
    if (!checkAuthRateLimit(req)) {
      return sendError(res, 429, 'Too many authentication attempts. Try again later.');
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) return sendError(res, 400, 'Email and password required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return sendError(res, 400, 'Enter a valid email address');
    if (email.length > 254) return sendError(res, 400, 'Email address is too long');
    if (password.length < 8 || password.length > 256) {
      return sendError(res, 400, 'Password must be between 8 and 256 characters');
    }

    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
      return sendError(res, 409, 'Email already registered');
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const { hash, salt } = hashPassword(password);

    try {
      runTransaction(() => {
        db.prepare(`
          INSERT INTO users (id, email, password_hash, password_salt, role, created_at, updated_at)
          VALUES (?, ?, ?, ?, 'member', ?, ?)
        `).run(id, email, hash, salt, now, now);

        db.prepare(`
          INSERT INTO profiles (user_id, name, onboarded, updated_at) VALUES (?, ?, 0, ?)
        `).run(id, email.split('@')[0], now);
      });
    } catch (error) {
      console.error('Registration error:', error);
      if (String(error.message).includes('UNIQUE')) return sendError(res, 409, 'Email already registered');
      return sendError(res, 500, 'Could not create account');
    }

    const token = createSessionToken(id, req.headers['user-agent'] || '');
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(id);

    return sendJson(res, 201, {
      ok: true,
      authenticated: true,
      user: { id, email, role: 'member' },
      profile: cleanProfile(profile),
      token,
    }, { 'Set-Cookie': sessionCookie(token, config.sessionDuration / 1000) });
  }

  // ---- LOGIN ----
  if (method === 'POST' && pathname === '/api/auth/login') {
    if (!checkAuthRateLimit(req)) {
      return sendError(res, 429, 'Too many authentication attempts. Try again later.');
    }

    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) return sendError(res, 400, 'Email and password required');

    const user = db.prepare(`
      SELECT id, email, password_hash, password_salt, role FROM users WHERE email = ?
    `).get(email);

    if (!user) return sendError(res, 401, 'Invalid credentials');

    let valid = verifyPassword(password, user.password_hash, user.password_salt);

    if (!valid && !user.password_salt && verifyLegacyPassword(password, user.password_hash)) {
      const upgraded = hashPassword(password);
      db.prepare(`
        UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?
      `).run(upgraded.hash, upgraded.salt, new Date().toISOString(), user.id);
      valid = true;
    }

    if (!valid) return sendError(res, 401, 'Invalid credentials');

    const token = createSessionToken(user.id, req.headers['user-agent'] || '');
    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(user.id);

    return sendJson(res, 200, {
      ok: true,
      authenticated: true,
      user: cleanUser(user),
      profile: cleanProfile(profile),
      token,
    }, { 'Set-Cookie': sessionCookie(token, config.sessionDuration / 1000) });
  }

  // ---- LOGOUT ----
  if (method === 'POST' && pathname === '/api/auth/logout') {
    deleteSession(req);
    return sendJson(res, 200, {
      ok: true,
      authenticated: false,
      message: 'Logged out successfully',
    }, { 'Set-Cookie': sessionCookie('', 0) });
  }

  return false;
}

// ======================================================
// PROFILE ROUTES
// ======================================================

function profileRoutes(req, res, pathname, body) {
  const method = req.method;

  if (pathname !== '/api/profile') return sendError(res, 404, 'Profile route not found');

  const auth = requireAuth(req, res);
  if (!auth) return;

  if (method === 'GET') {
    if (!auth.profile) return sendError(res, 404, 'Profile not found');
    return sendJson(res, 200, { ok: true, profile: cleanProfile(auth.profile) });
  }

  if (method === 'POST' || method === 'PUT') {
    const fields = [
      'name', 'sex', 'age', 'height_cm', 'weight_kg', 'body_fat_pct', 'goal',
      'activity_level', 'experience', 'days_per_week', 'session_minutes',
      'diet_style', 'units', 'timezone',
    ];
    const arrayFields = ['equipment', 'injuries', 'allergies', 'dislikes'];

    const current = auth.profile || {};
    const values = {};

    for (const field of fields) {
      values[field] = body[field] !== undefined ? body[field] : (current[field] ?? null);
    }

    const numericRules = {
      age: [13, 120], height_cm: [50, 260], weight_kg: [20, 500],
      body_fat_pct: [0, 100], days_per_week: [1, 7], session_minutes: [5, 600],
    };

    for (const [field, [min, max]] of Object.entries(numericRules)) {
      if (values[field] !== null && values[field] !== '') {
        if (!isValidNumber(values[field], min, max)) return sendError(res, 400, `Invalid ${field} value`);
        values[field] = Number(values[field]);
      } else {
        values[field] = null;
      }
    }

    const allowed = {
      sex: ['male', 'female', 'other'],
      goal: ['fat_loss', 'recomp', 'maintain', 'muscle_gain', 'performance'],
      activity_level: ['sedentary', 'light', 'moderate', 'active', 'very_active'],
      experience: ['beginner', 'intermediate', 'advanced'],
      diet_style: ['omnivore', 'vegetarian', 'vegan', 'pescatarian'],
      units: ['metric', 'imperial'],
    };

    for (const [field, options] of Object.entries(allowed)) {
      if (values[field] === '') values[field] = null;
      if (values[field] !== null && !options.includes(values[field])) {
        return sendError(res, 400, `Invalid ${field} value`);
      }
    }

    // Columns declared NOT NULL with defaults.
    values.diet_style = values.diet_style || 'omnivore';
    values.units = values.units || 'metric';
    values.timezone = values.timezone || 'UTC';

    for (const field of arrayFields) {
      const incoming = body[field] === undefined ? parseJsonArray(current[field]) : body[field];

      if (!Array.isArray(incoming) || incoming.length > 100) {
        return sendError(res, 400, `${field} must be an array containing at most 100 items`);
      }
      if (incoming.some(item => typeof item !== 'string' || item.length > 200)) {
        return sendError(res, 400, `Invalid item in ${field}`);
      }
      values[field] = JSON.stringify(incoming.map(item => item.trim().toLowerCase()));
    }

    if (values.name !== null && (typeof values.name !== 'string' || values.name.length > 100)) {
      return sendError(res, 400, 'Invalid profile name');
    }

    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO profiles (
        user_id, name, sex, age, height_cm, weight_kg, body_fat_pct, goal,
        activity_level, experience, days_per_week, session_minutes, equipment,
        injuries, diet_style, allergies, dislikes, units, timezone, onboarded, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(user_id) DO UPDATE SET
        name = excluded.name, sex = excluded.sex, age = excluded.age,
        height_cm = excluded.height_cm, weight_kg = excluded.weight_kg,
        body_fat_pct = excluded.body_fat_pct, goal = excluded.goal,
        activity_level = excluded.activity_level, experience = excluded.experience,
        days_per_week = excluded.days_per_week, session_minutes = excluded.session_minutes,
        equipment = excluded.equipment, injuries = excluded.injuries,
        diet_style = excluded.diet_style, allergies = excluded.allergies,
        dislikes = excluded.dislikes, units = excluded.units, timezone = excluded.timezone,
        onboarded = 1, updated_at = excluded.updated_at
    `).run(
      auth.user.id, values.name, values.sex, values.age, values.height_cm,
      values.weight_kg, values.body_fat_pct, values.goal, values.activity_level,
      values.experience, values.days_per_week, values.session_minutes,
      values.equipment, values.injuries, values.diet_style, values.allergies,
      values.dislikes, values.units, values.timezone, now
    );

    const profile = db.prepare('SELECT * FROM profiles WHERE user_id = ?').get(auth.user.id);
    return sendJson(res, 200, { ok: true, profile: cleanProfile(profile) });
  }

  return sendError(res, 405, 'Method not allowed');
}

// ======================================================
// WORKOUT GENERATOR
// ======================================================

function generateWorkout(profile) {
  const daysPerWeek = Math.min(6, Math.max(1, Number(profile.days_per_week) || 3));
  const equipment = parseJsonArray(profile.equipment).map(i => String(i).toLowerCase());
  const has = item => equipment.includes(item);

  const exercises = [
    { id: 'squat', name: 'Bodyweight Squat', equipment: 'bodyweight', pattern: 'squat', cues: ['Keep chest up', 'Control the descent'] },
    { id: 'pushup', name: 'Push-Up', equipment: 'bodyweight', pattern: 'push_h', cues: ['Keep your body in one line', 'Control each rep'] },
    { id: 'rows', name: 'Dumbbell Row', equipment: 'dumbbell', pattern: 'pull_h', cues: ['Drive elbow toward hip', 'Avoid torso rotation'] },
    { id: 'overhead', name: 'Dumbbell Overhead Press', equipment: 'dumbbell', pattern: 'push_v', cues: ['Brace your core', 'Press overhead smoothly'] },
    { id: 'lunge', name: 'Walking Lunge', equipment: 'bodyweight', pattern: 'lunge', cues: ['Take a controlled stride', 'Keep front knee aligned'] },
    { id: 'plank', name: 'Front Plank', equipment: 'bodyweight', pattern: 'core', cues: ['Keep ribs down', 'Squeeze glutes'] },
  ];

  const available = exercises.filter(e => e.equipment === 'bodyweight' || has(e.equipment));

  const split = daysPerWeek <= 3 ? 'full_body' : daysPerWeek <= 4 ? 'upper_lower' : 'push_pull_legs';

  const days = Array.from({ length: daysPerWeek }, (_, i) => {
    let chosen = available.filter((_, j) => (j + i) % 2 === 0).slice(0, 5);
    if (!chosen.length) chosen = available.slice(0, 5);

    return {
      dayIndex: i,
      name: split === 'full_body' ? `Full Body ${i + 1}` : `Training Day ${i + 1}`,
      focus: split,
      warmup: ['5 min light cardio', 'Dynamic stretches'],
      cooldown: ['2 min easy walk', 'Gentle static stretches'],
      exercises: chosen.map(e => ({ ...e, sets: 3, reps: '8-12', role: 'primary' })),
    };
  });

  return {
    name: `${daysPerWeek}-day ${profile.goal || 'general fitness'} program`,
    goal: profile.goal || 'maintain',
    weeks: 4,
    daysPerWeek,
    split,
    days,
    notes: [
      'Leave 1-3 reps in reserve on each set',
      'Increase difficulty gradually when all reps feel controlled',
    ],
  };
}

// ======================================================
// MEAL PLAN GENERATOR
// ======================================================

function generateMealPlan(profile, body) {
  const targets = buildTargets(profile);

  const foods = [
    { name: 'Whole eggs', protein: 13, carbs: 1.1, fat: 9.5, kcal: 143 },
    { name: 'Greek yogurt', protein: 10, carbs: 3.6, fat: 0.4, kcal: 59 },
    { name: 'Rolled oats', protein: 17, carbs: 66, fat: 7, kcal: 389 },
    { name: 'Brown rice', protein: 2.7, carbs: 26, fat: 1, kcal: 123 },
  ];

  const labels = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];
  const shares = [0.25, 0.3, 0.3, 0.15];

  const meals = labels.map((label, i) => {
    const food = foods[i];
    const grams = Math.max(50, Math.round((targets.calories * shares[i]) / food.kcal * 100));
    return {
      label,
      items: [{
        name: food.name,
        grams,
        kcal: Math.round(food.kcal * grams / 100),
        protein: Math.round(food.protein * grams / 100),
        carbs: Math.round(food.carbs * grams / 100),
        fat: Math.round(food.fat * grams / 100),
      }],
    };
  });

  const totals = meals.flatMap(m => m.items).reduce((s, it) => ({
    kcal: s.kcal + it.kcal,
    protein: s.protein + it.protein,
    carbs: s.carbs + it.carbs,
    fat: s.fat + it.fat,
  }), { kcal: 0, protein: 0, carbs: 0, fat: 0 });

  const date = body.date || new Date().toISOString().slice(0, 10);
  if (!validDate(date)) throw new Error('Invalid meal plan date');

  return {
    date,
    target: {
      calories: targets.calories,
      protein: targets.proteinG,
      carbs: targets.carbsG,
      fat: targets.fatG,
    },
    meals,
    totals,
    estimatedCost: null,
    note: 'Illustrative meal suggestions; portions and nutrition totals are estimates.',
  };
}

// ======================================================
// READINESS
// ======================================================

function computeReadiness(body) {
  const sleepHours = Number(pick(body, 'sleepHours', 'sleep_hours') ?? 7);
  const soreness = Number(pick(body, 'soreness') ?? 0);
  const stress = Number(pick(body, 'stress') ?? 0);
  const energy = Number(pick(body, 'energy') ?? 5);
  const restingHrDelta = Number(pick(body, 'restingHrDelta', 'resting_hr_delta') ?? 0);

  if (
    !isValidNumber(sleepHours, 0, 24) ||
    !isValidNumber(soreness, 0, 10) ||
    !isValidNumber(stress, 0, 10) ||
    !isValidNumber(energy, 0, 10) ||
    !Number.isFinite(restingHrDelta) ||
    Math.abs(restingHrDelta) > 200
  ) {
    return null;
  }

  let score = 75;
  if (sleepHours < 5) score -= 20; else if (sleepHours < 6) score -= 10;
  if (soreness > 4) score -= 15;
  if (stress > 4) score -= 10;
  if (energy < 3) score -= 10;
  if (restingHrDelta > 10) score -= 5;
  score = Math.max(0, Math.min(100, score));

  const levels =
    score >= 85 ? ['Primed', 'green', 'You are primed. Train normally while maintaining good technique.'] :
    score >= 70 ? ['Ready', 'green', 'Run the session as planned and monitor how you feel.'] :
    score >= 55 ? ['Manageable', 'amber', 'Consider reducing load and prioritising recovery.'] :
    score >= 40 ? ['Low', 'amber', 'Reduce training volume and avoid pushing to failure.'] :
                  ['Recover', 'red', 'Choose rest or gentle active recovery today.'];

  return { score, label: levels[0], band: levels[1], advice: levels[2], factors: [] };
}

// ======================================================
// AI COACH (trained intent model + coaching knowledge base)
// ======================================================

const coachModel = loadModel();
console.log(`AI coach model loaded: ${coachModel.classes.length} topics, ${coachModel.idf.length} features`);

function buildCoachContext(auth) {
  const profile = cleanProfile(auth.profile) || {};
  let targets = null;
  try { targets = buildTargets(profile); } catch {}
  let program = null;
  try { program = generateWorkout(profile); } catch {}
  const weights = db.prepare(`
    SELECT date, weight_kg FROM weight_logs WHERE user_id = ?
    ORDER BY date DESC, created_at DESC LIMIT 60
  `).all(auth.user.id);
  return { profile, targets, program, weights };
}

// ======================================================
// API ROUTES
// ======================================================

const todayStr = () => new Date().toISOString().slice(0, 10);

function apiRoutes(req, res, pathname, body) {
  const method = req.method;
  const readMethod = method === 'GET' || method === 'POST';

  if (pathname.startsWith('/api/auth/')) {
    const result = authRoutes(req, res, pathname, body);
    if (result !== false) return;
    return sendError(res, 404, 'API route not found');
  }

  if (pathname.startsWith('/api/profile')) {
    return profileRoutes(req, res, pathname, body);
  }

  const auth = requireAuth(req, res);
  if (!auth) return;

  const profile = auth.profile || {};

  // ---- Coach: targets ----
  if (readMethod && pathname === '/api/coach/targets') {
    try {
      const t = buildTargets(profile);
      return sendJson(res, 200, {
        ok: true,
        targets: {
          calories: t.calories, proteinG: t.proteinG, carbsG: t.carbsG, fatG: t.fatG,
          fiberG: t.fiberG, waterMl: t.waterMl, tdee: t.tdee,
          bmi: t.bmi, bodyFatPct: t.bodyFatPct, goalLabel: t.goalLabel, warnings: [],
        },
      });
    } catch (error) {
      return sendError(res, 400, error.message);
    }
  }

  // ---- Coach: program ----
  if (readMethod && pathname === '/api/coach/program') {
    return sendJson(res, 200, { ok: true, program: generateWorkout(profile) });
  }

  // ---- Coach: meal plan ----
  if (readMethod && pathname === '/api/coach/meal-plan') {
    try {
      return sendJson(res, 200, { ok: true, plan: generateMealPlan(profile, body) });
    } catch (error) {
      return sendError(res, 400, error.message);
    }
  }

  // ---- Coach: readiness ----
  if (readMethod && pathname === '/api/coach/readiness') {
    const readiness = computeReadiness(body);
    if (!readiness) return sendError(res, 400, 'Invalid readiness values');
    return sendJson(res, 200, { ok: true, readiness });
  }

  // ---- Coach: intent (raw classifier output) ----
  if (method === 'POST' && pathname === '/api/coach/intent') {
    const message = String(body.text ?? body.message ?? '').trim();
    if (!message) return sendError(res, 400, 'Text required');
    if (message.length > 2000) return sendError(res, 400, 'Text is too long');
    const p = predict(coachModel, message);
    return sendJson(res, 200, { ok: true, intent: { label: p.label, confidence: p.confidence, margin: p.margin, top: p.top.map(t => ({ label: t.label, probability: t.probability, margin: 0 })) } });
  }

  // ---- Coach: chat (answers any fitness question) ----
  if (method === 'POST' && pathname === '/api/coach/chat') {
    const message = String(body.text ?? body.message ?? '').trim();
    if (!message) return sendError(res, 400, 'Message required');
    if (message.length > 2000) return sendError(res, 400, 'Message is too long');
    const out = respond(message, buildCoachContext(auth), coachModel);
    return sendJson(res, 200, { ok: true, ...out });
  }

  if (method === 'GET' && pathname === '/api/coach/suggestions') {
    return sendJson(res, 200, { ok: true, suggestions: SUGGESTIONS });
  }

  // ---- Coach: nutrition guidance ----
  if (readMethod && pathname === '/api/coach/nutrition-guidance') {
    try {
      const t = buildTargets(profile);
      const guidance = [
        `Aim for about ${t.proteinG} g of protein daily, spread across meals.`,
        `Aim for at least ${t.fatG} g of fat daily.`,
        'Use carbohydrates to support training and recovery.',
        `Aim for around ${t.fiberG} g fibre and ${Math.round(t.waterMl / 100) / 10} L of water daily.`,
      ];
      if (profile.goal === 'fat_loss') guidance.push('Prioritise filling foods such as vegetables and protein-rich options.');
      if (profile.goal === 'muscle_gain') guidance.push('Use a modest calorie surplus and track progress over time.');
      return sendJson(res, 200, { ok: true, guidance });
    } catch (error) {
      return sendError(res, 400, error.message);
    }
  }

  // ---- Weight ----
  if (method === 'POST' && pathname === '/api/health/weight') {
    const weight = optionalNumber(body.weight_kg, 20, 500);
    const bodyFat = optionalNumber(body.body_fat_pct, 0, 100);

    if (weight === undefined || weight === null) return sendError(res, 400, 'A valid weight_kg is required');
    if (bodyFat === undefined) return sendError(res, 400, 'Invalid body_fat_pct');

    const note = String(body.note || '');
    if (note.length > 1000) return sendError(res, 400, 'Note is too long');

    const date = body.date || todayStr();
    if (!validDate(date)) return sendError(res, 400, 'Invalid date');

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO weight_logs (id, user_id, date, weight_kg, body_fat_pct, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, auth.user.id, date, weight, bodyFat, note, new Date().toISOString());

    return sendJson(res, 201, {
      ok: true,
      weightLog: { id, date, weight_kg: weight, body_fat_pct: bodyFat, note },
    });
  }

  if (method === 'GET' && pathname === '/api/health/weight') {
    const logs = db.prepare(`
      SELECT id, date, weight_kg, body_fat_pct, note FROM weight_logs
      WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 365
    `).all(auth.user.id);
    return sendJson(res, 200, { ok: true, weightLogs: logs });
  }

  // ---- Check-in ----
  if (method === 'POST' && pathname === '/api/health/checkin') {
    const numericFields = {
      sleep_hours: [0, 24], soreness: [0, 10], stress: [0, 10],
      energy: [0, 10], resting_hr: [20, 250], readiness: [0, 100],
    };
    const values = {};

    for (const [field, [min, max]] of Object.entries(numericFields)) {
      const v = optionalNumber(body[field], min, max);
      if (v === undefined) return sendError(res, 400, `Invalid ${field} value`);
      values[field] = v;
    }

    const loadAdjustment = body.load_adjustment == null ? null : String(body.load_adjustment);
    if (loadAdjustment && loadAdjustment.length > 100) return sendError(res, 400, 'Invalid load adjustment');

    const date = body.date || todayStr();
    if (!validDate(date)) return sendError(res, 400, 'Invalid date');

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO health_checkins (
        id, user_id, date, sleep_hours, soreness, stress, energy,
        resting_hr, readiness, load_adjustment, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, auth.user.id, date, values.sleep_hours, values.soreness, values.stress,
      values.energy, values.resting_hr, values.readiness, loadAdjustment,
      new Date().toISOString()
    );

    return sendJson(res, 201, {
      ok: true,
      checkin: { id, date, ...values, load_adjustment: loadAdjustment },
    });
  }

  if (method === 'GET' && pathname === '/api/health/checkin') {
    const logs = db.prepare(`
      SELECT * FROM health_checkins WHERE user_id = ?
      ORDER BY date DESC, created_at DESC LIMIT 365
    `).all(auth.user.id);
    return sendJson(res, 200, { ok: true, checkins: logs });
  }

  // ---- Food log ----
  if (method === 'POST' && pathname === '/api/food/log') {
    const date = body.date || todayStr();
    if (!validDate(date)) return sendError(res, 400, 'Invalid date');

    const name = String(body.name || '').trim();
    if (!name || name.length > 200) return sendError(res, 400, 'A valid food name is required');

    const meal = body.meal == null ? null : String(body.meal).slice(0, 50);
    const foodId = body.food_id == null ? null : String(body.food_id).slice(0, 100);

    const numericFields = {
      grams: [0, 100000], kcal: [0, 1000000], protein_g: [0, 100000],
      carbs_g: [0, 100000], fat_g: [0, 100000],
    };
    const values = {};

    for (const [field, [min, max]] of Object.entries(numericFields)) {
      const v = optionalNumber(body[field], min, max);
      if (v === undefined) return sendError(res, 400, `Invalid ${field} value`);
      values[field] = v;
    }

    const id = crypto.randomUUID();
    db.prepare(`
      INSERT INTO food_logs (
        id, user_id, date, meal, food_id, grams, name, kcal,
        protein_g, carbs_g, fat_g, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, auth.user.id, date, meal, foodId, values.grams, name, values.kcal,
      values.protein_g, values.carbs_g, values.fat_g, new Date().toISOString()
    );

    return sendJson(res, 201, {
      ok: true,
      foodLog: { id, date, meal, food_id: foodId, name, ...values },
    });
  }

  if (method === 'GET' && pathname === '/api/food/log') {
    const logs = db.prepare(`
      SELECT * FROM food_logs WHERE user_id = ?
      ORDER BY date DESC, created_at DESC LIMIT 1000
    `).all(auth.user.id);
    return sendJson(res, 200, { ok: true, foodLogs: logs });
  }

  return sendError(res, 404, 'API route not found');
}

// ======================================================
// MAIN ROUTER
// ======================================================

function routeRequest(req, res, body) {
  const method = req.method;
  const pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;

  if (pathname.startsWith('/api/')) {
    return apiRoutes(req, res, pathname, body);
  }

  if (method === 'GET' || method === 'HEAD') {
    if (pathname === '/') return serveIndex(res);
    return servePublicFile(req, res, pathname);
  }

  return sendError(res, 404, 'Route not found');
}

// ======================================================
// HTTP SERVER
// ======================================================

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

  const origin = req.headers.origin;
  const allowed = config.corsOrigins;

  if (origin && !allowed.includes('*') && !allowed.includes(origin)) {
    return sendError(res, 403, 'Origin not allowed');
  }

  res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? '*' : (origin || allowed[0]));
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Session-Token');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  if (!['GET', 'HEAD', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
    return sendError(res, 405, 'Method not allowed');
  }

  try {
    const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req) : {};
    routeRequest(req, res, body);
  } catch (error) {
    console.error('Request error:', error);
    sendError(res, error.status || 500, error.status ? error.message : 'Internal server error');
  }
});

server.on('error', error => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Stop the old server process first.`);
  } else {
    console.error('Server error:', error);
  }
  process.exit(1);
});

server.listen(config.port, config.host, () => {
  console.log('');
  console.log('========================================');
  console.log('       GYMGENIUS AI SERVER');
  console.log('========================================');
  console.log(`Server:      http://${config.host}:${config.port}`);
  console.log(`Environment: ${config.isProd ? 'production' : 'development'}`);
  console.log(`Database:    ${path.join(config.dataDir, 'gymgenius.db')}`);
  console.log(`Frontend:    ${fs.existsSync(path.join(config.publicDir, 'index.html')) ? 'public/index.html found' : 'public/index.html MISSING'}`);
  console.log('========================================');
  console.log('');
});

// ======================================================
// GRACEFUL SHUTDOWN
// ======================================================

function shutdown(signal) {
  console.log(`${signal} received. Shutting down...`);
  server.close(() => {
    try {
      db.close();
      console.log('Database connection closed');
    } catch (error) {
      console.error('Database shutdown error:', error);
    }
    process.exit(0);
  });
  setTimeout(() => {
    console.error('Forced shutdown');
    process.exit(1);
  }, 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));