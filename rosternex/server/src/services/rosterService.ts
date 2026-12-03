import {
  DailyRosterEntry,
  MonthlyRoster,
  RosterVersion,
  SchedulingConflict,
  type RosterStatus,
} from '../models/index.js';
import { loadSchedContext } from '../scheduling/context.js';
import { generateRoster } from '../scheduling/engine.js';
import { assessCoverage, summarizeCoverage, validateRoster } from '../scheduling/validation.js';
import { recommendBackups } from '../scheduling/backup.js';
import type { EngineEntry, SchedContext, ValidationConflict } from '../scheduling/types.js';
import { AppError } from '../utils/errors.js';
import type { AuthUser } from '../middleware/auth.js';
import { assertCanManageEmployee, rosterEntryScope } from './accessService.js';
import mongoose from 'mongoose';

function oid(id?: string | null): mongoose.Types.ObjectId | null {
  return id ? new mongoose.Types.ObjectId(id) : null;
}
import { audit } from './auditService.js';

export function engineEntryFromDoc(doc: {
  date: string;
  employee: unknown;
  status: string;
  shiftCode?: string | null;
  allocations: { brand: unknown; process: unknown; workloadUnits: number; asBackup?: boolean }[];
  locked: boolean;
  source?: string;
}): EngineEntry {
  return {
    date: doc.date,
    employeeId: String(doc.employee),
    status: doc.status as EngineEntry['status'],
    shiftCode: doc.shiftCode ?? null,
    allocations: (doc.allocations ?? []).map((a) => ({
      brandId: String(a.brand),
      processId: String(a.process),
      workloadUnits: a.workloadUnits,
      asBackup: a.asBackup ?? false,
    })),
    locked: doc.locked,
    source: (doc.source as EngineEntry['source']) ?? 'generated',
  };
}

async function loadEntries(rosterId: string): Promise<EngineEntry[]> {
  const docs = await DailyRosterEntry.find({ roster: rosterId }).lean();
  return docs.map((d) => engineEntryFromDoc(d as never));
}

async function persistConflicts(
  rosterId: string,
  conflicts: ValidationConflict[]
): Promise<void> {
  await SchedulingConflict.deleteMany({ roster: rosterId });
  if (conflicts.length === 0) return;
  await SchedulingConflict.insertMany(
    conflicts.map((c) => ({
      roster: rosterId,
      conflictId: c.conflictId,
      type: c.type,
      severity: c.severity,
      date: c.date,
      brand: c.brandId ?? null,
      process: c.processId ?? null,
      employee: c.employeeId ?? null,
      pod: c.podId ?? null,
      shiftCode: c.shiftCode ?? '',
      requiredStaffing: c.requiredStaffing,
      actualStaffing: c.actualStaffing,
      message: c.message,
      resolution: c.resolution,
      detail: c.detail ?? '',
      suggestedBackups: [],
      resolved: false,
    }))
  );
}

export interface GenerateResult {
  roster: MonthlyRoster;
  metrics: Record<string, number>;
  conflictCount: { blocking: number; warning: number };
  gaps: number;
}

export async function generateRosterForMonth(
  year: number,
  month: number,
  user?: AuthUser
): Promise<GenerateResult> {
  const ctx = await loadSchedContext(year, month);

  let roster = (await MonthlyRoster.findOne({ year, month })) as import('mongoose').HydratedDocument<MonthlyRoster> | null;
  if (!roster) {
    roster = (await MonthlyRoster.create({ year, month, status: 'draft', version: 1 })) as import('mongoose').HydratedDocument<MonthlyRoster>;
  }
  if (roster.status !== 'draft') {
    throw AppError.conflict(
      `Roster for ${year}-${month} is ${roster.status}. Move it back to draft before regenerating.`
    );
  }

  const existingDocs = await DailyRosterEntry.find({ roster: roster._id }).lean();
  const existing = existingDocs.map((d) => engineEntryFromDoc(d as never));
  const lockedEntries = existing.filter((e) => e.locked);

  const result = generateRoster(ctx, { existingEntries: lockedEntries });
  const coverage = assessCoverage(ctx, result.entries);
  const conflicts = validateRoster(ctx, result.entries, coverage);
  const metrics = { ...result.metrics, ...summarizeCoverage(coverage) };
  const gaps = coverage.filter(({ demand, actual }) => actual < demand.required).length;

  // Persist: remove non-locked entries, insert fresh set. Locked entries already
  // exist in the database (they were loaded from it) and are preserved verbatim, so
  // they must NOT be re-inserted or they would violate the unique indexes.
  await DailyRosterEntry.deleteMany({ roster: roster._id, locked: false });
  const toInsert = result.entries.filter((e) => !e.locked).map((e) => ({
    roster: roster!._id,
    date: e.date,
    employee: e.employeeId,
    status: e.status,
    shiftCode: e.shiftCode,
    allocations: e.allocations.map((a) => ({
      brand: a.brandId,
      process: a.processId,
      workloadUnits: a.workloadUnits,
      asBackup: a.asBackup,
    })),
    locked: e.locked,
    source: e.source,
  }));
  if (toInsert.length) await DailyRosterEntry.insertMany(toInsert, { ordered: false });

  await persistConflicts(roster._id.toString(), conflicts);
  await attachSuggestions(roster._id.toString(), ctx, result.entries, conflicts);

  const blocking = conflicts.filter((c) => c.severity === 'blocking').length;
  const warning = conflicts.filter((c) => c.severity === 'warning').length;

  roster.status = 'draft';
  roster.generatedAt = new Date();
  roster.generatedBy = oid(user?.id);
  roster.metrics = {
    ...(roster.metrics ?? {}),
    ...metrics,
    blockingConflicts: blocking,
    warningConflicts: warning,
    algorithm: 'heuristic-greedy-v1',
  } as MonthlyRoster['metrics'];
  roster.lastChangeSummary = `Regenerated roster: ${result.entries.length} entries, ${gaps} coverage gap(s).`;
  await roster.save();

  await recordVersion(roster._id.toString(), 'generated', user, roster.lastChangeSummary, {
    conflictsAfter: blocking + warning,
  });
  await audit(user, 'roster.generate', 'MonthlyRoster', String(roster._id), null, {
    year,
    month,
    blocking,
    warning,
  });

  return {
    roster,
    metrics,
    conflictCount: { blocking, warning },
    gaps,
  };
}

async function attachSuggestions(
  rosterId: string,
  ctx: SchedContext,
  entries: EngineEntry[],
  conflicts: ValidationConflict[]
): Promise<void> {
  const blocking = conflicts.filter(
    (c) =>
      c.severity === 'blocking' &&
      (c.type === 'uncoveredCoverage' ||
        c.type === 'insufficientStaffing' ||
        c.type === 'zeroAvailableStaff')
  );
  for (const c of blocking) {
    if (!c.brandId || !c.processId) continue;
    const process = ctx.processes.find((p) => p.id === c.processId);
    const candidates = recommendBackups(
      ctx,
      {
        date: c.date,
        brandId: c.brandId,
        processId: c.processId,
        shiftCode: c.shiftCode || process?.defaultShift || 'GEN',
        required: Math.max(1, c.requiredStaffing - c.actualStaffing),
        difficulty: 0,
      },
      entries,
      5
    );
    await SchedulingConflict.updateOne(
      { roster: rosterId, conflictId: c.conflictId },
      { $set: { suggestedBackups: candidates.map(({ employeeId, score, reasons }) => ({ employee: employeeId, score, reasons })) } }
    );
  }
}

export async function revalidateRoster(
  rosterId: string,
  user?: AuthUser,
  summary?: string
): Promise<{ blocking: number; warning: number; conflicts: number }> {
  const roster = await MonthlyRoster.findById(rosterId);
  if (!roster) throw AppError.notFound('Roster not found');
  const ctx = await loadSchedContext(roster.year, roster.month);
  const entries = await loadEntries(rosterId);
  const before = await SchedulingConflict.countDocuments({ roster: rosterId });
  const coverage = assessCoverage(ctx, entries);
  const conflicts = validateRoster(ctx, entries, coverage);
  await persistConflicts(rosterId, conflicts);
  await attachSuggestions(rosterId, ctx, entries, conflicts);

  const blocking = conflicts.filter((c) => c.severity === 'blocking').length;
  const warning = conflicts.filter((c) => c.severity === 'warning').length;
  roster.metrics = {
    ...roster.toObject().metrics,
    ...summarizeCoverage(coverage),
    blockingConflicts: blocking,
    warningConflicts: warning,
    totalEntries: entries.length,
    workingEntries: entries.filter((e) => e.status === 'working').length,
  } as MonthlyRoster['metrics'];
  if (summary) roster.lastChangeSummary = summary;
  await roster.save();

  if (summary) {
    await recordVersion(rosterId, 'manual-edit', user, summary, {
      conflictsBefore: before,
      conflictsAfter: conflicts.length,
    });
  }
  return { blocking, warning, conflicts: conflicts.length };
}

export async function recordVersion(
  rosterId: string,
  action: RosterVersion['action'],
  user: AuthUser | undefined,
  changeSummary: string,
  stats: Partial<{ entriesAdded: number; entriesRemoved: number; entriesModified: number; conflictsBefore: number; conflictsAfter: number }> = {}
): Promise<void> {
  const latest = await RosterVersion.findOne({ roster: rosterId }).sort({ version: -1 });
  const next = (latest?.version ?? 0) + 1;
  await RosterVersion.create({
    roster: rosterId,
    version: next,
    action,
    changedBy: oid(user?.id),
    changeSummary,
    stats: {
      entriesAdded: stats.entriesAdded ?? 0,
      entriesRemoved: stats.entriesRemoved ?? 0,
      entriesModified: stats.entriesModified ?? 0,
      conflictsBefore: stats.conflictsBefore ?? 0,
      conflictsAfter: stats.conflictsAfter ?? 0,
    },
  });
}

export async function getOrCreateRoster(
  year: number,
  month: number
): Promise<import('mongoose').HydratedDocument<MonthlyRoster>> {
  let roster = await MonthlyRoster.findOne({ year, month });
  if (!roster) roster = await MonthlyRoster.create({ year, month, status: 'draft', version: 1 });
  return roster as import('mongoose').HydratedDocument<MonthlyRoster>;
}

export interface EntryPatch {
  status?: EngineEntry['status'];
  shiftCode?: string | null;
  allocations?: { brandId: string; processId: string; workloadUnits: number; asBackup?: boolean }[];
  locked?: boolean;
  notes?: string;
}

/** Manual edit with server-side validation as source of truth. */
export async function updateEntry(
  rosterId: string,
  entryId: string,
  patch: EntryPatch,
  user?: AuthUser
): Promise<{ entry: DailyRosterEntry; validation: { blocking: number; warning: number } }> {
  const roster = await MonthlyRoster.findById(rosterId);
  if (!roster) throw AppError.notFound('Roster not found');
  if (roster.status === 'published') {
    throw AppError.conflict('Published rosters cannot be edited. Create a revised draft first.');
  }
  const entry = await DailyRosterEntry.findOne({ _id: entryId, roster: rosterId });
  if (!entry) throw AppError.notFound('Entry not found');
  await assertCanManageEmployee(user, String(entry.employee));
  if (entry.locked && (patch.status !== undefined || patch.shiftCode !== undefined || patch.allocations !== undefined)) {
    throw AppError.conflict('This entry is locked. Unlock it before editing.');
  }

  const before = {
    status: entry.status,
    shiftCode: entry.shiftCode,
    allocations: entry.allocations.map((a) => ({ brand: String(a.brand), process: String(a.process), workloadUnits: a.workloadUnits })),
  };

  if (patch.status !== undefined) entry.status = patch.status;
  if (patch.shiftCode !== undefined) entry.shiftCode = patch.shiftCode;
  if (patch.allocations !== undefined) {
    entry.set(
      'allocations',
      patch.allocations.map((a) => ({
        brand: a.brandId,
        process: a.processId,
        workloadUnits: a.workloadUnits,
        asBackup: a.asBackup ?? false,
      }))
    );
  }
  if (patch.locked !== undefined) entry.locked = patch.locked;
  if (patch.notes !== undefined) entry.notes = patch.notes;
  entry.source = 'manual';
  entry.updatedBy = oid(user?.id);
  await entry.save();

  const v = await revalidateRoster(rosterId, user, `Manual edit on ${entry.date}`);
  await audit(user, 'roster.entry.edit', 'DailyRosterEntry', String(entry._id), before, {
    status: entry.status,
    shiftCode: entry.shiftCode,
    allocations: entry.allocations.length,
  });

  const fresh = await DailyRosterEntry.findById(entry._id);
  return { entry: fresh!, validation: { blocking: v.blocking, warning: v.warning } };
}

/** Apply a backup recommendation: assign employee to cover a gap. */
export async function applyBackup(
  rosterId: string,
  input: { date: string; brandId: string; processId: string; shiftCode: string; employeeId: string; asBackup?: boolean },
  user?: AuthUser
): Promise<{ validation: { blocking: number; warning: number }; summary: string }> {
  const roster = await MonthlyRoster.findById(rosterId);
  if (!roster) throw AppError.notFound('Roster not found');
  if (roster.status === 'published') throw AppError.conflict('Published roster cannot be edited directly.');
  await assertCanManageEmployee(user, input.employeeId);

  let entry = await DailyRosterEntry.findOne({
    roster: rosterId,
    date: input.date,
    employee: input.employeeId,
    status: 'working',
    shiftCode: input.shiftCode,
  });

  const already = entry?.allocations.some(
    (a) => String(a.brand) === input.brandId && String(a.process) === input.processId
  );
  if (already) throw AppError.conflict('Employee already covers this brand-process on this date.');
  if (entry?.locked) throw AppError.conflict('This entry is locked. Unlock it before applying a backup.');

  const ctx = await loadSchedContext(roster.year, roster.month);
  const entries = await loadEntries(rosterId);
  const gap = assessCoverage(ctx, entries).find(({ demand, actual }) =>
    demand.date === input.date && demand.brandId === input.brandId &&
    demand.processId === input.processId && demand.shiftCode === input.shiftCode && actual < demand.required);
  if (!gap) throw AppError.conflict('There is no coverage gap for this assignment.');
  const candidates = recommendBackups(ctx, gap.demand, entries, ctx.employees.length);
  if (!candidates.some((candidate) => candidate.employeeId === input.employeeId)) {
    throw AppError.conflict('The employee is no longer eligible to cover this requirement.');
  }
  const workloadUnits = ctx.processes.find((process) => process.id === input.processId)?.workloadUnits ?? 1;

  if (!entry) {
    entry = new DailyRosterEntry({
      roster: rosterId,
      date: input.date,
      employee: input.employeeId,
      status: 'working',
      shiftCode: input.shiftCode,
      allocations: [],
      locked: false,
      source: 'backup',
      updatedBy: user?.id ?? null,
    });
  }
  entry.allocations.push({
    brand: input.brandId,
    process: input.processId,
    workloadUnits,
    asBackup: input.asBackup ?? true,
  } as never);
  entry.source = 'backup';
  entry.updatedBy = oid(user?.id);
  await entry.save();

  const v = await revalidateRoster(
    rosterId,
    user,
    `Backup applied for ${input.date} (${input.brandId}/${input.processId})`
  );
  await audit(user, 'roster.backup.apply', 'DailyRosterEntry', String(entry._id), null, input);
  return {
    validation: { blocking: v.blocking, warning: v.warning },
    summary: `Backup applied. ${v.blocking} blocking conflict(s) remain.`,
  };
}

const STATUS_FLOW: Record<RosterStatus, RosterStatus[]> = {
  draft: ['underReview'],
  underReview: ['draft', 'approved'],
  approved: ['published', 'underReview'],
  published: ['draft'],
};

export async function transitionStatus(
  rosterId: string,
  target: RosterStatus,
  user?: AuthUser,
  note = ''
): Promise<MonthlyRoster> {
  const roster = await MonthlyRoster.findById(rosterId) as import('mongoose').HydratedDocument<MonthlyRoster> | null;
  if (!roster) throw AppError.notFound('Roster not found');
  // Pod leads may submit a draft for review or revert it, but approval/publishing
  // stays with operations managers.
  if (user?.role === 'podLead' &&
      ((target !== 'underReview' && target !== 'draft') ||
        (roster.status !== 'draft' && roster.status !== 'underReview'))) {
    throw AppError.forbidden('Pod leads can only move rosters between draft and review');
  }
  const allowed = STATUS_FLOW[roster.status] ?? [];
  if (!allowed.includes(target)) {
    throw AppError.conflict(`Cannot move roster from ${roster.status} to ${target}`);
  }

  if (target === 'approved' || target === 'published') {
    const blocking = await SchedulingConflict.countDocuments({
      roster: rosterId,
      severity: 'blocking',
      resolved: false,
    });
    if (blocking > 0) {
      throw AppError.conflict(
        `Cannot ${target === 'published' ? 'publish' : 'approve'}: ${blocking} blocking conflict(s) remain.`,
        { blocking }
      );
    }
  }

  const prev = roster.status;
  roster.status = target;
  if (target === 'underReview') {
    roster.submittedBy = oid(user?.id);
    roster.submittedAt = new Date();
    roster.reviewNote = note;
  }
  if (target === 'approved') {
    roster.approvedBy = oid(user?.id);
    roster.approvedAt = new Date();
  }
  if (target === 'published') {
    roster.publishedBy = oid(user?.id);
    roster.publishedAt = new Date();
    roster.version += 1;
  }
  if (target === 'draft' && prev === 'published') {
    roster.version += 1; // revised draft from published roster
  }
  roster.lastChangeSummary = `Status: ${prev} → ${target}${note ? ` (${note})` : ''}`;
  await roster.save();

  await recordVersion(rosterId, 'status-change', user, roster.lastChangeSummary);
  await audit(user, 'roster.status', 'MonthlyRoster', rosterId, { status: prev }, { status: target });
  return roster;
}

export async function validateOnly(rosterId: string) {
  const roster = await MonthlyRoster.findById(rosterId);
  if (!roster) throw AppError.notFound('Roster not found');
  const ctx = await loadSchedContext(roster.year, roster.month);
  const entries = await loadEntries(rosterId);
  const conflicts = validateRoster(ctx, entries);
  const blocking = conflicts.filter((c) => c.severity === 'blocking').length;
  const warning = conflicts.filter((c) => c.severity === 'warning').length;
  return { conflicts, blocking, warning, entryCount: entries.length };
}

export async function exportRosterCsv(rosterId: string, user: AuthUser | undefined): Promise<string> {
  const roster = await MonthlyRoster.findById(rosterId);
  if (!roster) throw AppError.notFound('Roster not found');
  const entries = await DailyRosterEntry.find({ roster: rosterId, ...await rosterEntryScope(user) })
    .populate('employee', 'empCode name')
    .populate('allocations.brand', 'code name')
    .populate('allocations.process', 'code name')
    .lean();

  const rows: string[] = [
    'date,employeeCode,employeeName,status,shift,brands,processes,locked,source',
  ];
  const sorted = [...entries].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return String((a.employee as { empCode?: string })?.empCode ?? '').localeCompare(
      String((b.employee as { empCode?: string })?.empCode ?? '')
    );
  });
  for (const e of sorted) {
    const emp = e.employee as { empCode?: string; name?: string };
    const brands = (e.allocations ?? [])
      .map((a) => (a.brand as { code?: string })?.code ?? '')
      .filter(Boolean)
      .join(' ');
    const procs = (e.allocations ?? [])
      .map((a) => (a.process as { code?: string })?.code ?? '')
      .filter(Boolean)
      .join(' ');
    rows.push(
      [
        e.date,
        emp?.empCode ?? '',
        `"${emp?.name ?? ''}"`,
        e.status,
        e.shiftCode ?? '',
        brands,
        procs,
        String(e.locked),
        e.source,
      ].join(',')
    );
  }
  return rows.join('\n');
}
