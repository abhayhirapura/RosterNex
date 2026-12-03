import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import type { Role } from '../models/User.js';

export interface AuthUser {
  id: string;
  email: string;
  role: Role;
  employeeId?: string | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    { sub: user.id, email: user.email, role: user.role, employeeId: user.employeeId ?? null },
    env.jwtSecret,
    { expiresIn: env.jwtExpiresIn as jwt.SignOptions['expiresIn'] }
  );
}

export function authenticate(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  let token = header.startsWith('Bearer ') ? header.slice(7) : '';
  // Allow a token query param for direct file downloads (e.g. CSV export opened in a new tab).
  if (!token && req.method === 'GET' && req.originalUrl.split('?')[0].endsWith('/export')) {
    const q = req.query.token;
    if (typeof q === 'string') token = q;
  }
  if (!token) return next(AppError.unauthorized());
  try {
    const payload = jwt.verify(token, env.jwtSecret) as jwt.JwtPayload;
    req.user = {
      id: String(payload.sub),
      email: String(payload.email),
      role: payload.role as Role,
      employeeId: (payload.employeeId as string | null) ?? null,
    };
    next();
  } catch {
    next(AppError.unauthorized('Invalid or expired token'));
  }
}

export function requireRoles(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.role)) {
      return next(AppError.forbidden(`Requires role: ${roles.join(' or ')}`));
    }
    next();
  };
}

/** Pod lead may only access their own pod's data (checked further in services). */
export const requireManager = requireRoles('operationsManager');
export const requireManagerOrLead = requireRoles('operationsManager', 'podLead');
