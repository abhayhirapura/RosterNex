import { assertCanManageEmployee, rosterEntryScope } from '../services/accessService.js';
import { Router } from 'express';
import { z } from 'zod';
import {
  EmployeeAvailability,
  EmployeePreference,
  Pod,
  Process,
  PublicHoliday,
  Shift,
  Skill,
  WeeklyOffRule,
  EmployeeSkill,
} from '../models/index.js';
import { makeCrud } from '../services/crudFactory.js';
import { validateBody } from '../middleware/validate.js';
import { ok } from '../utils/response.js';
import { authenticate, requireManager, requireManagerOrLead, requirePrivateManager } from '../middleware/auth.js';
import { audit } from '../services/auditService.js';
import type { Request, Response, NextFunction } from 'express';
import { AppError } from '../utils/errors.js';

const router = Router();
router.use(authenticate);

/* Pods */
const podCrud = makeCrud(Pod, { entity: 'pod', searchFields: ['name', 'code'], populate: ['lead'] });
router.get('/pods', podCrud.list);
router.get('/pods/:id', podCrud.getOne);
router.post('/pods', requireManager, validateBody(z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2),
  description: z.string().optional(),
  lead: z.string().nullable().optional(),
  active: z.boolean().optional(),
})), podCrud.create);
router.put('/pods/:id', requireManager, podCrud.update);
router.delete('/pods/:id', requirePrivateManager, podCrud.remove);

/* Processes */
const procCrud = makeCrud(Process, { entity: 'process', searchFields: ['name', 'code'], populate: ['requiredSkills'] });
router.get('/processes', procCrud.list);
router.get('/processes/:id', procCrud.getOne);
router.post('/processes', requireManager, validateBody(z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2),
  description: z.string().optional(),
  requiredSkills: z.array(z.string()).optional(),
  requireAllSkills: z.boolean().optional(),
  defaultShift: z.string().optional(),
  defaultMinStaffing: z.number().min(1).max(20).optional(),
  workloadUnits: z.number().min(0.1).max(4).optional(),
  status: z.enum(['active', 'inactive']).optional(),
  notes: z.string().optional(),
})), procCrud.create);
router.put('/processes/:id', requireManager, procCrud.update);
router.delete('/processes/:id', requirePrivateManager, procCrud.remove);

/* Skills */
router.get('/skills', async (_req, res, next) => {
  try {
    const items = await Skill.find({}).sort({ code: 1 }).lean();
    ok(res, items, { total: items.length });
  } catch (e) { next(e); }
});
router.post('/skills', requireManager, validateBody(z.object({
  code: z.string().min(2),
  name: z.string().min(2),
  description: z.string().optional(),
})), async (req, res, next) => {
  try {
    const doc = await Skill.create(req.body);
    await audit(req.user, 'skill.create', 'Skill', String(doc._id), null, doc.toObject());
    ok(res, doc, undefined, 201);
  } catch (e) { next(e); }
});

/* Shifts */
const shiftCrud = makeCrud(Shift, { entity: 'shift', searchFields: ['name', 'code'], defaultSort: { order: 1 } });
router.get('/shifts', shiftCrud.list);
router.post('/shifts', requireManager, validateBody(z.object({
  code: z.string().min(2).max(10),
  name: z.string().min(2),
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  overnight: z.boolean().optional(),
  compatibleWith: z.array(z.string()).optional(),
  active: z.boolean().optional(),
  order: z.number().optional(),
  notes: z.string().optional(),
})), shiftCrud.create);
router.put('/shifts/:id', requireManager, shiftCrud.update);
router.delete('/shifts/:id', requirePrivateManager, shiftCrud.remove);

/* Public holidays */
const holidayCrud = makeCrud(PublicHoliday, { entity: 'holiday', searchFields: ['name', 'date'], populate: ['brand'] });
router.get('/holidays', holidayCrud.list);
router.post('/holidays', requireManager, validateBody(z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  name: z.string().min(2),
  brand: z.string().nullable().optional(),
  country: z.string().optional(),
  active: z.boolean().optional(),
})), holidayCrud.create);
router.put('/holidays/:id', requireManager, holidayCrud.update);
router.delete('/holidays/:id', requirePrivateManager, holidayCrud.remove);

/* Employee availability */
router.get('/availability', async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    const items = await EmployeeAvailability.find({ $and: [filter, await rosterEntryScope(req.user)] }).populate('employee', 'empCode name').lean();
    ok(res, items, { total: items.length });
  } catch (e) { next(e); }
});
router.put('/availability/:employeeId', requireManagerOrLead, validateBody(z.object({
  availableWeekdays: z.array(z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])).optional(),
  exceptions: z.array(z.object({
    date: z.string().optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    available: z.boolean(),
    reason: z.string().optional(),
  })).optional(),
  preferredStart: z.string().optional(),
  preferredEnd: z.string().optional(),
  active: z.boolean().optional(),
})), async (req, res, next) => {
  try {
    await assertCanManageEmployee(req.user, req.params.employeeId);
    const doc = await EmployeeAvailability.findOneAndUpdate(
      { employee: req.params.employeeId },
      { $set: { ...req.body, employee: req.params.employeeId } },
      { new: true, upsert: true, runValidators: true }
    );
    await audit(req.user, 'availability.update', 'EmployeeAvailability', req.params.employeeId, null, req.body);
    ok(res, doc);
  } catch (e) { next(e); }
});

/* Weekly off rules */
router.get('/weekly-off-rules', async (_req, res, next) => {
  try {
    const items = await WeeklyOffRule.find({}).populate('employee', 'empCode name').lean();
    ok(res, items, { total: items.length });
  } catch (e) { next(e); }
});
router.post('/weekly-off-rules', requireManager, validateBody(z.object({
  scope: z.enum(['global', 'employee']).optional(),
  employee: z.string().nullable().optional(),
  offDay: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']),
  mandatory: z.boolean().optional(),
  minRestDaysPerWeek: z.number().min(0).max(3).optional(),
  active: z.boolean().optional(),
  notes: z.string().optional(),
})), async (req, res, next) => {
  try {
    const doc = await WeeklyOffRule.create(req.body);
    await audit(req.user, 'weeklyOffRule.create', 'WeeklyOffRule', String(doc._id), null, doc.toObject());
    ok(res, doc, undefined, 201);
  } catch (e) { next(e); }
});
router.put('/weekly-off-rules/:id', requireManager, async (req, res, next) => {
  try {
    const doc = await WeeklyOffRule.findByIdAndUpdate(req.params.id, req.body, { new: true });
    if (!doc) throw AppError.notFound('Rule not found');
    ok(res, doc);
  } catch (e) { next(e); }
});
router.delete('/weekly-off-rules/:id', requirePrivateManager, async (req, res, next) => {
  try {
    await WeeklyOffRule.findByIdAndDelete(req.params.id);
    ok(res, { id: req.params.id, deleted: true });
  } catch (e) { next(e); }
});

/* Employee preferences */
router.get('/preferences', async (req, res, next) => {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    const items = await EmployeePreference.find({ $and: [filter, await rosterEntryScope(req.user)] })
      .populate('employee', 'empCode name')
      .populate('preferredBrands', 'code name')
      .populate('avoidBrands', 'code name')
      .lean();
    ok(res, items, { total: items.length });
  } catch (e) { next(e); }
});
router.put('/preferences/:employeeId', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = z.object({
      preferredOffDay: z.enum(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun', '']).optional(),
      preferredShift: z.string().optional(),
      preferredBrands: z.array(z.string()).optional(),
      avoidBrands: z.array(z.string()).optional(),
      notes: z.string().optional(),
    }).parse(req.body);
    const isSelf = req.user?.employeeId === req.params.employeeId;
    if (!isSelf) await assertCanManageEmployee(req.user, req.params.employeeId);
    const doc = await EmployeePreference.findOneAndUpdate(
      { employee: req.params.employeeId },
      { $set: { ...body, employee: req.params.employeeId } },
      { new: true, upsert: true, runValidators: true }
    );
    ok(res, doc);
  } catch (e) { next(e); }
});

/* Employee skills bulk set */
router.put('/employees/:id/skills', requireManager, validateBody(z.object({
  skills: z.array(z.string()),
})), async (req, res, next) => {
  try {
    await EmployeeSkill.deleteMany({ employee: req.params.id });
    if (req.body.skills.length) {
      await EmployeeSkill.insertMany(
        req.body.skills.map((s: string) => ({ employee: req.params.id, skill: s })),
        { ordered: false }
      );
    }
    ok(res, { skills: req.body.skills });
  } catch (e) { next(e); }
});

export default router;
