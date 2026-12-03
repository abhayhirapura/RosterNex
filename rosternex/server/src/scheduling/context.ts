import {
  Brand,
  BrandProcessConfig,
  CompOff,
  Employee,
  EmployeeAvailability,
  EmployeePreference,
  EmployeeSkill,
  LeaveRequest,
  Process,
  PublicHoliday,
  ResourceAssignment,
  Shift,
  WeeklyOffRule,
} from '../models/index.js';
import { listMonthDates } from './dateUtils.js';
import type {
  SchedAssignment,
  SchedAvailability,
  SchedBrand,
  SchedCompOff,
  SchedConfig,
  SchedContext,
  SchedEmployee,
  SchedHoliday,
  SchedLeave,
  SchedProcess,
  SchedShift,
  SchedWeeklyOffRule,
} from './types.js';

/**
 * Batch-loads everything the scheduling engine needs for a month in a fixed
 * number of queries (no N+1 queries inside the scheduling loop).
 */
export async function loadSchedContext(year: number, month: number): Promise<SchedContext> {
  const dates = listMonthDates(year, month);
  const start = dates[0];
  const end = dates[dates.length - 1];

  const [
    employees,
    brands,
    processes,
    assignments,
    configs,
    leaves,
    compOffs,
    holidays,
    availability,
    weeklyOffRules,
    preferences,
    employeeSkills,
    shifts,
  ] = await Promise.all([
    Employee.find({ status: 'active' }).lean(),
    Brand.find({}).lean(),
    Process.find({}).lean(),
    ResourceAssignment.find({ active: true }).lean(),
    BrandProcessConfig.find({ active: true }).lean(),
    LeaveRequest.find({ status: { $in: ['approved', 'pending'] }, endDate: { $gte: start }, startDate: { $lte: end } }).lean(),
    CompOff.find({ date: { $gte: start, $lte: end } }).lean(),
    PublicHoliday.find({ date: { $gte: start, $lte: end }, active: true }).lean(),
    EmployeeAvailability.find({ active: true }).lean(),
    WeeklyOffRule.find({ active: true }).lean(),
    EmployeePreference.find({}).lean(),
    EmployeeSkill.find({}).lean(),
    Shift.find({ active: true }).lean(),
  ]);

  const skillsByEmp = new Map<string, string[]>();
  for (const es of employeeSkills) {
    const k = String(es.employee);
    const arr = skillsByEmp.get(k) ?? [];
    arr.push(String(es.skill));
    skillsByEmp.set(k, arr);
  }
  const prefByEmp = new Map<string, EmployeePreference>();
  for (const p of preferences) prefByEmp.set(String(p.employee), p as EmployeePreference);

  const schedEmployees: SchedEmployee[] = employees.map((e) => {
    const id = String(e._id);
    const pref = prefByEmp.get(id);
    return {
      id,
      code: e.empCode,
      name: e.name,
      podId: String(e.pod),
      status: e.status as 'active' | 'inactive',
      dailyCapacity: e.dailyCapacity,
      weeklyOffType: e.weeklyOffType as SchedEmployee['weeklyOffType'],
      weeklyOffDay: e.weeklyOffDay as SchedEmployee['weeklyOffDay'],
      weeklyOffAnchor: e.weeklyOffAnchor as SchedEmployee['weeklyOffAnchor'],
      crossPodEligible: e.crossPodEligible,
      preferredShift: e.preferredShift || '',
      maxBrandsPerDay: e.maxBrandsPerDay,
      maxProcessesPerDay: e.maxProcessesPerDay,
      skillIds: skillsByEmp.get(id) ?? (e.skills ?? []).map(String),
      preferredOffDay: (pref?.preferredOffDay as SchedEmployee['preferredOffDay']) || e.weeklyOffDay,
      preferredShiftPref: pref?.preferredShift || e.preferredShift || '',
      preferredBrandIds: (pref?.preferredBrands ?? []).map(String),
      avoidBrandIds: (pref?.avoidBrands ?? []).map(String),
    };
  });

  const schedBrands: SchedBrand[] = brands.map((b) => ({
    id: String(b._id),
    code: b.code,
    name: b.name,
    podId: b.pod ? String(b.pod) : null,
    calendarType: b.calendarType as SchedBrand['calendarType'],
    customWorkingWeekdays: (b.customWorkingWeekdays ?? []) as SchedBrand['customWorkingWeekdays'],
    dateExceptions: (b.dateExceptions ?? []).map((x) => ({
      date: x.date,
      closed: x.closed,
      open: x.open,
      reason: x.reason,
    })),
    status: b.status as 'active' | 'inactive',
  }));

  const schedProcesses: SchedProcess[] = processes.map((p) => ({
    id: String(p._id),
    code: p.code,
    name: p.name,
    requiredSkillIds: (p.requiredSkills ?? []).map(String),
    requireAllSkills: p.requireAllSkills,
    defaultShift: p.defaultShift,
    defaultMinStaffing: p.defaultMinStaffing,
    workloadUnits: p.workloadUnits,
    status: p.status as 'active' | 'inactive',
  }));

  const schedAssignments: SchedAssignment[] = assignments.map((a) => ({
    id: String(a._id),
    employeeId: String(a.employee),
    brandId: String(a.brand),
    processId: a.process ? String(a.process) : null,
    type: a.type as 'primary' | 'backup',
    startDate: a.startDate,
    endDate: a.endDate ?? null,
    workloadAllocation: a.workloadAllocation,
    active: a.active,
  }));

  const schedConfigs: SchedConfig[] = configs.map((c) => ({
    id: String(c._id),
    brandId: String(c.brand),
    processId: String(c.process),
    active: c.active,
    calendarType: (c.calendarType || '') as SchedConfig['calendarType'],
    customWorkingWeekdays: (c.customWorkingWeekdays ?? []) as SchedConfig['customWorkingWeekdays'],
    dateExceptions: (c.dateExceptions ?? []).map((x) => ({
      date: x.date,
      closed: x.closed,
      open: x.open,
      minStaffing: x.minStaffing ?? null,
      reason: x.reason,
    })),
    defaultMinStaffing: c.defaultMinStaffing ?? 0,
    minStaffingByWeekday: (c.minStaffingByWeekday ?? {}) as SchedConfig['minStaffingByWeekday'],
    shiftRequirements: (c.shiftRequirements ?? []).map((s) => ({
      shiftCode: s.shiftCode,
      minStaffing: s.minStaffing,
    })),
  }));

  const schedLeaves: SchedLeave[] = leaves.map((l) => ({
    employeeId: String(l.employee),
    startDate: l.startDate,
    endDate: l.endDate,
    status: l.status as SchedLeave['status'],
  }));

  const schedCompOffs: SchedCompOff[] = compOffs.map((c) => ({
    employeeId: String(c.employee),
    date: c.date,
    status: c.status,
  }));

  const schedHolidays: SchedHoliday[] = holidays.map((h) => ({
    date: h.date,
    brandId: h.brand ? String(h.brand) : null,
    name: h.name,
  }));

  const schedAvailability: SchedAvailability[] = availability.map((a) => ({
    employeeId: String(a.employee),
    availableWeekdays: (a.availableWeekdays ?? []) as SchedAvailability['availableWeekdays'],
    exceptions: (a.exceptions ?? []).map((x) => ({
      date: x.date || '',
      startDate: x.startDate || '',
      endDate: x.endDate || '',
      available: x.available,
      reason: x.reason || '',
    })),
  }));

  const schedRules: SchedWeeklyOffRule[] = weeklyOffRules.map((r) => ({
    scope: r.scope as 'global' | 'employee',
    employeeId: r.employee ? String(r.employee) : null,
    offDay: r.offDay as SchedWeeklyOffRule['offDay'],
    mandatory: r.mandatory,
    minRestDaysPerWeek: r.minRestDaysPerWeek,
    active: r.active,
  }));

  const schedShifts: SchedShift[] = shifts.map((s) => ({
    code: s.code,
    name: s.name,
    start: s.start,
    end: s.end,
    overnight: s.overnight,
    compatibleWith: s.compatibleWith ?? [],
  }));

  return {
    month,
    year,
    dates,
    employees: schedEmployees,
    brands: schedBrands,
    processes: schedProcesses,
    assignments: schedAssignments,
    configs: schedConfigs,
    leaves: schedLeaves,
    compOffs: schedCompOffs,
    holidays: schedHolidays,
    availability: schedAvailability,
    weeklyOffRules: schedRules,
    shifts: schedShifts,
  };
}
