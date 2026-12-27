import { z } from 'zod';
import { route } from '../../platform/http';
import { beforeCursor, pagingFields, toPage } from '../../platform/paging';
import { AuditLog } from './audit.model';

const DAY_MS = 86_400_000;
const startOfDay = (day: string) => new Date(`${day}T00:00:00+03:00`);

export const auditRoutes = [
  route({
    id: 'listAuditLogs',
    method: 'get',
    path: '/admin/audit-logs',
    access: ['admin'],
    query: z.strictObject({
      actorId: z
        .string()
        .regex(/^[0-9a-f]{24}$/)
        .optional(),
      targetType: z.string().min(1).max(40).optional(),
      targetId: z.string().min(1).max(40).optional(),
      /** Whole days in Addis Ababa time; the last day is included. */
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
      ...pagingFields,
    }),
    handle: async ({ query }) => {
      const { actorId, targetType, targetId, from, to, cursor, limit } = query;
      const createdAt = {
        ...(from ? { $gte: startOfDay(from) } : {}),
        ...(to ? { $lt: new Date(startOfDay(to).getTime() + DAY_MS) } : {}),
      };
      const entries = await AuditLog.find({
        ...beforeCursor(cursor),
        ...(actorId ? { actorId } : {}),
        ...(targetType ? { targetType } : {}),
        ...(targetId ? { targetId } : {}),
        ...(from || to ? { createdAt } : {}),
      })
        .sort({ _id: -1 })
        .limit(limit + 1);
      return toPage(entries, limit, (entry) => ({
        id: entry.id as string,
        role: entry.role,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId,
        at: entry.createdAt.toISOString(),
        ...(entry.actorId ? { actorId: String(entry.actorId) } : {}),
        ...(entry.requestId ? { requestId: entry.requestId } : {}),
        ...(entry.before ? { before: entry.before } : {}),
        ...(entry.after ? { after: entry.after } : {}),
      }));
    },
  }),
];
