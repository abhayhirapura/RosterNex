import type { Request, Response, NextFunction } from 'express';
import {
  Brand,
  DailyRosterEntry,
  Employee,
  LeaveRequest,
  MonthlyRoster,
  Pod,
  PublicHoliday,
  SchedulingConflict,
} from '../models/index.js';
import { loadSchedContext } from '../scheduling/context.js';
import { assessCoverage, summarizeCoverage } from '../scheduling/validation.js';
import { engineEntryFromDoc } from '../services/rosterService.js';
import { ok } from '../utils/response.js';
import { listMonthDates } from '../scheduling/dateUtils.js';
import { podIdOfEmployee, visibleEmployees } from '../services/accessService.js';
import { AppError } from '../utils/errors.js';

/**
 * Dashboard metrics — all numbers derived from real persisted data.
 *
 * Coverage % = filled demand units / total demand units * 100,
 * where demand units come from brand-process minimum staffing on open days.
 * Zero-demand months report 100% (nothing to cover).
 */
export async function getDashboard(req: Request, res: Response, next: NextFunction) {
  try {
    const now = new Date();
    const year = req.query.year === undefined ? now.getFullYear() : Number(req.query.year);
    const month = req.query.month === undefined ? now.getMonth() + 1 : Number(req.query.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw AppError.badRequest('Select a valid roster month');
    }
    const isLead = req.user?.role === 'podLead';
    const leadPod = isLead ? await podIdOfEmployee(req.user?.employeeId) : null;
    const employeeFilter = await visibleEmployees(req.user);
    const brandScope = isLead ? leadPod ? { pod: leadPod } : { _id: null } : {};
    const podScope = isLead ? { _id: leadPod } : {};
    const [employees, visibleBrands] = await Promise.all([
      Employee.find({ status: 'active', ...employeeFilter }).select('empCode name pod dailyCapacity').populate('pod', 'code name').lean(),
      Brand.find({ status: 'active', ...brandScope }).select('_id').lean(),
    ]);
    const memberIds = new Set(employees.map((employee) => String(employee._id)));
    const brandIds = new Set(visibleBrands.map((brand) => String(brand._id)));
    const leaveScope = isLead ? { employee: { $in: [...memberIds] } } : {};
    const dates = listMonthDates(year, month);

    const [activePods, pendingLeaves, approvedLeavesInRange, upcomingHolidays, roster] = await Promise.all([
      Pod.countDocuments({ active: true, ...podScope }),
      LeaveRequest.countDocuments({ status: 'pending', ...leaveScope }),
      LeaveRequest.find({
        status: 'approved',
        startDate: { $lte: dates.at(-1) },
        endDate: { $gte: dates[0] },
        ...leaveScope,
      }).lean(),
      PublicHoliday.find({ date: { $gte: now.toISOString().slice(0, 10) }, active: true })
        .sort({ date: 1 })
        .limit(8)
        .lean(),
      MonthlyRoster.findOne({ year, month }),
    ]);

    // Coverage from engine context (same source as scheduling)
    const ctx = await loadSchedContext(year, month);
    const allEntries = roster ? await DailyRosterEntry.find({ roster: roster._id }).lean() : [];
    const { totalDemandUnits, filledDemandUnits, coveragePct } = summarizeCoverage(
      assessCoverage(ctx, allEntries.map(engineEntryFromDoc))
        .filter(({ demand }) => !isLead || brandIds.has(demand.brandId))
    );
    const entries = isLead ? allEntries.filter((entry) => memberIds.has(String(entry.employee))) : allEntries;
    let workingEntries = 0;
    let weeklyOffEntries = 0;
    let leaveEntries = 0;
    let employeesOnLeaveToday = 0;
    let workloadByEmployee: { employeeId: string; units: number; days: number }[] = [];

    if (roster) {
      const today = now.toISOString().slice(0, 10);
      const loadMap = new Map<string, { units: number; days: Set<string> }>();

      const working = entries.filter((e) => e.status === 'working');
      workingEntries = working.length;
      weeklyOffEntries = entries.filter((e) => e.status === 'weeklyOff').length;
      leaveEntries = entries.filter((e) => e.status === 'leave').length;
      employeesOnLeaveToday = new Set(
        entries
          .filter((e) => e.date === today && (e.status === 'leave' || e.status === 'compOff'))
          .map((e) => String(e.employee))
      ).size;

      for (const e of working) {
        const key = String(e.employee);
        const cur = loadMap.get(key) ?? { units: 0, days: new Set<string>() };
        cur.units += (e.allocations ?? []).reduce((s, a) => s + (a.workloadUnits || 0), 0);
        cur.days.add(e.date);
        loadMap.set(key, cur);
      }
      workloadByEmployee = [...loadMap.entries()].map(([employeeId, v]) => ({
        employeeId,
        units: v.units,
        days: v.days.size,
      }));

    }

    const conflictScope = isLead ? {
      $or: [
        { pod: leadPod, employee: { $ne: null } },
        { employee: { $in: [...memberIds] } },
        { brand: { $in: [...brandIds] } },
      ],
    } : {};
    const [blocking, warning, recentVersions] = await Promise.all([
      SchedulingConflict.countDocuments({
        roster: roster?._id,
        severity: 'blocking',
        resolved: false,
        ...conflictScope,
      }),
      SchedulingConflict.countDocuments({
        roster: roster?._id,
        severity: 'warning',
        resolved: false,
        ...conflictScope,
      }),
      req.user?.role === 'operationsManager'
        ? (await import('../models/Audit.js')).AuditLog.find({ entity: { $in: ['MonthlyRoster', 'DailyRosterEntry'] } })
            .sort({ createdAt: -1 })
            .limit(8)
            .lean()
        : [],
    ]);

    const empById = new Map(employees.map((e) => [String(e._id), e]));
    const workloadNamed = workloadByEmployee
      .filter((w) => empById.has(w.employeeId))
      .map((w) => ({
        ...w,
        name: empById.get(w.employeeId)?.name ?? 'Unknown',
        code: empById.get(w.employeeId)?.empCode ?? '',
        pod: (empById.get(w.employeeId)?.pod as { code?: string } | null)?.code ?? '',
      }))
      .sort((a, b) => b.units - a.units);

    const employeesOnLeaveTodayList = approvedLeavesInRange
      .filter((l) => {
        const today = now.toISOString().slice(0, 10);
        return today >= l.startDate && today <= l.endDate;
      })
      .map((l) => String(l.employee));

    ok(res, {
      totals: {
        activeEmployees: employees.length,
        activeBrands: visibleBrands.length,
        activePods,
        pendingLeaves,
        employeesOnLeave: new Set(employeesOnLeaveTodayList).size || employeesOnLeaveToday,
        weeklyOffs: weeklyOffEntries,
        leaveEntries,
        workingEntries,
      },
      coverage: {
        totalDemandUnits,
        filledDemandUnits,
        coveragePct,
        zeroDemand: totalDemandUnits === 0,
        month: `${year}-${String(month).padStart(2, '0')}`,
        hasRoster: Boolean(roster),
        rosterStatus: roster?.status ?? null,
      },
      conflicts: { blocking, warning },
      upcomingHolidays,
      workload: workloadNamed.slice(0, 15),
      recentChanges: recentVersions,
      employees: employees.map((e) => ({ id: String(e._id), name: e.name, code: e.empCode })),
    });
  } catch (e) {
    next(e);
  }
}
