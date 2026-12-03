import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const LEAVE_TYPES = ['planned', 'sick', 'unpaid', 'other'] as const;
export const LEAVE_STATUSES = ['pending', 'approved', 'rejected', 'cancelled'] as const;

/**
 * Leave requests. Approved leave is a mandatory scheduling constraint;
 * pending leave never blocks scheduling until explicitly approved.
 */
const leaveRequestSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    type: { type: String, enum: LEAVE_TYPES, default: 'planned' },
    startDate: { type: String, required: true, index: true },
    endDate: { type: String, required: true },
    /** Partial-day (half day) support on start/end dates. */
    halfDayStart: { type: Boolean, default: false },
    halfDayEnd: { type: Boolean, default: false },
    reason: { type: String, default: '' },
    status: { type: String, enum: LEAVE_STATUSES, default: 'pending', index: true },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
    decisionNote: { type: String, default: '' },
  },
  { timestamps: true }
);

leaveRequestSchema.index({ employee: 1, startDate: 1, endDate: 1 });

export type LeaveRequest = InferSchemaType<typeof leaveRequestSchema>;
export const LeaveRequest: Model<LeaveRequest> = mongoose.model<LeaveRequest>(
  'LeaveRequest',
  leaveRequestSchema
);

/** Approved compensatory offs (mandatory constraint when approved). */
const compOffSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    date: { type: String, required: true, index: true },
    reason: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
    /** Leave id this comp-off was granted against (optional). */
    againstLeave: { type: Schema.Types.ObjectId, ref: 'LeaveRequest', default: null },
    decidedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

compOffSchema.index({ employee: 1, date: 1 }, { unique: true });

export type CompOff = InferSchemaType<typeof compOffSchema>;
export const CompOff: Model<CompOff> = mongoose.model<CompOff>('CompOff', compOffSchema);
