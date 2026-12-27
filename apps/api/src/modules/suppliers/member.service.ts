import {
  type InvitationView,
  MEMBER_ROLES,
  type MemberRole,
  type MemberView,
  maskMobile,
  STAFF_ROLES,
  type staffInviteSchema,
  type UserView,
} from '@hm/shared';
import type { z } from 'zod';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { countUse, type Limit } from '../../platform/rate-limit';
import { writeAudit } from '../audit/audit.model';
import { queueSmsToPhone } from '../notifications/notification.service';
import { refuseWithOpenDeliveries } from '../orders/in-use';
import { User, userView } from '../users/user.model';
import { Invitation, Supplier, SupplierLocation } from './supplier.models';
import { ownSupplierId } from './supplier.service';

const INVITE_MS = 14 * 24 * 60 * 60_000;
/** Each invitation sends an SMS to a number the owner typed, so this must not become a spam tool. */
const PER_SUPPLIER: Limit = { name: 'invite', max: 20, windowSeconds: 86_400 };

const isMemberRole = (role: string): role is MemberRole => (MEMBER_ROLES as readonly string[]).includes(role);

export async function listMembers(deps: Deps, actor: Actor): Promise<MemberView[]> {
  const supplierId = ownSupplierId(actor);
  const [users, invitations] = await Promise.all([
    User.find({ roles: { $elemMatch: { supplierId, role: { $in: [...MEMBER_ROLES] } } } }).sort({ name: 1 }),
    Invitation.find({ supplierId, expiresAt: { $gt: deps.now() } }).sort({ _id: 1 }),
  ]);
  const active = users.map((user): MemberView => {
    const grants = userView(user).roles.filter((grant) => grant.supplierId === supplierId);
    return {
      id: user.id,
      name: user.name,
      phone: maskMobile(user.phone),
      roles: grants.map((grant) => grant.role).filter(isMemberRole),
      locationIds: grants.flatMap((grant) => grant.locationIds ?? []),
      status: 'ACTIVE',
    };
  });
  return [...active, ...invitations.map(invitedView)];
}

function invitedView(invitation: InstanceType<typeof Invitation>): MemberView {
  return {
    id: invitation.id,
    phone: maskMobile(invitation.phone),
    roles: [invitation.role],
    locationIds: invitation.locationIds.map(String),
    status: 'INVITED',
  };
}

/** The answer is the same whether or not the number has an account, so numbers cannot be probed. */
export async function inviteMember(
  deps: Deps,
  actor: Actor,
  input: z.output<typeof staffInviteSchema>,
): Promise<MemberView> {
  const supplierId = ownSupplierId(actor);
  const locationIds = input.role === 'supplier_staff' ? [...new Set(input.locationIds)] : [];
  const known = await SupplierLocation.countDocuments({
    _id: { $in: locationIds },
    supplierId,
    active: true,
  });
  if (known !== locationIds.length) {
    throw new AppError('VALIDATION', { fields: [{ path: 'locationIds', message: 'unknown branch' }] });
  }
  const grant = { $elemMatch: { supplierId, role: input.role } };
  if (await User.exists({ phone: input.phone, roles: grant })) throw new AppError('ALREADY_EXISTS');
  await countUse(PER_SUPPLIER, supplierId, deps.now().getTime());

  return inTransaction(async (session) => {
    const expiresAt = new Date(deps.now().getTime() + INVITE_MS);
    const [invitation] = await Invitation.create(
      [{ supplierId, phone: input.phone, role: input.role, locationIds, expiresAt }],
      { session },
    );
    if (!invitation) throw new Error('Invitation was not created');
    await queueSmsToPhone(deps, input.phone, actor.user.language, 'sms.invitation', session);
    return invitedView(invitation);
  }).catch((error: unknown) => {
    throw isDuplicateKey(error) ? new AppError('ALREADY_EXISTS') : error;
  });
}

/** Works at once, because roles are read on every request. */
export async function removeMember(deps: Deps, actor: Actor, memberId: string): Promise<void> {
  const supplierId = ownSupplierId(actor);
  await inTransaction(async (session) => {
    const withdrawn = await Invitation.deleteOne({ _id: memberId, supplierId }, { session });
    if (withdrawn.deletedCount === 1) return;
    await refuseWithOpenDeliveries({ driverId: memberId, supplierId }, session);
    const mine = { supplierId, role: { $in: [...MEMBER_ROLES] } };
    const removed = await User.updateOne(
      { _id: memberId, roles: { $elemMatch: mine } },
      { $pull: { roles: mine } },
      { session },
    );
    if (removed.modifiedCount !== 1) throw new AppError('NOT_FOUND');
    const target = { type: 'user', id: memberId };
    await writeAudit(deps, actor, 'ROLE_REMOVED', target, { before: { supplierId } }, session);
  });
}

export async function listInvitations(deps: Deps, actor: Actor): Promise<InvitationView[]> {
  const invitations = await Invitation.find({ phone: actor.user.phone, expiresAt: { $gt: deps.now() } });
  const suppliers = await Supplier.find({ _id: { $in: invitations.map((item) => item.supplierId) } });
  const names = new Map(suppliers.map((supplier) => [supplier.id as string, supplier.tradeName]));
  return invitations.flatMap((item) => {
    const supplierName = names.get(String(item.supplierId));
    return supplierName
      ? [{ id: item.id, supplierName, role: item.role, expiresAt: item.expiresAt.toISOString() }]
      : [];
  });
}

export async function answerInvitation(
  deps: Deps,
  actor: Actor,
  invitationId: string,
  accept: boolean,
): Promise<UserView> {
  if (actor.user.roles.some((grant) => STAFF_ROLES.includes(grant.role))) throw new AppError('FORBIDDEN');
  return inTransaction(async (session) => {
    const invitation = await Invitation.findOneAndDelete(
      { _id: invitationId, phone: actor.user.phone, expiresAt: { $gt: deps.now() } },
      { session },
    );
    if (!invitation) throw new AppError('NOT_FOUND');
    if (!accept) return actor.user;

    const { role, supplierId, locationIds } = invitation;
    const user = await User.findOneAndUpdate(
      { _id: actor.userId, 'roles.role': { $ne: role } },
      {
        $push: { roles: { role, supplierId, ...(role === 'supplier_staff' ? { locationIds } : {}) } },
      },
      { session, returnDocument: 'after' },
    );
    // Someone who already works elsewhere in this role must leave there first.
    if (!user) throw new AppError('ALREADY_EXISTS');
    const target = { type: 'user', id: actor.userId };
    const after = { role, supplierId: String(supplierId) };
    await writeAudit(deps, actor, 'ROLE_ADDED', target, { after }, session);
    return userView(user);
  });
}
