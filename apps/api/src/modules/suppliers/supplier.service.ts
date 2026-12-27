import {
  type DocumentView,
  type documentInputSchema,
  isOpenAt,
  type LinkView,
  licenceIsValid,
  type MissingItem,
  missingForVerification,
  type PaymentAccount,
  STAFF_ROLES,
  type SupplierInput,
  type SupplierStatus,
  type SupplierView,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { writeAudit } from '../audit/audit.model';
import { queueSmsToUser } from '../notifications/notification.service';
import { vatRegistrationChanged } from '../offers/offer.effects';
import { checkUpload, LINK_MS, markUploadUsed } from '../uploads/upload.service';
import { User } from '../users/user.model';
import {
  locationView,
  Supplier,
  type SupplierDocument,
  SupplierLocation,
  supplierView,
} from './supplier.models';

const MAX_DOCUMENTS = 30;

export const ratingOf = ({
  ratingSum,
  ratingCount,
}: Pick<SupplierDocument, 'ratingSum' | 'ratingCount'>) => ({
  ratingAverageBp: ratingCount > 0 ? Math.round((ratingSum * 10_000) / ratingCount) : 0,
  ratingCount,
});

/** The business this request acts for. Every supplier query starts from this ID (SEC-01). */
export function ownSupplierId(actor: Actor): string {
  if (!actor.role.supplierId) throw new AppError('FORBIDDEN');
  return actor.role.supplierId;
}

/** A tax number is protected by a unique index. This turns its refusal into a clear answer. */
export async function reportTakenTin<T>(work: Promise<T>): Promise<T> {
  return work.catch((error: unknown) => {
    throw isDuplicateKey(error, 'tin') ? new AppError('TIN_TAKEN') : error;
  });
}

const HOLDS_TIN: SupplierStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'CHANGES_NEEDED', 'APPROVED', 'SUSPENDED'];
async function refuseTakenTin(tin: string, ownId?: string): Promise<void> {
  const taken = await Supplier.exists({
    tin,
    status: { $in: HOLDS_TIN },
    ...(ownId ? { _id: { $ne: ownId } } : {}),
  });
  if (taken) throw new AppError('TIN_TAKEN');
}

/** What a reviewer sees must not change during the review. Rejected businesses are closed. */
const LOCKED: SupplierStatus[] = ['UNDER_REVIEW', 'REJECTED'];

/**
 * Loads the supplier for a change to it, its documents or its branches. Touching the record makes
 * MongoDB repeat this transaction if a review starts at the same moment.
 */
export async function lockForEdit(supplierId: string, session: ClientSession): Promise<SupplierDocument> {
  const supplier = await Supplier.findOneAndUpdate(
    { _id: supplierId, status: { $nin: LOCKED } },
    { $currentDate: { updatedAt: true } },
    { session, returnDocument: 'after' },
  );
  if (!supplier) throw new AppError('INVALID_STATUS');
  return supplier;
}

/** Customers see only confirmed, active branches of an approved supplier (FR-SUP-05). */
export async function syncVisibility(supplier: SupplierDocument, session: ClientSession): Promise<void> {
  await SupplierLocation.updateMany({ supplierId: supplier._id }, { $set: { visible: false } }, { session });
  if (supplier.status !== 'APPROVED') return;
  await SupplierLocation.updateMany(
    { supplierId: supplier._id, active: true, pinVerifiedAt: { $ne: null } },
    { $set: { visible: true } },
    { session },
  );
}

export async function missingItems(
  deps: Deps,
  supplier: SupplierDocument,
  session: ClientSession,
): Promise<MissingItem[]> {
  const branches = await SupplierLocation.countDocuments({ supplierId: supplier._id, active: true }).session(
    session,
  );
  const types = supplier.documents.map((document) => document.type);
  return missingForVerification(supplier.licence.expiresAt, types, branches, deps.now());
}

export async function createSupplier(deps: Deps, actor: Actor, input: SupplierInput): Promise<SupplierView> {
  // Staff who approve suppliers must not run one (design: roles, section 2).
  if (actor.user.roles.some((grant) => STAFF_ROLES.includes(grant.role))) throw new AppError('FORBIDDEN');
  await refuseTakenTin(input.tin);
  return inTransaction(async (session) => {
    const [supplier] = await Supplier.create([{ ownerUserId: actor.userId, paymentAccounts: [], ...input }], {
      session,
    });
    if (!supplier) throw new Error('Supplier was not created');
    const granted = await User.updateOne(
      { _id: actor.userId, 'roles.role': { $ne: 'supplier_owner' } },
      { $push: { roles: { role: 'supplier_owner', supplierId: supplier._id } } },
      { session },
    );
    if (granted.modifiedCount !== 1) throw new AppError('ALREADY_EXISTS');
    const target = { type: 'supplier', id: supplier.id };
    await writeAudit(deps, actor, 'ROLE_ADDED', target, { after: { role: 'supplier_owner' } }, session);
    return supplierView(supplier);
  }).catch((error: unknown) => {
    throw isDuplicateKey(error, 'ownerUserId') ? new AppError('ALREADY_EXISTS') : error;
  });
}

export async function getOwnSupplier(actor: Actor): Promise<SupplierView> {
  const supplier = await Supplier.findById(ownSupplierId(actor));
  if (!supplier) throw new AppError('NOT_FOUND');
  return supplierView(supplier);
}

/** Enough to recognise an account in the audit log without storing the whole number again. */
const maskAccounts = (accounts: readonly PaymentAccount[]) =>
  accounts.map((account) => `${account.method} ${account.provider} •••${account.accountNumber.slice(-3)}`);

export async function updateSupplier(deps: Deps, actor: Actor, input: SupplierInput): Promise<SupplierView> {
  const supplierId = ownSupplierId(actor);
  await refuseTakenTin(input.tin, supplierId);
  const work = inTransaction(async (session) => {
    const supplier = await lockForEdit(supplierId, session);
    const before = supplierView(supplier).profile;
    const accounts = input.paymentAccounts ?? before.paymentAccounts ?? [];
    const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);

    const licence = {
      number: input.licence.number,
      categories: input.licence.categories,
      expiresAt: input.licence.expiresAt,
    };
    const identityChanged =
      before.legalName !== input.legalName || before.tin !== input.tin || changed(before.licence, licence);
    if (before.licence.expiresAt !== licence.expiresAt) supplier.licenceReminders = [];
    supplier.set({ ...input, licence, paymentAccounts: accounts });

    const target = { type: 'supplier', id: supplierId };
    // What was approved is no longer what is on record, so it must be checked again.
    if (supplier.status === 'APPROVED' && identityChanged) {
      const missing = await missingItems(deps, supplier, session);
      if (missing.length > 0) throw new AppError('CHECKS_INCOMPLETE', { details: { missing } });
      supplier.status = 'SUBMITTED';
      const after = { tin: input.tin, legalName: input.legalName, licence };
      await writeAudit(deps, actor, 'SUPPLIER_IDENTITY_CHANGED', target, { before, after }, session);
      await syncVisibility(supplier, session);
    }
    // A thief with a stolen phone would change the account first, so the owner always hears about it.
    if (changed(before.paymentAccounts, accounts)) {
      const change = { before: maskAccounts(before.paymentAccounts ?? []), after: maskAccounts(accounts) };
      await writeAudit(deps, actor, 'PAYMENT_ACCOUNTS_CHANGED', target, change, session);
      await queueSmsToUser(deps, String(supplier.ownerUserId), 'sms.paymentAccounts', {}, session);
    }
    await supplier.save({ session });
    if (before.vatRegistered !== input.vatRegistered) {
      await vatRegistrationChanged(deps, supplier, actor.userId, session);
    }
    return supplierView(supplier);
  });
  return reportTakenTin(work);
}

export async function addDocument(
  deps: Deps,
  actor: Actor,
  input: z.output<typeof documentInputSchema>,
): Promise<DocumentView> {
  const file = await checkUpload(deps, actor, input.uploadId, 'DOCUMENT');
  return inTransaction(async (session) => {
    const supplier = await lockForEdit(ownSupplierId(actor), session);
    if (supplier.documents.length >= MAX_DOCUMENTS) throw new AppError('UPLOAD_INVALID');
    await markUploadUsed(deps, input.uploadId, session);
    supplier.documents.push({ type: input.type, ...file, uploadedAt: deps.now() });
    await supplier.save({ session });
    const added = supplierView(supplier).documents.at(-1);
    if (!added) throw new Error('Document was not added');
    return added;
  });
}

export async function documentLink(deps: Deps, supplierId: string, documentId: string): Promise<LinkView> {
  const supplier = await Supplier.findById(supplierId);
  const document = supplier?.documents.find((item) => String(item._id) === documentId);
  if (!document) throw new AppError('NOT_FOUND');
  const expiresAt = new Date(deps.now().getTime() + LINK_MS);
  const url = await deps.storage.downloadLink(document.storageKey, document.contentType, expiresAt);
  return { url, expiresAt: expiresAt.toISOString() };
}

export async function submitSupplier(deps: Deps, actor: Actor): Promise<SupplierView> {
  const work = inTransaction(async (session) => {
    const supplier = await lockForEdit(ownSupplierId(actor), session);
    if (!['DRAFT', 'CHANGES_NEEDED'].includes(supplier.status)) throw new AppError('INVALID_STATUS');
    const missing = await missingItems(deps, supplier, session);
    if (missing.length > 0) throw new AppError('CHECKS_INCOMPLETE', { details: { missing } });
    supplier.status = 'SUBMITTED';
    await supplier.save({ session });
    return supplierView(supplier);
  });
  return reportTakenTin(work);
}

/** The public page. Anything not approved right now does not exist for customers (AC-04). */
export async function getPublicSupplier(deps: Deps, supplierId: string) {
  const supplier = await Supplier.findOne({ _id: supplierId, status: 'APPROVED' });
  // The expiry job runs once a day; this closes the gap until then.
  if (!supplier?.approvedAt || !licenceIsValid(supplier.licence.expiresAt, deps.now())) {
    throw new AppError('NOT_FOUND');
  }
  const branches = await SupplierLocation.find({ supplierId, visible: true });
  return {
    id: supplier.id,
    tradeName: supplier.tradeName,
    verifiedAt: supplier.approvedAt.toISOString(),
    ...ratingOf(supplier),
    locations: branches.map((branch) => {
      const { name, pin, hours } = locationView(branch).location;
      const openNow = isOpenAt(hours, deps.now());
      return {
        id: branch.id,
        supplierId: supplier.id,
        supplierName: supplier.tradeName,
        name,
        pin,
        hours,
        openNow,
      };
    }),
  };
}
