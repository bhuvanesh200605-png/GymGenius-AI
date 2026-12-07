import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.trunc(value) : fallback;
}

export const config = {
  root,
  port: envInt('PORT', 4173),
  host: process.env.HOST || '127.0.0.1',
  dataDir: process.env.GYMGENIUS_DATA_DIR || path.join(root, 'data'),
  publicDir: path.join(root, 'public'),
  sessionDays: envInt('SESSION_DAYS', 30),
  trustProxy: process.env.TRUST_PROXY === '1',
  demoEmail: process.env.DEMO_EMAIL || 'demo@gymgenius.ai',
  demoPassword: process.env.DEMO_PASSWORD || 'GymGenius123!',
  isProd: process.env.NODE_ENV === 'production',
  version: '1.0.0',
  modelVersion: '2026.12-coach-v1',
};
