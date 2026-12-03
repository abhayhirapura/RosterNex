import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const shiftSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    start: { type: String, required: true }, // HH:MM
    end: { type: String, required: true }, // HH:MM
    overnight: { type: Boolean, default: false },
    /** Codes of shifts that may be combined with this one on the same day (compatibility). */
    compatibleWith: [{ type: String, uppercase: true }],
    /** Whether an employee may be moved from this shift to another without notice (soft). */
    active: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
    notes: { type: String, default: '' },
  },
  { timestamps: true }
);

export type Shift = InferSchemaType<typeof shiftSchema>;
export const Shift: Model<Shift> = mongoose.model<Shift>('Shift', shiftSchema);
