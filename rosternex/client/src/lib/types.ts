export interface EmployeeLite {
  _id: string;
  empCode: string;
  name: string;
  status?: string;
  pod?: { _id: string; code: string; name: string } | string | null;
  skills?: { _id: string; code: string; name: string }[];
  preferredShift?: string;
  weeklyOffDay?: string;
  dailyCapacity?: number;
  crossPodEligible?: boolean;
  jobTitle?: string;
  email?: string;
}

export interface BrandLite {
  _id: string;
  code: string;
  name: string;
  status?: string;
  calendarType?: string;
  customWorkingWeekdays?: string[];
  dateExceptions?: { date: string; closed?: boolean; open?: boolean; reason?: string }[];
  pod?: { _id: string; code: string; name: string } | null;
  client?: string;
}

export interface ProcessLite {
  _id: string;
  code: string;
  name: string;
  defaultMinStaffing?: number;
  defaultShift?: string;
}

export interface PodLite {
  _id: string;
  code: string;
  name: string;
  description?: string;
  lead?: { _id: string; empCode: string; name: string } | null;
  active?: boolean;
}

export interface RosterAllocation {
  _id?: string;
  brand: string;
  process: string | null;
  workloadUnits: number;
  asBackup: boolean;
}

export interface RosterEntry {
  _id: string;
  date: string;
  employee: string;
  status: 'working' | 'weeklyOff' | 'leave' | 'compOff' | 'holiday' | 'unavailable';
  shiftCode: string;
  allocations: RosterAllocation[];
  locked: boolean;
  source: string;
  notes?: string;
}

export interface RosterMetrics {
  totalDemandUnits: number;
  filledDemandUnits: number;
  coveragePct: number;
  blockingConflicts: number;
  warningConflicts: number;
  generationMs: number;
  algorithm: string;
  workingEntries?: number;
  weeklyOffEntries?: number;
  leaveEntries?: number;
}

export interface MonthlyRoster {
  _id: string;
  year: number;
  month: number;
  status: 'draft' | 'underReview' | 'approved' | 'published';
  version: number;
  generatedAt?: string;
  metrics?: RosterMetrics;
  reviewNote?: string;
  lastChangeSummary?: string;
}

export interface Conflict {
  _id: string;
  conflictId: string;
  type: string;
  severity: 'blocking' | 'warning';
  date: string;
  brand?: { _id: string; code?: string; name: string } | null;
  process?: { _id: string; code?: string; name: string } | null;
  employee?: { _id: string; empCode: string; name: string } | null;
  pod?: { _id: string; code: string; name: string } | null;
  shiftCode?: string;
  requiredStaffing?: number;
  actualStaffing?: number;
  message: string;
  resolution?: string;
  suggestedBackups?: BackupCandidate[];
  resolved?: boolean;
}

export interface BackupCandidate {
  employeeId?: string;
  employee?: string | { _id?: string; empCode?: string; name?: string } | null;
  employeeName?: string;
  empCode?: string;
  podCode?: string;
  score: number;
  reasons: string[];
}

export interface RosterVersion {
  _id: string;
  version: number;
  action: string;
  status?: string;
  changeSummary: string;
  createdAt: string;
  changedBy?: string;
  stats?: Record<string, number>;
}
