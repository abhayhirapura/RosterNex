import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const publicHolidaySchema = new Schema(
  {
    date: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    /** Optional brand scope; empty = company-wide. */
    brand: { type: Schema.Types.ObjectId, ref: 'Brand', default: null, index: true },
    country: { type: String, default: 'IN' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

publicHolidaySchema.index({ date: 1, brand: 1 });

export type PublicHoliday = InferSchemaType<typeof publicHolidaySchema>;
export const PublicHoliday: Model<PublicHoliday> = mongoose.model<PublicHoliday>(
  'PublicHoliday',
  publicHolidaySchema
);
