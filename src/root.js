import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');

process.env.DATABASE_URL = 'postgresql://postgres:postgres@localhost:5432/gymgenius?schema=public';
process.env.AUTH_SECRET = 'gymgenius-secret-key-change-in-production';
process.env.CRON_SECRET = 'gymgenius-cron-secret';
process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';

const modelsDir = path.join(PROJECT_ROOT, 'src', 'ai');
const dataDir = path.join(PROJECT_ROOT, 'data');
const publicDir = path.join(PROJECT_ROOT, 'public');

function ensureDir(f) { if (!fs.existsSync(path.dirname(f))) fs.mkdirSync(path.dirname(f), { recursive: true }); }

function loadJSON(f) {
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); }
  catch { return null; }
}
function writeJSON(f, obj) { ensureDir(f); fs.writeFileSync(f, JSON.stringify(obj, null, 2)); }

export { PROJECT_ROOT, modelsDir, dataDir, publicDir, ensureDir, loadJSON, writeJSON };
