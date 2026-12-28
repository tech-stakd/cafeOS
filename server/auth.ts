import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { RoleCode } from '../src/shared/types.ts';
import { getDb } from './db.ts';

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.CAFEOS_SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : RUNTIME_FALLBACK_SECRET;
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
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export interface SessionTokenPayload {
  sub: string; // user_id
  employeeId: string;
  tenantId: string;
  tenantSlug: string;
  role: RoleCode;
  email: string;
  fullName: string;
  exp: number;
}

export function createSessionToken(payload: Omit<SessionTokenPayload, 'exp'>): string {
  const fullPayload: SessionTokenPayload = {
    ...payload,
    exp: Date.now() + 1000 * 60 * 60 * 12, // 12 hours
  };
  const body = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.exp || parsed.exp < Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export interface StaffAuthRequest extends Request {
  staff?: SessionTokenPayload;
  tenantId?: string;
}

export function requireStaffAuth(allowedRoles?: RoleCode[]) {
  return (req: StaffAuthRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      return res.status(401).json({ error: 'Invalid or expired session token' });
    }

    const slug = req.params.slug;
    if (slug && payload.tenantSlug !== slug) {
      return res.status(403).json({
        error: 'Tenant isolation violation: staff account does not belong to this cafe',
      });
    }

    const db = getDb();
    const row = db
      .prepare(
        `SELECT ep.id, ep.is_active, r.code as role_code, t.status as tenant_status
         FROM employee_profiles ep
         JOIN roles r ON r.id = ep.role_id
         JOIN tenants t ON t.id = ep.tenant_id
         WHERE ep.id = ? AND ep.tenant_id = ?`
      )
      .get(payload.employeeId, payload.tenantId) as
      | { id: string; is_active: number; role_code: RoleCode; tenant_status: string }
      | undefined;

    if (!row || row.is_active !== 1 || row.tenant_status !== 'ACTIVE') {
      return res.status(403).json({ error: 'Account disabled or inactive' });
    }

    if (allowedRoles && !allowedRoles.includes(row.role_code)) {
      return res.status(403).json({
        error: `Insufficient permissions: requires ${allowedRoles.join(' or ')}`,
      });
    }

    req.staff = {
      ...payload,
      role: row.role_code,
    };
    req.tenantId = payload.tenantId;
    return next();
  };
}

// Simple sliding-window rate limiter for auth & order creation
export function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, number[]>();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
    if (recent.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests, please wait briefly and retry.' });
    }
    recent.push(now);
    hits.set(ip, recent);
    return next();
  };
}
