import type { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { CompOff, LeaveRequest, Notification } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { ok } from '../utils/response.js';
import { audit } from '../services/auditService.js';
import { revalidateRoster } from '../services/rosterService.js';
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

async function revalidateActiveRoster(summary: string) {
  const roster = await MonthlyRoster.findOne({ status: { $ne: 'published' } }).sort({
    year: -1,
    month: -1,
  });
  if (roster) await revalidateRoster(String(roster._id), undefined, summary).catch(() => undefined);
}

export async function listLeaves(req: Request, res: Response, next: NextFunction) {
  try {
    const filter: Record<string, unknown> = {};
    if (req.query.employee) filter.employee = req.query.employee;
    if (req.query.status) filter.status = req.query.status;
    if (req.query.from) filter.endDate = { $gte: String(req.query.from) };
    if (req.query.to) filter.startDate = { $lte: String(req.query.to) };
    const items = await LeaveRequest.find(filter)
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
    if (body.endDate < body.startDate) throw AppError.badRequest('endDate must be >= startDate');
    const doc = await LeaveRequest.create({ ...body, status: 'pending' });
    await audit(req.user, 'leave.request', 'LeaveRequest', String(doc._id), null, doc.toObject());
    if (req.user?.role === 'operationsManager' || req.user?.role === 'podLead') {
      // managers creating leave on behalf still go through approval explicitly
    }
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
    if (body.status === 'approved' && req.user?.role === 'employee') {
      throw AppError.forbidden('Employees cannot approve their own leave');
    }
    leave.status = body.status;
    leave.decidedBy = oid(req.user?.id);
    leave.decidedAt = new Date();
    leave.decisionNote = body.note ?? '';
    await leave.save();

    if (body.status === 'approved') {
      await Notification.create({
        user: leave.employee,
        title: 'Leave approved',
        body: `Your leave from ${leave.startDate} to ${leave.endDate} was approved.`,
        type: 'leave',
        link: '/leave',
      }).catch(() => undefined);
      await revalidateActiveRoster(`Leave approved for ${leave.startDate}..${leave.endDate}`);
    }
    await audit(req.user, `leave.${body.status}`, 'LeaveRequest', String(leave._id), null, leave.toObject());
    ok(res, leave);
  } catch (e) {
    next(e);
  }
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
    const items = await CompOff.find(filter)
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
    doc.status = body.status;
    doc.decidedBy = oid(req.user?.id);
    doc.decidedAt = new Date();
    await doc.save();
    if (body.status === 'approved') {
      await revalidateActiveRoster(`Comp-off approved for ${doc.date}`);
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
