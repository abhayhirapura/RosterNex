import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const ROSTER_STATUSES = ['draft', 'underReview', 'approved', 'published'] as const;
export type RosterStatus = (typeof ROSTER_STATUSES)[number];

const rosterMetricsSchema = new Schema(
  {
    totalDemandUnits: { type: Number, default: 0 },
    filledDemandUnits: { type: Number, default: 0 },
    coveragePct: { type: Number, default: 0 },
    totalEntries: { type: Number, default: 0 },
    workingEntries: { type: Number, default: 0 },
    weeklyOffEntries: { type: Number, default: 0 },
    leaveEntries: { type: Number, default: 0 },
    compOffEntries: { type: Number, default: 0 },
    holidayEntries: { type: Number, default: 0 },
    unavailableEntries: { type: Number, default: 0 },
    blockingConflicts: { type: Number, default: 0 },
    warningConflicts: { type: Number, default: 0 },
    generationMs: { type: Number, default: 0 },
    algorithm: { type: String, default: 'heuristic-greedy-v1' },
  },
  { _id: false }
);

const monthlyRosterSchema = new Schema(
  {
    year: { type: Number, required: true, min: 2000, max: 2100 },
    month: { type: Number, required: true, min: 1, max: 12 },
    status: { type: String, enum: ROSTER_STATUSES, default: 'draft', index: true },
    version: { type: Number, default: 1 },
    generatedAt: { type: Date, default: null },
    generatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    submittedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    submittedAt: { type: Date, default: null },
    approvedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    approvedAt: { type: Date, default: null },
    publishedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    publishedAt: { type: Date, default: null },
    reviewNote: { type: String, default: '' },
    metrics: { type: rosterMetricsSchema, default: () => ({}) },
    /** Snapshot notes for change summaries after targeted repairs. */
    lastChangeSummary: { type: String, default: '' },
  },
  { timestamps: true }
);

monthlyRosterSchema.index({ year: 1, month: 1 }, { unique: true });

export type MonthlyRoster = InferSchemaType<typeof monthlyRosterSchema>;
export const MonthlyRoster: Model<MonthlyRoster> = mongoose.model<MonthlyRoster>(
  'MonthlyRoster',
  monthlyRosterSchema
);

/** Embedded allocation of one brand-process inside a daily entry. */
const allocationSchema = new Schema(
  {
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', required: true },
    process: { type: Schema.Types.ObjectId, ref: 'Process', required: true },
    workloadUnits: { type: Number, default: 1.0, min: 0 },
    /** true when assigned as backup rather than primary resource. */
    asBackup: { type: Boolean, default: false },
  },
  { _id: true }
);

/**
 * Daily roster entry = one employee's record on one date within a roster.
 * Working entries carry a shift + allocations; off entries carry a status only.
 * Partial unique indexes enforce: one off-entry per employee-date, one working entry per employee-date-shift.
 */
const dailyRosterEntrySchema = new Schema(
  {
    roster: { type: Schema.Types.ObjectId, ref: 'MonthlyRoster', required: true, index: true },
    date: { type: String, required: true, index: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    status: {
      type: String,
      enum: ['working', 'weeklyOff', 'leave', 'compOff', 'holiday', 'unavailable'],
      required: true,
      index: true,
    },
    shiftCode: { type: String, default: null },
    allocations: [allocationSchema],
    locked: { type: Boolean, default: false },
    /** 'generated' | 'manual' | 'backup-applied' */
    source: { type: String, enum: ['generated', 'manual', 'backup', 'repair'], default: 'generated' },
    notes: { type: String, default: '' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

dailyRosterEntrySchema.index(
  { roster: 1, date: 1, employee: 1 },
  { unique: true, partialFilterExpression: { status: { $ne: 'working' } } }
);
dailyRosterEntrySchema.index(
  { roster: 1, date: 1, employee: 1, shiftCode: 1 },
  { unique: true, partialFilterExpression: { status: 'working' } }
);
dailyRosterEntrySchema.index({ roster: 1, date: 1 });
dailyRosterEntrySchema.index({ employee: 1, date: 1 });

export type DailyRosterEntry = InferSchemaType<typeof dailyRosterEntrySchema>;
export const DailyRosterEntry: Model<DailyRosterEntry> = mongoose.model<DailyRosterEntry>(
  'DailyRosterEntry',
  dailyRosterEntrySchema
);
