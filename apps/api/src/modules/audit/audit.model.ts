import { type ClientSession, model, Schema, Types } from 'mongoose';
import type { Actor, Deps } from '../../platform/http';
import { STRICT } from '../../platform/schema';

const schema = new Schema(
  {
    /** Missing when the system acted by itself. */
    actorId: { type: Types.ObjectId },
    role: { type: String, required: true },
    action: { type: String, required: true },
    targetType: { type: String, required: true },
    targetId: { type: String, required: true },
    before: { type: Schema.Types.Mixed },
    after: { type: Schema.Types.Mixed },
    requestId: { type: String },
    createdAt: { type: Date, required: true },
  },
  {
    ...STRICT,
    collection: 'auditLogs',
    versionKey: false,
  },
);
schema.index({ targetType: 1, targetId: 1, createdAt: -1 });
schema.index({ actorId: 1, createdAt: -1 });

export const AuditLog = model('AuditLog', schema);

export interface AuditActor {
  userId?: string;
  role: { role: string };
  requestId?: string;
}
export const SYSTEM: AuditActor = { role: { role: 'system' } };

/** There is deliberately no function to change or delete an entry (SEC-08). */
export async function writeAudit(
  deps: Pick<Deps, 'now'>,
  actor: Actor | AuditActor,
  action: string,
  target: { type: string; id: string },
  change: { before?: unknown; after?: unknown } = {},
  session?: ClientSession,
): Promise<void> {
  const entry = {
    actorId: actor.userId,
    role: actor.role.role,
    action,
    targetType: target.type,
    targetId: target.id,
    requestId: actor.requestId,
    createdAt: deps.now(),
    ...change,
  };
  await AuditLog.create([entry], session ? { session } : {});
}
