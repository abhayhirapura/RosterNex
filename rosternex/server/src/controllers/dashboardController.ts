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
import { buildDemands } from '../scheduling/calendar.js';
import { ok } from '../utils/response.js';
import { listMonthDates } from '../scheduling/dateUtils.js';
import { visibleEmployees } from '../services/accessService.js';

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
    const year = Number(req.query.year) || now.getFullYear();
    const month = Number(req.query.month) || now.getMonth() + 1;

    const [
      activeEmployees,
      activeBrands,
      activePods,
      pendingLeaves,
      approvedLeavesInRange,
      upcomingHolidays,
      roster,
    ] = await Promise.all([
      Employee.countDocuments({ status: 'active' }),
      Brand.countDocuments({ status: 'active' }),
      Pod.countDocuments({ active: true }),
      LeaveRequest.countDocuments({ status: 'pending' }),
      LeaveRequest.find({
        status: 'approved',
        startDate: { $lte: listMonthDates(year, month).slice(-1)[0] },
        endDate: { $gte: listMonthDates(year, month)[0] },
      }).lean(),
      PublicHoliday.find({ date: { $gte: now.toISOString().slice(0, 10) }, active: true })
        .sort({ date: 1 })
        .limit(8)
        .lean(),
      MonthlyRoster.findOne({ year, month }),
    ]);

    // Coverage from engine context (same source as scheduling)
    const ctx = await loadSchedContext(year, month);
    const demands = buildDemands(ctx);
    const totalDemandUnits = demands.reduce((s, d) => s + d.required, 0);

    let filledDemandUnits = 0;
    let workingEntries = 0;
    let weeklyOffEntries = 0;
    let leaveEntries = 0;
    let employeesOnLeaveToday = 0;
    let workloadByEmployee: { employeeId: string; units: number; days: number }[] = [];

    if (roster) {
      const entries = await DailyRosterEntry.find({ roster: roster._id }).lean();
      const today = now.toISOString().slice(0, 10);
      const loadMap = new Map<string, { units: number; days: number }>();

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
        const cur = loadMap.get(key) ?? { units: 0, days: 0 };
        cur.units += (e.allocations ?? []).reduce((s, a) => s + (a.workloadUnits || 0), 0);
        cur.days += 1;
        loadMap.set(key, cur);
      }
      workloadByEmployee = [...loadMap.entries()].map(([employeeId, v]) => ({
        employeeId,
        ...v,
      }));

      // filled demand units: distinct employees covering each demand
      for (const d of demands) {
        const coverers = new Set(
          working
            .filter(
              (e) =>
                e.date === d.date &&
                e.shiftCode === d.shiftCode &&
                (e.allocations ?? []).some(
                  (a) => String(a.brand) === d.brandId && String(a.process) === d.processId
                )
            )
            .map((e) => String(e.employee))
        );
        filledDemandUnits += Math.min(coverers.size, d.required);
      }
    }

    const coveragePct =
      totalDemandUnits === 0 ? 100 : Math.round((filledDemandUnits / totalDemandUnits) * 10000) / 100;

    const [blocking, warning, recentVersions, employees] = await Promise.all([
      SchedulingConflict.countDocuments({
        roster: roster?._id,
        severity: 'blocking',
        resolved: false,
      }),
      SchedulingConflict.countDocuments({
        roster: roster?._id,
        severity: 'warning',
        resolved: false,
      }),
      req.user?.role === 'operationsManager'
        ? (await import('../models/Audit.js')).AuditLog.find({ entity: { $in: ['MonthlyRoster', 'DailyRosterEntry'] } })
            .sort({ createdAt: -1 })
            .limit(8)
            .lean()
        : [],
      Employee.find({ status: 'active', ...await visibleEmployees(req.user) }).select('empCode name pod dailyCapacity').populate('pod', 'code name').lean(),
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
        activeEmployees,
        activeBrands,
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
