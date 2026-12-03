import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';
import { CALENDAR_TYPES, type CalendarType } from './Brand.js';
import { WEEKDAYS } from '../scheduling/dateUtils.js';

export interface ShiftRequirement {
  shiftCode: string;
  minStaffing: number;
}

/**
 * Brand-Process configuration = the coverage requirement model.
 * One document per (brand, process) pair with optional calendar and staffing overrides.
 */
const brandProcessConfigSchema = new Schema(
  {
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', required: true, index: true },
    process: { type: Schema.Types.ObjectId, ref: 'Process', required: true, index: true },
    active: { type: Boolean, default: true },
    /** Override brand operating calendar at process level. */
    calendarType: { type: String, enum: [...CALENDAR_TYPES, ''], default: '' } as unknown as CalendarType,
    customWorkingWeekdays: [{ type: String, enum: WEEKDAYS }],
    dateExceptions: [
      {
        date: { type: String, required: true },
        closed: { type: Boolean, default: false },
        open: { type: Boolean, default: false },
        minStaffing: { type: Number, default: null as unknown as number | null },
        reason: { type: String, default: '' },
      },
    ],
    /** Default minimum staffing for this brand-process (overrides process default when > 0). */
    defaultMinStaffing: { type: Number, default: 0, min: 0, max: 20 },
    minStaffingByWeekday: {
      mon: { type: Number, default: null as unknown as number | null },
      tue: { type: Number, default: null as unknown as number | null },
      wed: { type: Number, default: null as unknown as number | null },
      thu: { type: Number, default: null as unknown as number | null },
      fri: { type: Number, default: null as unknown as number | null },
      sat: { type: Number, default: null as unknown as number | null },
      sun: { type: Number, default: null as unknown as number | null },
    },
    /** Shift-level requirements. Empty => single demand on process.defaultShift. */
    shiftRequirements: [
      {
        shiftCode: { type: String, required: true },
        minStaffing: { type: Number, required: true, min: 0, max: 20 },
      },
    ],
    /** When true, min staffing counts distinct employees (an employee may not double-count). Always true in v1. */
    countDistinctEmployees: { type: Boolean, default: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

brandProcessConfigSchema.index({ brand: 1, process: 1 }, { unique: true });

export type BrandProcessConfig = InferSchemaType<typeof brandProcessConfigSchema>;
export const BrandProcessConfig: Model<BrandProcessConfig> = mongoose.model<BrandProcessConfig>(
  'BrandProcessConfig',
  brandProcessConfigSchema
);
