import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import { WEEKDAYS } from '../scheduling/dateUtils.js';

export const WEEKLY_OFF_TYPES = ['fixed', 'rotating', 'custom'] as const;
export type WeeklyOffType = (typeof WEEKLY_OFF_TYPES)[number];

const employeeSchema = new Schema(
  {
    empCode: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    phone: { type: String, default: '' },
    pod: { type: Schema.Types.ObjectId, ref: 'Pod', required: true, index: true },
    jobTitle: { type: String, default: '' },
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    /** Daily workload capacity in workload units (1.0 = one full brand-process coverage). */
    dailyCapacity: { type: Number, default: 1.0, min: 0.1, max: 4 },
    /** Employee weekly-off preference. */
    weeklyOffType: { type: String, enum: WEEKLY_OFF_TYPES, default: 'fixed' },
    weeklyOffDay: { type: String, enum: WEEKDAYS, default: 'sun' },
    /** Rotating pattern: which weekday the cycle starts on (used when weeklyOffType = rotating). */
    weeklyOffAnchor: { type: String, enum: WEEKDAYS, default: 'sun' },
    /** Whether this employee can be scheduled outside their pod's brands. */
    crossPodEligible: { type: Boolean, default: false },
    /** Preferred shift code (soft preference). */
    preferredShift: { type: String, default: '' },
    /** Standard working window (informational; per-brand calendars decide coverage needs). */
    workingHours: {
      start: { type: String, default: '09:00' },
      end: { type: String, default: '18:00' },
    },
    /** Maximum number of distinct brands an employee may serve on a single day (soft capacity guard). */
    maxBrandsPerDay: { type: Number, default: 2, min: 1, max: 6 },
    /** Soft cap on processes per day to avoid overloading one person. */
    maxProcessesPerDay: { type: Number, default: 3, min: 1, max: 8 },
    skills: [{ type: Schema.Types.ObjectId, ref: 'Skill' }],
    hireDate: { type: String, default: null },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

employeeSchema.index({ pod: 1, status: 1 });
employeeSchema.index({ name: 'text', empCode: 'text', email: 'text' });

export type Employee = InferSchemaType<typeof employeeSchema>;
export const Employee: Model<Employee> = mongoose.model<Employee>('Employee', employeeSchema);
