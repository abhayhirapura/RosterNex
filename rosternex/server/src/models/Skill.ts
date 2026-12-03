import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

/** Global skill catalogue (dynamically configurable). */
const skillSchema = new Schema(
  {
    code: { type: String, required: true, unique: true, uppercase: true, trim: true },
    name: { type: String, required: true, trim: true, unique: true },
    description: { type: String, default: '' },
  },
  { timestamps: true }
);

export type Skill = InferSchemaType<typeof skillSchema>;
export const Skill: Model<Skill> = mongoose.model<Skill>('Skill', skillSchema);

const employeeSkillSchema = new Schema(
  {
    employee: { type: Schema.Types.ObjectId, ref: 'Employee', required: true, index: true },
    skill: { type: Schema.Types.ObjectId, ref: 'Skill', required: true, index: true },
    level: { type: String, enum: ['basic', 'proficient', 'expert'], default: 'proficient' },
  },
  { timestamps: true }
);

employeeSkillSchema.index({ employee: 1, skill: 1 }, { unique: true });

export type EmployeeSkill = InferSchemaType<typeof employeeSkillSchema>;
export const EmployeeSkill: Model<EmployeeSkill> = mongoose.model<EmployeeSkill>(
  'EmployeeSkill',
  employeeSkillSchema
);
