/* eslint-disable @typescript-eslint/no-explicit-any */
import type { Model } from 'mongoose';
import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema } from 'zod';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import { audit } from './auditService.js';

export interface CrudOptions {
  entity: string;
  searchFields?: string[];
  populate?: string[];
  /** Extra filter merged into list query (e.g. access control). */
  baseFilter?: (req: Request) => Record<string, unknown>;
  beforeCreate?: (req: Request) => Promise<Record<string, unknown>> | Record<string, unknown>;
  defaultSort?: Record<string, 1 | -1>;
}

export function makeCrud(model: Model<any>, options: CrudOptions) {
  const list = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const page = Math.max(1, Number(req.query.page) || 1);
      const limit = Math.min(200, Number(req.query.limit) || 50);
      const filter: Record<string, unknown> = { ...(options.baseFilter?.(req) ?? {}) };
      if (req.query.active === 'true') filter.active = true;
      if (req.query.active === 'false') filter.active = false;
      if (req.query.status) filter.status = req.query.status;
      if (req.query.pod) filter.pod = req.query.pod;
      if (req.query.search && options.searchFields?.length) {
        const rx = { $regex: String(req.query.search), $options: 'i' };
        filter.$or = options.searchFields.map((f) => ({ [f]: rx }));
      }
      let query = model.find(filter);
      if (options.populate) for (const p of options.populate) query = query.populate(p);
      const [items, total] = await Promise.all([
        query
          .sort(options.defaultSort ?? { createdAt: -1 })
          .skip((page - 1) * limit)
          .limit(limit)
          .lean(),
        model.countDocuments(filter),
      ]);
      ok(res, items, { total, page, limit });
    } catch (e) {
      next(e);
    }
  };

  const create = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = options.beforeCreate ? await options.beforeCreate(req) : req.body;
      const doc = await model.create(body);
      await audit(req.user, `${options.entity}.create`, options.entity, String(doc._id), null, doc.toObject());
      ok(res, doc, undefined, 201);
    } catch (e) {
      next(e);
    }
  };

  const update = async (req: Request, res: Response, next: NextFunction) => {
    try {
      const before = await model.findById(req.params.id).lean();
      if (!before) throw AppError.notFound(`${options.entity} not found`);
      const doc = await model.findByIdAndUpdate(req.params.id, req.body, {
        new: true,
        runValidators: true,
      });
      await audit(req.user, `${options.entity}.update`, options.entity, req.params.id, before, doc?.toObject());
      ok(res, doc);
    } catch (e) {
      next(e);
    }
  };

  const remove = async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.user?.email?.endsWith('@rosternex.demo')) {
        throw AppError.forbidden('Demo accounts cannot delete shared demo records');
      }
      const before = await model.findById(req.params.id).lean();
      if (!before) throw AppError.notFound(`${options.entity} not found`);
      await model.findByIdAndDelete(req.params.id);
      await audit(req.user, `${options.entity}.delete`, options.entity, req.params.id, before, null);
      ok(res, { id: req.params.id, deleted: true });
    } catch (e) {
      next(e);
    }
  };

  const getOne = async (req: Request, res: Response, next: NextFunction) => {
    try {
      let query = model.findById(req.params.id);
      if (options.populate) for (const p of options.populate) query = query.populate(p);
      const doc = await query.lean();
      if (!doc) throw AppError.notFound(`${options.entity} not found`);
      ok(res, doc);
    } catch (e) {
      next(e);
    }
  };

  return { list, create, update, remove, getOne };
}

export function validate(schema: ZodSchema, data: unknown): void {
  const r = schema.safeParse(data);
  if (!r.success) throw AppError.badRequest('Validation failed', r.error.flatten());
}
