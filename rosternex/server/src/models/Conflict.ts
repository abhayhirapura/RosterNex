import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const CONFLICT_TYPES = [
  'uncoveredCoverage',
  'zeroAvailableStaff',
  'insufficientStaffing',
  'overlappingShifts',
  'capacityExceeded',
  'assignedOnLeave',
  'assignedOnCompOff',
  'invalidSkill',
  'invalidAssignment',
  'weeklyOffViolation',
  'preferenceViolation',
  'inactiveReference',
  'lockedEntryConflict',
  'availabilityViolation',
] as const;
export type ConflictType = (typeof CONFLICT_TYPES)[number];

export const CONFLICT_SEVERITIES = ['blocking', 'warning'] as const;
export type ConflictSeverity = (typeof CONFLICT_SEVERITIES)[number];

const suggestedBackupSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    score: { type: Number, default: 0 },
    reasons: [{ type: String }],
  },
  { _id: false }
);

/**
 * Scheduling conflict record. Blocking conflicts prevent publication.
 */
const schedulingConflictSchema = new Schema(
  {
    roster: { type: Schema.Types.ObjectId, ref: 'MonthlyRoster', required: true, index: true },
    conflictId: { type: String, required: true },
    type: { type: String, enum: CONFLICT_TYPES, required: true, index: true },
    severity: { type: String, enum: CONFLICT_SEVERITIES, required: true, index: true },
    date: { type: String, default: '', index: true },
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },
    process: { type: Schema.Types.ObjectId, ref: 'Process', default: null, index: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    pod: { type: Schema.Types.ObjectId, ref: 'Pod', default: null, index: true },
    shiftCode: { type: String, default: '' },
    requiredStaffing: { type: Number, default: 0 },
    actualStaffing: { type: Number, default: 0 },
    message: { type: String, required: true },
    resolution: { type: String, default: '' },
    suggestedBackups: [suggestedBackupSchema],
    resolved: { type: Boolean, default: false, index: true },
    resolvedAt: { type: Date, default: null },
    resolvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    /** Free-text detail for debugging (constraint breakdown). */
    detail: { type: String, default: '' },
  },
  { timestamps: true }
);

schedulingConflictSchema.index({ roster: 1, type: 1, date: 1, resolved: 1 });
schedulingConflictSchema.index({ roster: 1, conflictId: 1 }, { unique: true });

export type SchedulingConflict = InferSchemaType<typeof schedulingConflictSchema>;
export const SchedulingConflict: Model<SchedulingConflict> = mongoose.model<SchedulingConflict>(
  'SchedulingConflict',
  schedulingConflictSchema
);
