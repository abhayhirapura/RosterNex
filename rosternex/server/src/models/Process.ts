import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const processSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, default: '' },
    /** Skills required to perform this process (employee must hold at least one if list non-empty... see requireAllSkills). */
    requiredSkills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
    /** When true employee needs ALL listed skills; otherwise ANY. */
    requireAllSkills: { type: Boolean, default: false },
    /** Default shift code used when no shift-level requirement is configured. */
    defaultShift: { type: String, default: 'GEN' },
    /** Default minimum staffing per open day (can be overridden per brand-process and per weekday/date). */
    defaultMinStaffing: { type: Number, default: 1, min: 1, max: 20 },
    /** Workload units consumed from employee daily capacity per day of coverage. */
    workloadUnits: { type: Number, default: 1.0, min: 0.1, max: 4 },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

export type Process = InferSchemaType<typeof processSchema>;
export const Process: Model<Process> = mongoose.model<Process>('Process', processSchema);
