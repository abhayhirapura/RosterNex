import mongoose, { Schema, type InferSchemaType, type Model } from 'mongoose';

const rosterVersionSchema = new Schema(
  {
    roster: { type: Schema.Types.ObjectId, ref: 'MonthlyRoster', required: true, index: true },
    version: { type: Number, required: true },
    action: {
      type: String,
      enum: ['generated', 'manual-edit', 'backup-applied', 'repair', 'status-change', 'regenerated'],
      required: true,
    },
    status: { type: String, default: '' },
    changedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    changeSummary: { type: String, default: '' },
    /** Compact diff stats rather than full snapshot (keeps documents small). */
    stats: {
      entriesAdded: { type: Number, default: 0 },
      entriesRemoved: { type: Number, default: 0 },
      entriesModified: { type: Number, default: 0 },
      conflictsBefore: { type: Number, default: 0 },
      conflictsAfter: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

rosterVersionSchema.index({ roster: 1, version: 1 }, { unique: true });

export type RosterVersion = InferSchemaType<typeof rosterVersionSchema>;
export const RosterVersion: Model<RosterVersion> = mongoose.model<RosterVersion>(
  'RosterVersion',
  rosterVersionSchema
);

const auditLogSchema = new Schema(
  {
    actor: { type: Schema.Types.ObjectId, ref: 'User', default: null, index: true },
    actorEmail: { type: String, default: '' },
    action: { type: String, required: true, index: true },
    entity: { type: String, required: true, index: true },
    entityId: { type: String, default: '' },
    before: { type: Schema.Types.Mixed, default: null },
    after: { type: Schema.Types.Mixed, default: null },
    metadata: { type: Schema.Types.Mixed, default: null },
    ip: { type: String, default: '' },
  },
  { timestamps: true }
);

auditLogSchema.index({ createdAt: -1 });

export type AuditLog = InferSchemaType<typeof auditLogSchema>;
export const AuditLog: Model<AuditLog> = mongoose.model<AuditLog>('AuditLog', auditLogSchema);

const notificationSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true },
    body: { type: String, default: '' },
    type: {
      type: String,
      enum: ['roster', 'leave', 'conflict', 'approval', 'system'],
      default: 'system',
    },
    link: { type: String, default: '' },
    read: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, read: 1, createdAt: -1 });

export type Notification = InferSchemaType<typeof notificationSchema>;
export const Notification: Model<Notification> = mongoose.model<Notification>(
  'Notification',
  notificationSchema
);
