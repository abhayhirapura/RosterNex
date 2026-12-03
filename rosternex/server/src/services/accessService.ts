import { Employee } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import type { AuthUser } from '../middleware/auth.js';

/** Resolve the pod of the employee linked to a user account. */
export async function podIdOfEmployee(employeeId?: string | null): Promise<string | null> {
  if (!employeeId) return null;
  const emp = await Employee.findById(employeeId).select('pod').lean();
  return emp?.pod ? String(emp.pod) : null;
}

/**
 * Access control for employee-scoped mutations.
 * Operations managers may manage anyone; pod leads only employees in their own pod.
 */
export async function assertCanManageEmployee(
  user: AuthUser | undefined,
  employeeId: string
): Promise<void> {
  if (!user) throw AppError.unauthorized();
  if (user.role === 'operationsManager') return;
  if (user.role !== 'podLead') throw AppError.forbidden('Insufficient role');
  const [leadPod, emp] = await Promise.all([
    podIdOfEmployee(user.employeeId),
    Employee.findById(employeeId).select('pod').lean(),
  ]);
  if (!leadPod || !emp || String(emp.pod) !== leadPod) {
    throw AppError.forbidden('Pod leads can only manage employees in their own pod');
  }
}
