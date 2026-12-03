import { z } from 'zod';
import { DailyRosterEntry, MonthlyRoster, RosterVersion, SchedulingConflict } from '../models/index.js';
import {
  applyBackup,
  exportRosterCsv,
  generateRosterForMonth,
  getOrCreateRoster,
  revalidateRoster,
  transitionStatus,
  updateEntry,
  validateOnly,
} from '../services/rosterService.js';
import { loadSchedContext } from '../scheduling/context.js';
import { recommendBackups } from '../scheduling/backup.js';
import { podIdOfEmployee, rosterEntryScope } from '../services/accessService.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import type { Request, Response, NextFunction } from 'express';

const genSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
});

function parseYearMonth(yearRaw: unknown, monthRaw: unknown): { year: number; month: number } {
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw AppError.badRequest('year must be an integer between 2000 and 2100');
  }
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw AppError.badRequest('month must be an integer between 1 and 12');
  }
  return { year, month };
}

export async function generate(req: Request, res: Response, next: NextFunction) {
  try {
    const { year, month } = genSchema.parse(req.body);
    const result = await generateRosterForMonth(year, month, req.user);
    ok(res, result, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function getRoster(req: Request, res: Response, next: NextFunction) {
  try {
    const { year, month } = parseYearMonth(req.query.year, req.query.month);
    const roster = await getOrCreateRoster(year, month);
    const scope = await rosterEntryScope(req.user);
    const conflictFilter = { roster: roster._id, resolved: false, ...scope };
    const [entries, blocking, warning, versions] = await Promise.all([
      DailyRosterEntry.find({ roster: roster._id, ...scope }).lean(),
      SchedulingConflict.countDocuments({ ...conflictFilter, severity: 'blocking' }),
      SchedulingConflict.countDocuments({ ...conflictFilter, severity: 'warning' }),
      req.user?.role === 'operationsManager'
        ? RosterVersion.find({ roster: roster._id }).sort({ version: -1 }).limit(20).lean()
        : [],
    ]);
    ok(res, {
      roster,
      entries: entries.map((e) => ({
        _id: String(e._id),
        date: e.date,
        employee: String(e.employee),
        status: e.status,
        shiftCode: e.shiftCode,
        allocations: (e.allocations ?? []).map((a) => ({
          _id: String(a._id),
          brand: String(a.brand),
          process: String(a.process),
          workloadUnits: a.workloadUnits,
          asBackup: a.asBackup,
        })),
        locked: e.locked,
        source: e.source,
        notes: e.notes,
      })),
      blockingConflicts: blocking,
      warningConflicts: warning,
      versions,
    });
  } catch (e) {
    next(e);
  }
}

export async function listConflicts(req: Request, res: Response, next: NextFunction) {
  try {
    let rosterId: string | undefined;
    if (req.params.id) {
      rosterId = req.params.id;
    } else {
      const { year, month } = parseYearMonth(req.query.year, req.query.month);
      rosterId = String((await getOrCreateRoster(year, month))._id);
    }
    const filter: Record<string, unknown> = { roster: rosterId };
    if (req.query.severity) filter.severity = req.query.severity;
    if (req.query.type) filter.type = req.query.type;
    if (req.query.date) filter.date = req.query.date;
    if (req.query.brand) filter.brand = req.query.brand;
    if (req.query.process) filter.process = req.query.process;
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.pod) filter.pod = req.query.pod;
    if (req.query.resolved === 'false') filter.resolved = false;
    if (req.query.resolved === 'true') filter.resolved = true;
    const scopedFilter = { $and: [filter, await rosterEntryScope(req.user)] };
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Number(req.query.limit) || 100);
    const [items, total] = await Promise.all([
      SchedulingConflict.find(scopedFilter)
        .sort({ severity: 1, date: 1, type: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('brand', 'code name')
        .populate('process', 'code name')
        .populate('employee', 'empCode name')
        .populate('pod', 'code name')
        .lean(),
      SchedulingConflict.countDocuments(scopedFilter),
    ]);
    ok(res, items, { total, page, limit });
  } catch (e) {
    next(e);
  }
}

const entryPatchSchema = z.object({
  status: z.enum(['working', 'weeklyOff', 'leave', 'compOff', 'holiday', 'unavailable']).optional(),
  shiftCode: z.string().nullable().optional(),
  allocations: z
    .array(
      z.object({
        brandId: z.string().min(1),
        processId: z.string().min(1),
        workloadUnits: z.number().positive().max(4),
        asBackup: z.boolean().optional(),
      })
    )
    .optional(),
  locked: z.boolean().optional(),
  notes: z.string().max(500).optional(),
});

export async function patchEntry(req: Request, res: Response, next: NextFunction) {
  try {
    const patch = entryPatchSchema.parse(req.body);
    const result = await updateEntry(req.params.id, req.params.entryId, patch, req.user);
    ok(res, result);
  } catch (e) {
    next(e);
  }
}

const backupSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  brandId: z.string().min(1),
  processId: z.string().min(1),
  shiftCode: z.string().min(1),
  employeeId: z.string().min(1),
  asBackup: z.boolean().optional(),
});

export async function postBackup(req: Request, res: Response, next: NextFunction) {
  try {
    const input = backupSchema.parse(req.body);
    const result = await applyBackup(req.params.id, input, req.user);
    ok(res, result);
  } catch (e) {
    next(e);
  }
}

export async function postValidate(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await validateOnly(req.params.id);
    ok(res, result);
  } catch (e) {
    next(e);
  }
}

export async function postRevalidate(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await revalidateRoster(req.params.id, req.user, 'Manual revalidation');
    ok(res, result);
  } catch (e) {
    next(e);
  }
}

const statusSchema = z.object({
  status: z.enum(['draft', 'underReview', 'approved', 'published']),
  note: z.string().max(500).optional(),
});

export async function postStatus(req: Request, res: Response, next: NextFunction) {
  try {
    const { status, note } = statusSchema.parse(req.body);
    const roster = await transitionStatus(req.params.id, status, req.user, note ?? '');
    ok(res, roster);
  } catch (e) {
    next(e);
  }
}

const recommendSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  brandId: z.string().min(1),
  processId: z.string().min(1),
  shiftCode: z.string().min(1),
});

/** Backup recommendations for a specific gap (works with or without existing conflicts). */
export async function postRecommend(req: Request, res: Response, next: NextFunction) {
  try {
    const input = recommendSchema.parse(req.body);
    const { year, month } = parseYearMonth(req.query.year, req.query.month);
    const roster = await getOrCreateRoster(year, month);
    const entries = (await DailyRosterEntry.find({ roster: roster._id }).lean()).map((e) => ({
      date: e.date,
      employeeId: String(e.employee),
      status: e.status as 'working',
      shiftCode: e.shiftCode ?? null,
      allocations: (e.allocations ?? []).map((a) => ({
        brandId: String(a.brand),
        processId: String(a.process),
        workloadUnits: a.workloadUnits,
        asBackup: a.asBackup ?? false,
      })),
      locked: e.locked,
      source: (e.source as never) ?? 'generated',
    }));
    const ctx = await loadSchedContext(year, month);
    const candidates = recommendBackups(
      ctx,
      { ...input, required: 1, difficulty: 0 },
      entries as never,
      8
    );
    const empMap = new Map(ctx.employees.map((e) => [e.id, e]));
    let scoped = candidates;
    if (req.user?.role === 'podLead') {
      const leadPod = await podIdOfEmployee(req.user.employeeId);
      scoped = candidates.filter((c) => empMap.get(c.employeeId)?.podId === leadPod);
    }
    ok(
      res,
      scoped.map((c) => ({
        ...c,
        employee: empMap.get(c.employeeId)
          ? { id: c.employeeId, code: empMap.get(c.employeeId)!.code, name: empMap.get(c.employeeId)!.name }
          : null,
      }))
    );
  } catch (e) {
    next(e);
  }
}

export async function exportCsv(req: Request, res: Response, next: NextFunction) {
  try {
    const csv = await exportRosterCsv(req.params.id, req.user);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="roster-${req.params.id}.csv"`);
    res.send(csv);
  } catch (e) {
    next(e);
  }
}

export async function listRosters(_req: Request, res: Response, next: NextFunction) {
  try {
    const items = await MonthlyRoster.find({})
      .sort({ year: -1, month: -1 })
      .limit(36)
      .lean();
    ok(res, items);
  } catch (e) {
    next(e);
  }
}
