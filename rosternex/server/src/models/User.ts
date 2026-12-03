import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

export const ROLES = ['operationsManager', 'podLead', 'employee'] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', default: null, index: true },
    active: { type: Boolean, default: true },
    /** Demo accounts cannot perform destructive deletes on shared demo data. */
    demo: { type: Boolean, default: false },
    lastLoginAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export type User = InferSchemaType<typeof userSchema>;
export const User: Model<User> = mongoose.model<User>('User', userSchema);
