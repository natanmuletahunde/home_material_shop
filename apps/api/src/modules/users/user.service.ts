import type { UserView, userPatchSchema } from '@hm/shared';
import type { z } from 'zod';
import { inTransaction } from '../../platform/database';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { Address } from '../addresses/address.model';
import { writeAudit } from '../audit/audit.model';
import { Session } from '../auth/auth.models';
import { Cart } from '../cart/cart.model';
import { Notification, PushToken } from '../notifications/notification.model';
import { refuseWithOpenOrders } from '../orders/in-use';
import { User, userView } from './user.model';

export async function updateMe(actor: Actor, patch: z.output<typeof userPatchSchema>): Promise<UserView> {
  const user = await User.findByIdAndUpdate(
    actor.userId,
    { $set: patch },
    { returnDocument: 'after', runValidators: true },
  );
  if (!user) throw new AppError('NOT_FOUND');
  return userView(user);
}

/**
 * Removes the person's name and phone but keeps the record, because past orders point to it.
 * People with a business, delivery or staff role must hand that over first.
 */
export async function deleteMe(deps: Deps, actor: Actor): Promise<void> {
  if (actor.user.roles.some((grant) => grant.role !== 'customer')) throw new AppError('IN_USE');
  await inTransaction(async (session) => {
    await refuseWithOpenOrders({ customerId: actor.userId }, session);
    const mine = { userId: actor.userId };
    for (const model of [Address, Cart, PushToken, Notification]) {
      await (model as typeof Cart).deleteMany(mine, { session });
    }
    await User.updateOne(
      { _id: actor.userId },
      { $set: { status: 'DELETED', name: 'Deleted user', phone: `deleted:${actor.userId}` } },
      { session },
    );
    await Session.updateMany(
      { userId: actor.userId, revokedAt: null },
      { $set: { revokedAt: deps.now() } },
      { session },
    );
    await writeAudit(
      deps,
      actor,
      'USER_DELETED_OWN_ACCOUNT',
      { type: 'user', id: actor.userId },
      {},
      session,
    );
  });
}
