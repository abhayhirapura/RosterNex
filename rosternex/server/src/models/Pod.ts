import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const podSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, default: '' },
    lead: { type: Schema.Types.ObjectId, ref: 'Employee', default: null },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export type Pod = InferSchemaType<typeof podSchema>;
export const Pod: Model<Pod> = mongoose.model<Pod>('Pod', podSchema);
