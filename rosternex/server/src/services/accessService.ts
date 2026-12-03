import { Employee } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import type { AuthUser } from '../middleware/auth.js';

/** Resolve the pod of the employee linked to a user account. */
export async function podIdOfEmployee(employeeId?: string | null): Promise<string | null> {
  if (!employeeId) return null;
  const emp = await Employee.findById(employeeId).select('pod').lean();
  return emp?.pod ? String(emp.pod) : null;
}

/** Resolve the employee records visible to a roster viewer. */
export async function visibleEmployees(user: AuthUser | undefined) {
  if (!user) throw AppError.unauthorized();
  if (user.role === 'operationsManager') return {};
  if (user.role === 'podLead') {
    const pod = await podIdOfEmployee(user.employeeId);
    return pod ? { pod } : { _id: null };
  }
  return { _id: user.employeeId ?? null };
}

export async function rosterEntryScope(user: AuthUser | undefined) {
  const scope = await visibleEmployees(user);
  if (user?.role === 'operationsManager') return {};
  const employees = await Employee.find(scope).select('_id').lean();
  return { employee: { $in: employees.map((employee) => employee._id) } };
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
