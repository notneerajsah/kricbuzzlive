import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface LLMConfig {
  provider: 'gemini' | 'groq' | 'openrouter' | 'openai' | 'none';
  apiKey: string;
  model: string;
  baseUrl?: string;
}

function detectLLMProviders(): LLMConfig[] {
  const providers: LLMConfig[] = [];
  if (process.env.GEMINI_API_KEY?.trim()) {
    providers.push({
      provider: 'gemini',
      apiKey: process.env.GEMINI_API_KEY.trim(),
      model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
    });
  }
  if (process.env.GROQ_API_KEY?.trim()) {
    providers.push({
      provider: 'groq',
      apiKey: process.env.GROQ_API_KEY.trim(),
      model: process.env.GROQ_MODEL || 'openai/gpt-oss-20b',
      baseUrl: 'https://api.groq.com/openai/v1/chat/completions',
    });
  }
  if (process.env.OPENROUTER_API_KEY?.trim()) {
    providers.push({
      provider: 'openrouter',
      apiKey: process.env.OPENROUTER_API_KEY.trim(),
      model: process.env.OPENROUTER_MODEL || 'meta-llama/llama-3.1-8b-instruct:free',
      baseUrl: 'https://openrouter.ai/api/v1/chat/completions',
    });
  }
  if (process.env.OPENAI_API_KEY?.trim()) {
    providers.push({
      provider: 'openai',
      apiKey: process.env.OPENAI_API_KEY.trim(),
      model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1/chat/completions',
    });
  }
  return providers;
}

function resolveJwtSecret(dbPath: string): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  if (dbPath === ':memory:') {
    return crypto.randomBytes(32).toString('hex');
  }
  const dir = path.dirname(path.resolve(dbPath));
  const secretFile = path.join(dir, '.jwt_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(dir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const dbPath = process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'krikbuzz.db');
const rawInterval = Number(process.env.SIMULATOR_INTERVAL_MS || 2500);
const simulatorIntervalMs = Number.isFinite(rawInterval)
  ? Math.max(250, Math.min(3000, Math.round(rawInterval)))
  : 2500;

export type LLMCommentaryMode = 'per-over' | 'events' | 'all' | 'off';

function resolveCommentaryMode(): LLMCommentaryMode {
  const raw = (process.env.LLM_COMMENTARY_MODE || 'per-over').trim().toLowerCase();
  if (raw === 'off' || raw === 'events' || raw === 'all' || raw === 'per-over') return raw;
  return 'per-over';
}

const rawPerOver = Number(process.env.LLM_COMMENTARY_PER_OVER || 2);
const llmCommentaryPerOver = Number.isFinite(rawPerOver) && rawPerOver >= 1
  ? Math.min(6, Math.floor(rawPerOver))
  : 2;

const rawDailyBgCap = Number(process.env.LLM_MAX_BACKGROUND_CALLS_PER_DAY || 200);
const llmMaxBackgroundCallsPerDay = Number.isFinite(rawDailyBgCap) && rawDailyBgCap >= 0
  ? Math.floor(rawDailyBgCap)
  : 200;

const llmProviders = detectLLMProviders();
const primaryLLM: LLMConfig = llmProviders[0] || { provider: 'none', apiKey: '', model: 'grounded-local' };

const publicUrl = (process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');

export const config = {
  port: Number(process.env.PORT || 3000),
  instanceId: process.env.INSTANCE_ID || `node-${process.pid}`,
  publicUrl,
  dbPath,
  jwtSecret: resolveJwtSecret(dbPath),
  jwtExpiresInSeconds: 60 * 60 * 24 * 7, // 7 days
  adminEmail: (process.env.ADMIN_EMAIL || 'admin@krikbuzz.live').toLowerCase().trim(),
  adminPassword: process.env.ADMIN_PASSWORD || 'Admin@12345',
  adminName: process.env.ADMIN_NAME || 'Match Admin',
  oauth: {
    google: {
      clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
      clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    },
    facebook: {
      clientId: (process.env.FACEBOOK_APP_ID || '').trim(),
      clientSecret: (process.env.FACEBOOK_APP_SECRET || '').trim(),
    },
    github: {
      clientId: (process.env.GITHUB_CLIENT_ID || '').trim(),
      clientSecret: (process.env.GITHUB_CLIENT_SECRET || '').trim(),
    },
  },
  simulatorIntervalMs,
  simulatorAutoStart: process.env.SIMULATOR_AUTO_START !== 'false',
  redisUrl: (process.env.REDIS_URL || '').trim(),
  llm: primaryLLM,
  llmProviders,
  llmCommentaryMode: resolveCommentaryMode(),
  llmCommentaryPerOver,
  llmMaxBackgroundCallsPerDay,
  chatRateLimitMax: 5,
  chatRateLimitWindowMs: 10_000,
};
