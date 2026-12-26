import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { config } from './config.js';
import type { KrikbuzzDB, UserRecord } from './db.js';

export type Role = 'fan' | 'admin';

export interface PublicUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  authProvider?: string;
  avatarUrl?: string | null;
  createdAt: number;
}

export interface TokenPayload {
  sub: string;
  email: string;
  name: string;
  role: Role;
  iat: number;
  exp: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padLen = (4 - (input.length % 4)) % 4;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signToken(user: Pick<UserRecord, 'id' | 'email' | 'name' | 'role'>): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    iat: now,
    exp: now + config.jwtExpiresInSeconds,
  };
  const body = base64UrlEncode(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', config.jwtSecret).update(data).digest()
  );
  return `${data}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [header, body, sig] = parts;
    const data = `${header}.${body}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', config.jwtSecret).update(data).digest()
    );
    const sigBuf = Buffer.from(sig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const decoded = JSON.parse(base64UrlDecode(body)) as TokenPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!decoded.sub || typeof decoded.exp !== 'number' || decoded.exp < now) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function toPublicUser(user: UserRecord): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    authProvider: user.auth_provider || 'local',
    avatarUrl: user.avatar_url ?? null,
    createdAt: user.created_at,
  };
}

/**
 * Stateless CSRF-safe OAuth state token (HMAC-SHA256 signed, 5-minute TTL).
 */
export function signOAuthState(provider: string): string {
  const payload = base64UrlEncode(
    JSON.stringify({
      p: provider,
      n: crypto.randomBytes(12).toString('hex'),
      exp: Math.floor(Date.now() / 1000) + 300,
    })
  );
  const sig = base64UrlEncode(
    crypto.createHmac('sha256', config.jwtSecret).update(payload).digest()
  );
  return `${payload}.${sig}`;
}

export function verifyOAuthState(state: string, expectedProvider: string): boolean {
  try {
    const parts = state.split('.');
    if (parts.length !== 2) return false;
    const [payload, sig] = parts;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', config.jwtSecret).update(payload).digest()
    );
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
    const parsed = JSON.parse(base64UrlDecode(payload)) as { p?: string; exp?: number };
    const now = Math.floor(Date.now() / 1000);
    return parsed.p === expectedProvider && typeof parsed.exp === 'number' && parsed.exp >= now;
  } catch {
    return false;
  }
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function createAuthMiddleware(db: KrikbuzzDB) {
  function resolveUser(req: Request): PublicUser | null {
    const token = extractBearerToken(req);
    if (!token) return null;
    const payload = verifyToken(token);
    if (!payload) return null;
    const user = db.getUserById(payload.sub);
    if (!user) return null;
    return toPublicUser(user);
  }

  function requireAuth(req: Request, res: Response, next: NextFunction): void {
    const user = resolveUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required. Please log in.' });
      return;
    }
    req.user = user;
    next();
  }

  function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
    const user = resolveUser(req);
    if (user) req.user = user;
    next();
  }

  function requireAdmin(req: Request, res: Response, next: NextFunction): void {
    const user = resolveUser(req);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (user.role !== 'admin') {
      res.status(403).json({ error: 'Forbidden: admin role required.' });
      return;
    }
    req.user = user;
    next();
  }

  return { requireAuth, optionalAuth, requireAdmin };
}
