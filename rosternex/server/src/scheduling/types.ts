import type { CalendarType } from '../models/Brand.js';
import type { ConflictSeverity, ConflictType } from '../models/Conflict.js';
import type { Weekday } from './dateUtils.js';

/** Plain-object inputs for the scheduling engine (no mongoose docs inside engine logic). */

export interface SchedShift {
  code: string;
  name: string;
  start: string;
  end: string;
  overnight: boolean;
  compatibleWith: string[];
}

export interface SchedEmployee {
  id: string;
  code: string;
  name: string;
  podId: string;
  status: 'active' | 'inactive';
  dailyCapacity: number;
  weeklyOffType: 'fixed' | 'rotating' | 'custom';
  weeklyOffDay: Weekday;
  weeklyOffAnchor: Weekday;
  crossPodEligible: boolean;
  preferredShift: string;
  maxBrandsPerDay: number;
  maxProcessesPerDay: number;
  skillIds: string[];
  preferredOffDay?: Weekday | '';
  preferredShiftPref?: string;
  preferredBrandIds?: string[];
  avoidBrandIds?: string[];
}

export interface SchedBrand {
  id: string;
  code: string;
  name: string;
  podId: string | null;
  calendarType: CalendarType;
  customWorkingWeekdays: Weekday[];
  dateExceptions: { date: string; closed: boolean; open: boolean; reason?: string }[];
  status: 'active' | 'inactive';
}

export interface SchedProcess {
  id: string;
  code: string;
  name: string;
  requiredSkillIds: string[];
  requireAllSkills: boolean;
  defaultShift: string;
  defaultMinStaffing: number;
  workloadUnits: number;
  status: 'active' | 'inactive';
}

export interface SchedAssignment {
  id: string;
  employeeId: string;
  brandId: string;
  processId: string | null;
  type: 'primary' | 'backup';
  startDate: string;
  endDate: string | null;
  workloadAllocation: number;
  active: boolean;
}

export interface SchedConfig {
  id: string;
  brandId: string;
  processId: string;
  active: boolean;
  calendarType: CalendarType | '';
  customWorkingWeekdays: Weekday[];
  dateExceptions: {
    date: string;
    closed: boolean;
    open: boolean;
    minStaffing: number | null;
    reason?: string;
  }[];
  defaultMinStaffing: number;
  minStaffingByWeekday: Partial<Record<Weekday, number | null>>;
  shiftRequirements: { shiftCode: string; minStaffing: number }[];
}

export interface SchedLeave {
  employeeId: string;
  startDate: string;
  endDate: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
}

export interface SchedCompOff {
  employeeId: string;
  date: string;
  status: string;
}

export interface SchedHoliday {
  date: string;
  brandId: string | null;
  name: string;
}

export interface SchedAvailability {
  employeeId: string;
  availableWeekdays: Weekday[];
  exceptions: { date: string; startDate: string; endDate: string; available: boolean; reason: string }[];
}

export interface SchedWeeklyOffRule {
  scope: 'global' | 'employee';
  employeeId: string | null;
  offDay: Weekday;
  mandatory: boolean;
  minRestDaysPerWeek: number;
  active: boolean;
}

export interface SchedContext {
  month: number;
  year: number;
  dates: string[];
  employees: SchedEmployee[];
  brands: SchedBrand[];
  processes: SchedProcess[];
  assignments: SchedAssignment[];
  configs: SchedConfig[];
  leaves: SchedLeave[];
  compOffs: SchedCompOff[];
  holidays: SchedHoliday[];
  availability: SchedAvailability[];
  weeklyOffRules: SchedWeeklyOffRule[];
  shifts: SchedShift[];
}

export interface CoverageDemand {
  date: string;
  brandId: string;
  processId: string;
  shiftCode: string;
  required: number;
  /** Number of employees eligible for this demand (lower = harder to cover). */
  difficulty: number;
}

export interface Allocation {
  brandId: string;
  processId: string;
  workloadUnits: number;
  asBackup: boolean;
}

export interface EngineEntry {
  date: string;
  employeeId: string;
  status: 'working' | 'weeklyOff' | 'leave' | 'compOff' | 'holiday' | 'unavailable';
  shiftCode: string | null;
  allocations: Allocation[];
  locked: boolean;
  source: 'generated' | 'manual' | 'backup' | 'repair';
}

export interface EngineGap {
  date: string;
  brandId: string;
  processId: string;
  shiftCode: string;
  required: number;
  actual: number;
  eligibleCount: number;
}

export interface EngineResult {
  entries: EngineEntry[];
  gaps: EngineGap[];
  metrics: {
    totalDemandUnits: number;
    filledDemandUnits: number;
    coveragePct: number;
    generationMs: number;
    demandsEvaluated: number;
    assignmentsMade: number;
    repairPasses: number;
  };
}

export interface ValidationConflict {
  conflictId: string;
  type: ConflictType;
  severity: ConflictSeverity;
  date: string;
  brandId?: string | null;
  processId?: string | null;
  employeeId?: string | null;
  podId?: string | null;
  shiftCode?: string;
  requiredStaffing: number;
  actualStaffing: number;
  message: string;
  resolution: string;
  detail?: string;
}

export interface BackupCandidate {
  employeeId: string;
  score: number;
  reasons: string[];
}
