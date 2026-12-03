import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

/**
 * Resource assignment: employee -> brand (optionally specific process), primary or backup,
 * with effective dates and workload allocation share.
 */
const resourceAssignmentSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', required: true, index: true },
    /** null = assigned to ALL configured processes of the brand. */
    process: { type: Schema.Types.ObjectId, ref: 'Process', default: null, index: true },
    type: { type: String, enum: ['primary', 'backup'], default: 'primary' },
    startDate: { type: String, required: true },
    endDate: { type: String, default: null },
    /** Share of the workload (0 < x <= 1). Sum across primaries for same brand-process should stay <= 1 * staffing. */
    workloadAllocation: { type: Number, default: 1.0, min: 0.05, max: 1 },
    active: { type: Boolean, default: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

resourceAssignmentSchema.index(
  { employee: 1, brand: 1, process: 1, type: 1, startDate: 1 },
  { unique: true }
);

export type ResourceAssignment = InferSchemaType<typeof resourceAssignmentSchema>;
export const ResourceAssignment: Model<ResourceAssignment> = mongoose.model<ResourceAssignment>(
  'ResourceAssignment',
  resourceAssignmentSchema
);
