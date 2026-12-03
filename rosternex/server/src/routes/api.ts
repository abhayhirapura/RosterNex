import { Router } from 'express';
import {
  createAssignment,
  createBrand,
  createConfig,
  createEmployee,
  getEmployeeDetail,
  listAssignments,
  listBrands,
  listConfigs,
  listEmployees,
  removeAssignment,
  removeConfig,
  updateAssignment,
  updateBrand,
  updateConfig,
  updateEmployee,
} from '../controllers/managementController.js';
import {
  cancelOwnLeave,
  createCompOff,
  createLeave,
  decideCompOff,
  decideLeave,
  listCompOffs,
  listLeaves,
  listNotifications,
  markNotificationRead,
  markNotificationsRead,
} from '../controllers/leaveController.js';
import { getDashboard } from '../controllers/dashboardController.js';
import * as rosterCtrl from '../controllers/rosterController.js';
import { authenticate, requireManager, requireManagerOrLead, requirePrivateManager } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { z } from 'zod';
import { AuditLog } from '../models/Audit.js';
import { ok } from '../utils/response.js';

const router = Router();
router.use(authenticate);

/* Dashboard */
router.get('/dashboard', requireManagerOrLead, getDashboard);

/* Employees */
router.get('/employees', listEmployees);
router.get('/employees/:id', getEmployeeDetail);
router.post('/employees', requireManager, createEmployee);
router.put('/employees/:id', requireManager, updateEmployee);

/* Brands */
router.get('/brands', listBrands);
router.post('/brands', requireManager, createBrand);
router.put('/brands/:id', requireManager, updateBrand);

/* Brand-process configs */
router.get('/brand-processes', listConfigs);
router.post('/brand-processes', requireManager, createConfig);
router.put('/brand-processes/:id', requireManager, updateConfig);
router.delete('/brand-processes/:id', requirePrivateManager, removeConfig);

/* Assignments */
router.get('/assignments', listAssignments);
router.post('/assignments', requireManager, createAssignment);
router.put('/assignments/:id', requireManager, updateAssignment);
router.delete('/assignments/:id', requirePrivateManager, removeAssignment);

/* Leaves */
router.get('/leaves', listLeaves);
router.post('/leaves', validateBody(z.object({
  employee: z.string().min(1),
  type: z.enum(['planned', 'sick', 'unpaid', 'other']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  halfDayStart: z.boolean().optional(),
  halfDayEnd: z.boolean().optional(),
  reason: z.string().max(500).optional(),
})), createLeave);
router.post('/leaves/:id/cancel', cancelOwnLeave);
router.post('/leaves/:id/decision', requireManagerOrLead, decideLeave);

/* Comp-offs */
router.get('/comp-offs', listCompOffs);
router.post('/comp-offs', createCompOff);
router.post('/comp-offs/:id/decision', requireManagerOrLead, decideCompOff);

/* Notifications */
router.get('/notifications', listNotifications);
router.post('/notifications/read', markNotificationsRead);
router.post('/notifications/:id/read', markNotificationRead);

/* Rosters */
router.get('/rosters', rosterCtrl.listRosters);
router.get('/rosters/by-month', rosterCtrl.getRoster);
router.post('/rosters/generate', requireManager, rosterCtrl.generate);
router.get('/rosters/:id/conflicts', rosterCtrl.listConflicts);
router.patch('/rosters/:id/entries/:entryId', requireManagerOrLead, rosterCtrl.patchEntry);
router.post('/rosters/:id/backup', requireManagerOrLead, rosterCtrl.postBackup);
router.post('/rosters/:id/recommend', requireManagerOrLead, rosterCtrl.postRecommend);
router.post('/rosters/:id/validate', requireManagerOrLead, rosterCtrl.postValidate);
router.post('/rosters/:id/revalidate', requireManagerOrLead, rosterCtrl.postRevalidate);
router.post('/rosters/:id/status', requireManagerOrLead, rosterCtrl.postStatus);
router.get('/rosters/:id/export', rosterCtrl.exportCsv);

/* Audit log (manager) */
router.get('/audit', requireManager, async (req, res, next) => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Number(req.query.limit) || 50);
    const filter: Record<string, unknown> = {};
    if (req.query.entity) filter.entity = req.query.entity;
    if (req.query.action) filter.action = { $regex: String(req.query.action), $options: 'i' };
    const [items, total] = await Promise.all([
      AuditLog.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      AuditLog.countDocuments(filter),
    ]);
    ok(res, items, { total, page, limit });
  } catch (e) {
    next(e);
  }
});

export default router;
