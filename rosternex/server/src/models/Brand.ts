import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

/**
 * Operating calendar types:
 *  A = 365-day operations (works Sundays and public holidays)
 *  B = Daily operations excluding public holidays (works Sundays, closed on public holidays)
 *  C = Sundays and public holidays off
 */
export const CALENDAR_TYPES = ['A', 'B', 'C'] as const;
export type CalendarType = (typeof CALENDAR_TYPES)[number];

const brandSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, unique: true },
    client: { type: String, default: '' },
    pod: { type: Schema.Types.ObjectId, ref: 'Pod', default: null, index: true },
    calendarType: { type: String, enum: CALENDAR_TYPES, default: 'B' },
    /** Custom working weekdays; when empty, derived from calendarType (mon-sat for B/C, all for A). */
    customWorkingWeekdays: [{ type: String, enum: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] }],
    /** Date-specific exceptions: closed=true forces closed; open=true forces open. */
    dateExceptions: [
      {
        date: { type: String, required: true },
        closed: { type: Boolean, default: false },
        open: { type: Boolean, default: false },
        reason: { type: String, default: '' },
      },
    ],
    status: { type: String, enum: ['active', 'inactive'], default: 'active', index: true },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

brandSchema.index({ status: 1, calendarType: 1 });

export type Brand = InferSchemaType<typeof brandSchema>;
export const Brand: Model<Brand> = mongoose.model<Brand>('Brand', brandSchema);
