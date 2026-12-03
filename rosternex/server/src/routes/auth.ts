import { Router } from 'express';
import { z } from 'zod';
import { login, me, createUser } from '../services/authService.js';
import { authenticate, requirePrivateManager } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { authLimiter } from '../middleware/rateLimit.js';
import { ok } from '../utils/response.js';
import { audit } from '../services/auditService.js';

const router = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', authLimiter, validateBody(loginSchema), async (req, res, next) => {
  try {
    const result = await login(req.body.email, req.body.password);
    await audit({ id: result.user.id, email: result.user.email, role: result.user.role }, 'login', 'User', result.user.id);
    ok(res, result);
  } catch (e) {
    next(e);
  }
});

router.get('/me', authenticate, async (req, res, next) => {
  try {
    ok(res, await me(req.user!.id));
  } catch (e) {
    next(e);
  }
});

const createSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(2),
  role: z.enum(['operationsManager', 'podLead', 'employee']),
  employeeId: z.string().optional().nullable(),
});

router.post('/users', authenticate, requirePrivateManager, validateBody(createSchema), async (req, res, next) => {
  try {
    const user = await createUser(req.body);
    await audit(req.user, 'user.create', 'User', user.id, null, user);
    ok(res, user, undefined, 201);
  } catch (e) {
    next(e);
  }
});

export default router;
