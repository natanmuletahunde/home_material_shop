import type { ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { type AuditActor, writeAudit } from '../audit/audit.model';
import { queueSmsToUser, type Template } from '../notifications/notification.service';
import { cancelWaitingOrders } from '../orders/cancel';
import { Supplier } from './supplier.models';
import { syncVisibility } from './supplier.service';

/**
 * Hides a shop at once and cancels the orders it has not accepted yet. What it accepted stays open
 * (business logic, section 13). An administrator, a complaint and an expired licence all end here.
 */
export async function suspendSupplier(
  deps: Deps,
  actor: Actor | AuditActor,
  supplierId: string,
  reason: string,
  session: ClientSession,
  sms: Template = 'sms.supplierSuspended',
): Promise<void> {
  const supplier = await Supplier.findById(supplierId).session(session);
  if (!supplier) throw new AppError('NOT_FOUND');
  if (supplier.status !== 'APPROVED') throw new AppError('INVALID_STATUS');
  supplier.status = 'SUSPENDED';
  supplier.lastReason = reason;
  supplier.reviews.push({ decision: 'SUSPEND', reason, adminId: actor.userId, at: deps.now() } as never);
  await supplier.save({ session });
  await syncVisibility(supplier, session);
  const cancelled = await cancelWaitingOrders(deps, supplierId, reason, session);
  const change = { before: { status: 'APPROVED' }, after: { status: 'SUSPENDED', reason, cancelled } };
  await writeAudit(deps, actor, 'SUPPLIER_SUSPEND', { type: 'supplier', id: supplierId }, change, session);
  await queueSmsToUser(deps, String(supplier.ownerUserId), sms, {}, session);
}
