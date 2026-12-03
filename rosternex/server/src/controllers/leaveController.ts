import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CompOff, Employee, LeaveRequest, Notification, User } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import { audit } from '../services/auditService.js';
import { revalidateRoster } from '../services/rosterService.js';
import { assertCanManageEmployee, rosterEntryScope } from '../services/accessService.js';
import { daysInMonth, isValidDateString, pad2 } from '../scheduling/dateUtils.js';
import type { AuthUser } from '../middleware/auth.js';
import mongoose from 'mongoose';

function oid(id?: string | null): mongoose.Types.ObjectId | null {
  return id ? new mongoose.Types.ObjectId(id) : null;
}
import { MonthlyRoster } from '../models/Roster.js';

const leaveSchema = z.object({
  employee: z.string().min(1),
  type: z.enum(['planned', 'sick', 'unpaid', 'other']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  halfDayStart: z.boolean().optional(),
  halfDayEnd: z.boolean().optional(),
  reason: z.string().max(500).optional(),
});

async function revalidateRostersForRange(startDate: string, endDate: string, summary: string) {
  const rosters = await MonthlyRoster.find({ status: { $ne: 'published' } });
  for (const r of rosters) {
    const prefix = `${r.year}-${pad2(r.month)}-`;
    const first = `${prefix}01`;
    const last = `${prefix}${pad2(daysInMonth(r.year, r.month))}`;
    if (first <= endDate && last >= startDate) {
      await revalidateRoster(String(r._id), undefined, summary).catch(() => undefined);
    }
  }
}

function assertValidRange(startDate: string, endDate: string): void {
  if (!isValidDateString(startDate) || !isValidDateString(endDate)) {
    throw AppError.badRequest('Dates must be valid calendar dates (YYYY-MM-DD)');
  }
  if (endDate < startDate) throw AppError.badRequest('endDate must be >= startDate');
}

function assertSelfOrManager(user: AuthUser | undefined, employeeId: string, message: string): void {
  if (user?.role !== 'employee') return;
  if (!user.employeeId || employeeId !== user.employeeId) throw AppError.forbidden(message);
}

export async function listLeaves(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.from) filter.endDate = { $gte: String(req.query.from) };
    if (req.query.to) filter.startDate = { $lte: String(req.query.to) };
    const items = await LeaveRequest.find({ $and: [filter, await rosterEntryScope(req.user)] })
      .populate('employee', 'empCode name pod')
      .sort({ startDate: -1 })
      .limit(200)
      .lean();
    ok(res, items, { total: items.length });
  } catch (e) {
    next(e);
  }
}

export async function createLeave(req: Request, res: Response, next: NextFunction) {
  try {
    const body = leaveSchema.parse(req.body);
    assertValidRange(body.startDate, body.endDate);
    assertSelfOrManager(req.user, body.employee, 'Employees can only request their own leave');
    if (req.user?.role === 'podLead') await assertCanManageEmployee(req.user, body.employee);
    const employee = await Employee.findById(body.employee).lean();
    if (!employee) throw AppError.badRequest('Employee not found');
    const doc = await LeaveRequest.create({ ...body, status: 'pending' });
    await audit(req.user, 'leave.request', 'LeaveRequest', String(doc._id), null, doc.toObject());
    ok(res, doc, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function decideLeave(req: Request, res: Response, next: NextFunction) {
  try {
    const body = z
      .object({ status: z.enum(['approved', 'rejected', 'cancelled']), note: z.string().max(500).optional() })
      .parse(req.body);
    const leave = await LeaveRequest.findById(req.params.id);
    if (!leave) throw AppError.notFound('Leave not found');
    if (leave.status !== 'pending') throw AppError.conflict(`Leave already ${leave.status}`);
    if (
      body.status === 'approved' &&
      req.user?.role !== 'operationsManager' &&
      req.user?.employeeId &&
      String(leave.employee) === req.user.employeeId
    ) {
      throw AppError.forbidden('You cannot approve your own leave');
    }
    await assertCanManageEmployee(req.user, String(leave.employee));
    leave.status = body.status;
    leave.decidedBy = oid(req.user?.id);
    leave.decidedAt = new Date();
    leave.decisionNote = body.note ?? '';
    await leave.save();

    if (body.status === 'approved') {
      const accounts = await User.find({ employee: leave.employee, active: true }).select('_id').lean();
      await Notification.insertMany(accounts.map((account) => ({
        user: account._id,
        title: 'Leave approved',
        body: `Your leave from ${leave.startDate} to ${leave.endDate} was approved.`,
        type: 'leave',
        link: '/leaves',
      })));
      await revalidateRostersForRange(
        leave.startDate,
        leave.endDate,
        `Leave approved for ${leave.startDate}..${leave.endDate}`
      );
    }
    await audit(req.user, `leave.${body.status}`, 'LeaveRequest', String(leave._id), null, leave.toObject());
    ok(res, leave);
  } catch (e) {
    next(e);
  }
}

export async function cancelOwnLeave(req: Request, res: Response, next: NextFunction) {
  try {
    const leave = await LeaveRequest.findOneAndUpdate(
      { _id: req.params.id, employee: req.user?.employeeId ?? null, status: 'pending' },
      { $set: { status: 'cancelled', decidedBy: oid(req.user?.id), decidedAt: new Date() } },
      { new: true },
    );
    if (!leave) throw AppError.notFound('Pending leave request not found');
    await audit(req.user, 'leave.cancelled', 'LeaveRequest', String(leave._id), { status: 'pending' }, leave.toObject());
    ok(res, leave);
  } catch (error) { next(error); }
}

const compSchema = z.object({
  employee: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reason: z.string().max(500).optional(),
  againstLeave: z.string().nullable().optional(),
});

export async function listCompOffs(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.status) filter.status = req.query.status;
    const items = await CompOff.find({ $and: [filter, await rosterEntryScope(req.user)] })
      .populate('employee', 'empCode name')
      .sort({ date: -1 })
      .limit(200)
      .lean();
    ok(res, items, { total: items.length });
  } catch (e) {
    next(e);
  }
}

export async function createCompOff(req: Request, res: Response, next: NextFunction) {
  try {
    const body = compSchema.parse(req.body);
    if (!isValidDateString(body.date)) {
      throw AppError.badRequest('date must be a valid calendar date (YYYY-MM-DD)');
    }
    assertSelfOrManager(req.user, body.employee, 'Employees can only request their own comp-off');
    if (req.user?.role === 'podLead') await assertCanManageEmployee(req.user, body.employee);
    const employee = await Employee.findById(body.employee).lean();
    if (!employee) throw AppError.badRequest('Employee not found');
    const doc = await CompOff.create({ ...body, status: 'pending' });
    await audit(req.user, 'compoff.request', 'CompOff', String(doc._id), null, doc.toObject());
    ok(res, doc, undefined, 201);
  } catch (e) {
    next(e);
  }
}

export async function decideCompOff(req: Request, res: Response, next: NextFunction) {
  try {
    const body = z.object({ status: z.enum(['approved', 'rejected', 'cancelled']) }).parse(req.body);
    const doc = await CompOff.findById(req.params.id);
    if (!doc) throw AppError.notFound('Comp-off not found');
    if (doc.status !== 'pending') throw AppError.conflict(`Comp-off already ${doc.status}`);
    if (
      body.status === 'approved' &&
      req.user?.role !== 'operationsManager' &&
      req.user?.employeeId &&
      String(doc.employee) === req.user.employeeId
    ) {
      throw AppError.forbidden('You cannot approve your own comp-off');
    }
    await assertCanManageEmployee(req.user, String(doc.employee));
    doc.status = body.status;
    doc.decidedBy = oid(req.user?.id);
    doc.decidedAt = new Date();
    await doc.save();
    if (body.status === 'approved') {
      await revalidateRostersForRange(doc.date, doc.date, `Comp-off approved for ${doc.date}`);
    }
    await audit(req.user, `compoff.${body.status}`, 'CompOff', String(doc._id), null, doc.toObject());
    ok(res, doc);
  } catch (e) {
    next(e);
  }
}

/* Notifications */

export async function listNotifications(req: Request, res: Response, next: NextFunction) {
  try {
    const items = await Notification.find({ user: req.user!.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const unread = await Notification.countDocuments({ user: req.user!.id, read: false });
    ok(res, items, { unread });
  } catch (e) {
    next(e);
  }
}

export async function markNotificationsRead(req: Request, res: Response, next: NextFunction) {
  try {
    await Notification.updateMany({ user: req.user!.id, read: false }, { read: true });
    ok(res, { success: true });
  } catch (e) {
    next(e);
  }
}

export async function markNotificationRead(req: Request, res: Response, next: NextFunction) {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user!.id },
      { $set: { read: true } },
      { new: true },
    );
    if (!notification) throw AppError.notFound('Notification not found');
    ok(res, { read: notification.read });
  } catch (error) {
    next(error);
  }
}
