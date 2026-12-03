import { rosterEntryScope, visibleEmployees } from '../services/accessService.js';
import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import {
  Brand,
  BrandProcessConfig,
  DailyRosterEntry,
  Employee,
  EmployeeSkill,
  LeaveRequest,
  MonthlyRoster,
  Process,
  ResourceAssignment,
} from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import { audit } from '../services/auditService.js';
import { revalidateRoster } from '../services/rosterService.js';

/* ---------------- Employees ---------------- */

const employeeSchema = z.object({
  empCode: z.string().min(2).max(20),
  name: z.string().min(2),
  email: z.string().email(),
  phone: z.string().optional(),
  pod: z.string().min(1),
  jobTitle: z.string().optional(),
  status: z.enum(['active', 'inactive']).optional(),
  dailyCapacity: z.number().min(0.1).max(4).optional(),
  weeklyOffType: z.enum(['fixed', 'rotating', 'custom']).optional(),
  weeklyOffDay: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']).optional(),
  weeklyOffAnchor: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']).optional(),
  crossPodEligible: z.boolean().optional(),
  preferredShift: z.string().optional(),
  maxBrandsPerDay: z.number().min(1).max(6).optional(),
  maxProcessesPerDay: z.number().min(1).max(8).optional(),
  workingHours: z.object({ start: z.string(), end: z.string() }).optional(),
  skills: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export async function listEmployees(req: Request, res: Response, next: NextFunction) {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(200, Number(req.query.limit) || 50);
    const filter: Record<string, unknown> = {};
    if (req.query.pod) filter.pod = req.query.pod;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.active === 'true') filter.status = 'active';
    if (req.query.search) {
      const rx = { $regex: String(req.query.search), $options: 'i' };
      filter.$or = [{ name: rx }, { empCode: rx }, { email: rx }];
    }
    const scopedFilter = { $and: [filter, await visibleEmployees(req.user)] };
    const [items, total] = await Promise.all([
      Employee.find(scopedFilter)
        .populate('pod', 'code name')
        .populate('skills', 'code name')
        .sort({ empCode: 1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Employee.countDocuments(scopedFilter),
    ]);
    ok(res, items, { total, page, limit });
  } catch (e) {
    next(e);
  }
}

export async function createEmployee(req: Request, res: Response, next: NextFunction) {
  try {
    const body = employeeSchema.parse(req.body);
    const { skills, ...rest } = body;
    const emp = await Employee.create({ ...rest, skills: skills ?? [] });
    if (skills?.length) {
      await EmployeeSkill.insertMany(
        skills.map((s) => ({ employee: emp._id, skill: s })),
        { ordered: false }
      ).catch(() => undefined);
    }
    await audit(req.user, 'employee.create', 'Employee', String(emp._id), null, emp.toObject());
    ok(res, emp, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function updateEmployee(req: Request, res: Response, next: NextFunction) {
  try {
    const body = employeeSchema.partial().parse(req.body);
    const before = await Employee.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Employee not found');
    const { skills, ...rest } = body;
    const emp = await Employee.findByIdAndUpdate(req.params.id, rest, {
      new: true,
      runValidators: true,
    });
    if (skills) {
      await EmployeeSkill.deleteMany({ employee: req.params.id });
      if (skills.length) {
        await EmployeeSkill.insertMany(
          skills.map((s) => ({ employee: req.params.id, skill: s })),
          { ordered: false }
        ).catch(() => undefined);
      }
      await emp?.set('skills', skills);
      await emp?.save();
    }
    await audit(req.user, 'employee.update', 'Employee', req.params.id, before, emp?.toObject());
    ok(res, emp);
  } catch (e) {
    next(e);
  }
}

export async function getEmployeeDetail(req: Request, res: Response, next: NextFunction) {
  try {
    const emp = await Employee.findOne({ $and: [{ _id: req.params.id }, await visibleEmployees(req.user)] })
      .populate('pod', 'code name')
      .populate('skills', 'code name')
      .lean();
    if (!emp) throw AppError.notFound('Employee not found');
    const [assignments, leaves, compOffs, prefs] = await Promise.all([
      ResourceAssignment.find({ employee: req.params.id })
        .populate('brand', 'code name')
        .populate('process', 'code name')
        .lean(),
      LeaveRequest.find({ employee: req.params.id }).sort({ startDate: -1 }).limit(50).lean(),
      (await import('../models/Leave.js')).CompOff.find({ employee: req.params.id })
        .sort({ date: -1 })
        .limit(50)
        .lean(),
      (await import('../models/Availability.js')).EmployeePreference.findOne({
        employee: req.params.id,
      }).lean(),
    ]);
    const roster = await MonthlyRoster.findOne({}).sort({ year: -1, month: -1 });
    let schedule: unknown[] = [];
    if (roster) {
      schedule = await DailyRosterEntry.find({ roster: roster._id, employee: req.params.id })
        .sort({ date: 1 })
        .lean();
    }
    ok(res, { employee: emp, assignments, leaves, compOffs, preferences: prefs, currentRosterEntries: schedule });
  } catch (e) {
    next(e);
  }
}

/* ---------------- Brands ---------------- */

const brandSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2),
  client: z.string().optional(),
  pod: z.string().nullable().optional(),
  calendarType: z.enum(['A', 'B', 'C']).optional(),
  customWorkingWeekdays: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).optional(),
  dateExceptions: z
    .array(
      z.object({
        date: z.string(),
        closed: z.boolean().optional(),
        open: z.boolean().optional(),
        reason: z.string().optional(),
      })
    )
    .optional(),
  status: z.enum(['active', 'inactive']).optional(),
  notes: z.string().optional(),
});

export async function listBrands(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.status) filter.status = req.query.status;
    if (req.query.search) {
      const rx = { $regex: String(req.query.search), $options: 'i' };
      filter.$or = [{ name: rx }, { code: rx }, { client: rx }];
    }
    const items = await Brand.find(filter).populate('pod', 'code name').sort({ code: 1 }).lean();
    ok(res, items, { total: items.length });
  } catch (e) {
    next(e);
  }
}

export async function createBrand(req: Request, res: Response, next: NextFunction) {
  try {
    const body = brandSchema.parse(req.body);
    const brand = await Brand.create(body);
    await audit(req.user, 'brand.create', 'Brand', String(brand._id), null, brand.toObject());
    ok(res, brand, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function updateBrand(req: Request, res: Response, next: NextFunction) {
  try {
    const body = brandSchema.partial().parse(req.body);
    const before = await Brand.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Brand not found');
    const brand = await Brand.findByIdAndUpdate(req.params.id, body, { new: true, runValidators: true });
    await audit(req.user, 'brand.update', 'Brand', req.params.id, before, brand?.toObject());
    await triggerRevalidation(`Brand ${brand?.code} updated`);
    ok(res, brand);
  } catch (e) {
    next(e);
  }
}

async function triggerRevalidation(summary: string): Promise<void> {
  const roster = await MonthlyRoster.findOne({}).sort({ year: -1, month: -1 });
  if (roster && roster.status !== 'published') {
    await revalidateRoster(String(roster._id), undefined, summary).catch(() => undefined);
  }
}

/* ---------------- Brand-process configs (coverage requirements) ---------------- */

const configSchema = z.object({
  brand: z.string().min(1),
  process: z.string().min(1),
  active: z.boolean().optional(),
  calendarType: z.enum(['A', 'B', 'C', '']).optional(),
  customWorkingWeekdays: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).optional(),
  dateExceptions: z
    .array(
      z.object({
        date: z.string(),
        closed: z.boolean().optional(),
        open: z.boolean().optional(),
        minStaffing: z.number().nullable().optional(),
        reason: z.string().optional(),
      })
    )
    .optional(),
  defaultMinStaffing: z.number().min(0).max(20).optional(),
  minStaffingByWeekday: z
    .object({
      mon: z.number().nullable().optional(),
      tue: z.number().nullable().optional(),
      wed: z.number().nullable().optional(),
      thu: z.number().nullable().optional(),
      fri: z.number().nullable().optional(),
      sat: z.number().nullable().optional(),
      sun: z.number().nullable().optional(),
    })
    .optional(),
  shiftRequirements: z
    .array(z.object({ shiftCode: z.string(), minStaffing: z.number().min(0).max(20) }))
    .optional(),
  notes: z.string().optional(),
});

export async function listConfigs(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.brand) filter.brand = req.query.brand;
    if (req.query.process) filter.process = req.query.process;
    const items = await BrandProcessConfig.find(filter)
      .populate('brand', 'code name calendarType')
      .populate('process', 'code name defaultShift defaultMinStaffing')
      .sort({ createdAt: -1 })
      .lean();
    ok(res, items, { total: items.length });
  } catch (e) {
    next(e);
  }
}

export async function createConfig(req: Request, res: Response, next: NextFunction) {
  try {
    const body = configSchema.parse(req.body);
    const exists = await BrandProcessConfig.findOne({ brand: body.brand, process: body.process });
    if (exists) throw AppError.conflict('Configuration for this brand-process already exists');
    const config = await BrandProcessConfig.create(body);
    await audit(req.user, 'config.create', 'BrandProcessConfig', String(config._id), null, config.toObject());
    await triggerRevalidation('Brand-process coverage config created');
    ok(res, config, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function updateConfig(req: Request, res: Response, next: NextFunction) {
  try {
    const body = configSchema.partial().parse(req.body);
    const before = await BrandProcessConfig.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Config not found');
    const config = await BrandProcessConfig.findByIdAndUpdate(req.params.id, body, {
      new: true,
      runValidators: true,
    });
    await audit(req.user, 'config.update', 'BrandProcessConfig', req.params.id, before, config?.toObject());
    await triggerRevalidation('Brand-process coverage config updated');
    ok(res, config);
  } catch (e) {
    next(e);
  }
}

export async function removeConfig(req: Request, res: Response, next: NextFunction) {
  try {
    const before = await BrandProcessConfig.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Config not found');
    await BrandProcessConfig.findByIdAndDelete(req.params.id);
    await audit(req.user, 'config.delete', 'BrandProcessConfig', req.params.id, before, null);
    await triggerRevalidation('Brand-process coverage config removed');
    ok(res, { id: req.params.id, deleted: true });
  } catch (e) {
    next(e);
  }
}

/* ---------------- Resource assignments ---------------- */

const assignmentSchema = z.object({
  employee: z.string().min(1),
  brand: z.string().min(1),
  process: z.string().nullable().optional(),
  type: z.enum(['primary', 'backup']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  workloadAllocation: z.number().min(0.05).max(1).optional(),
  active: z.boolean().optional(),
  notes: z.string().optional(),
});

export async function listAssignments(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.brand) filter.brand = req.query.brand;
    if (req.query.process) filter.process = req.query.process;
    if (req.query.type) filter.type = req.query.type;
    const items = await ResourceAssignment.find({ $and: [filter, await rosterEntryScope(req.user)] })
      .populate('employee', 'empCode name status')
      .populate('brand', 'code name')
      .populate('process', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    ok(res, items, { total: items.length });
  } catch (e) {
    next(e);
  }
}

export async function createAssignment(req: Request, res: Response, next: NextFunction) {
  try {
    const body = assignmentSchema.parse(req.body);
    const [emp, brand] = await Promise.all([
      Employee.findById(body.employee),
      Brand.findById(body.brand),
    ]);
    if (!emp || !brand) throw AppError.badRequest('Invalid employee or brand reference');
    if (body.process) {
      const proc = await Process.findById(body.process);
      if (!proc) throw AppError.badRequest('Invalid process reference');
    }
    const dup = await ResourceAssignment.findOne({
      employee: body.employee,
      brand: body.brand,
      process: body.process ?? null,
      type: body.type ?? 'primary',
      startDate: body.startDate,
    });
    if (dup) throw AppError.conflict('Duplicate assignment already exists');
    const doc = await ResourceAssignment.create(body);
    await audit(req.user, 'assignment.create', 'ResourceAssignment', String(doc._id), null, doc.toObject());
    await triggerRevalidation('Resource assignment created');
    ok(res, doc, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function updateAssignment(req: Request, res: Response, next: NextFunction) {
  try {
    const body = assignmentSchema.partial().parse(req.body);
    const before = await ResourceAssignment.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Assignment not found');
    const doc = await ResourceAssignment.findByIdAndUpdate(req.params.id, body, { new: true });
    await audit(req.user, 'assignment.update', 'ResourceAssignment', req.params.id, before, doc?.toObject());
    await triggerRevalidation('Resource assignment updated');
    ok(res, doc);
  } catch (e) {
    next(e);
  }
}

export async function removeAssignment(req: Request, res: Response, next: NextFunction) {
  try {
    const before = await ResourceAssignment.findById(req.params.id).lean();
    if (!before) throw AppError.notFound('Assignment not found');
    await ResourceAssignment.findByIdAndDelete(req.params.id);
    await audit(req.user, 'assignment.delete', 'ResourceAssignment', req.params.id, before, null);
    await triggerRevalidation('Resource assignment removed');
    ok(res, { id: req.params.id, deleted: true });
  } catch (e) {
    next(e);
  }
}
