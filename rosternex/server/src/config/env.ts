import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });
dotenv.config();

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') {
    if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') return fallback ?? '';
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return v;
}

const isProduction = process.env.NODE_ENV === 'production';
if (isProduction) {
  const secret = process.env.JWT_SECRET ?? '';
  if (secret.length < 32 || /change|dev-|secret-change/i.test(secret)) {
    throw new Error(
      'JWT_SECRET must be set to a strong, unique value (>= 32 chars) in production'
    );
  }
  if (!process.env.MONGODB_URI) {
    throw new Error('MONGODB_URI is required in production');
  }
}

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  mongoUri: required('MONGODB_URI', 'mongodb://127.0.0.1:27017/rosternex'),
  jwtSecret: required('JWT_SECRET', 'rosternex-dev-secret-change-me-in-production'),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '12h',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()),
  rateLimitWindowMs: Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000),
  rateLimitMax: Number(process.env.RATE_LIMIT_MAX || 300),
  seedDemo: process.env.SEED_DEMO !== 'false',
  isTest: process.env.NODE_ENV === 'test' || process.env.VITEST === 'true',
};

export type Env = typeof env;
