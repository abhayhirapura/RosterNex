import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { fail } from '../utils/response.js';
import { env } from '../config/env.js';

export function notFoundHandler(_req: Request, res: Response): void {
  fail(res, 404, 'NOT_FOUND', 'Route not found');
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof AppError) {
    return fail(res, err.status, err.code, err.message, err.details);
  }
  if (err instanceof ZodError) {
    return fail(res, 400, 'VALIDATION_ERROR', 'Validation failed', err.flatten());
  }
  const e = err as { code?: number; name?: string; message?: string };
  if (e?.name === 'ValidationError') {
    return fail(res, 400, 'DB_VALIDATION_ERROR', e.message || 'Database validation failed');
  }
  if (e?.code === 11000) {
    return fail(res, 409, 'DUPLICATE', 'Duplicate value for a unique field', e.message);
  }
  if (e?.name === 'CastError') {
    return fail(res, 400, 'INVALID_ID', 'Invalid identifier format');
  }
  console.error('[error]', err);
  const message =
    env.nodeEnv === 'production' ? 'Internal server error' : e?.message || 'Internal server error';
  fail(res, 500, 'INTERNAL_ERROR', message);
}
