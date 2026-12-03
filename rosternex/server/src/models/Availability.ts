import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import { WEEKDAYS } from '../scheduling/dateUtils.js';

/**
 * Employee availability: weekly pattern + date-specific exceptions.
 * Availability is about the EMPLOYEE, independent of any brand's operating calendar.
 */
const availabilitySchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    /** Weekly pattern: which weekdays the employee is generally available. Empty = all days. */
    availableWeekdays: [{ type: String, enum: WEEKDAYS }],
    /** Date-specific exceptions. */
    exceptions: [
      {
        date: { type: String, default: '' },
        startDate: { type: String, default: '' },
        endDate: { type: String, default: '' },
        available: { type: Boolean, default: false },
        reason: { type: String, default: '' },
      },
    ],
    /** Preferred working window (soft). */
    preferredStart: { type: String, default: '09:00' },
    preferredEnd: { type: String, default: '18:00' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

availabilitySchema.index({ employee: 1 }, { unique: true });

export type EmployeeAvailability = InferSchemaType<typeof availabilitySchema>;
export const EmployeeAvailability: Model<EmployeeAvailability> = mongoose.model<EmployeeAvailability>(
  'EmployeeAvailability',
  availabilitySchema
);

/**
 * Weekly off rules (global or per-employee scope). Preferred days are soft unless mandatory=true.
 */
const weeklyOffRuleSchema = new Schema(
  {
    scope: { type: String, enum: ['global', 'employee'], default: 'global' },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    offDay: { type: String, enum: WEEKDAYS, required: true },
    /** mandatory = hard constraint (must take this day off); preferred = soft. */
    mandatory: { type: Boolean, default: false },
    /** Minimum consecutive rest days per week (hard when > 0). */
    minRestDaysPerWeek: { type: Number, default: 1, min: 0, max: 3 },
    active: { type: Boolean, default: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

weeklyOffRuleSchema.index({ scope: 1, employee: 1, offDay: 1 }, { unique: true });

export type WeeklyOffRule = InferSchemaType<typeof weeklyOffRuleSchema>;
export const WeeklyOffRule: Model<WeeklyOffRule> = mongoose.model<WeeklyOffRule>(
  'WeeklyOffRule',
  weeklyOffRuleSchema
);

/** Employee scheduling preferences (soft constraints). */
const employeePreferenceSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true },
    preferredOffDay: { type: String, enum: [...WEEKDAYS, ''], default: '' },
    preferredShift: { type: String, default: '' },
    /** Brands the employee prefers (soft). */
    preferredBrands: [{ type: Schema.Types.ObjectId, ref: 'Brand' }],
    avoidBrands: [{ type: Schema.Types.ObjectId, ref: 'Brand' }],
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

employeePreferenceSchema.index({ employee: 1 }, { unique: true });

export type EmployeePreference = InferSchemaType<typeof employeePreferenceSchema>;
export const EmployeePreference: Model<EmployeePreference> = mongoose.model<EmployeePreference>(
  'EmployeePreference',
  employeePreferenceSchema
);
