import {
  addisDay,
  type Decision,
  type LinkView,
  type LocationView,
  type MissingItem,
  maskMobile,
  type SupplierDecision,
  type SupplierStatus,
  type SupplierView,
  type VerificationChecks,
} from '@hm/shared';
import { inTransaction } from '../../platform/database';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, escapeRegex, toPage } from '../../platform/paging';
import { SYSTEM, writeAudit } from '../audit/audit.model';
import { queueSmsToUser, type Template } from '../notifications/notification.service';
import { expirePrices } from '../offers/offer.effects';
import { User } from '../users/user.model';
import {
  locationView,
  Supplier,
  type SupplierDocument,
  SupplierLocation,
  supplierView,
} from './supplier.models';
import { documentLink, missingItems, reportTakenTin, syncVisibility } from './supplier.service';
import { suspendSupplier } from './suspension.service';

/** Support staff help callers but never see licence documents. */
function viewFor(actor: Actor, supplier: SupplierDocument): SupplierView {
  const view = supplierView(supplier);
  return actor.role.role === 'admin' ? view : { ...view, documents: [] };
}

export async function listSuppliers(
  actor: Actor,
  query: { status?: SupplierStatus; q?: string; locationCheck?: 'NEEDED'; cursor?: string; limit: number },
) {
  const search = query.q && { $regex: escapeRegex(query.q), $options: 'i' };
  const waiting =
    query.locationCheck &&
    (await SupplierLocation.distinct('supplierId', { active: true, pinVerifiedAt: null }));
  const suppliers = await Supplier.find({
    ...beforeCursor(query.cursor),
    ...(query.status ? { status: query.status } : {}),
    ...(search ? { $or: [{ tradeName: search }, { legalName: search }, { tin: search }] } : {}),
    ...(waiting ? { $and: [{ _id: { $in: waiting } }] } : {}),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  return toPage(suppliers, query.limit, (supplier) => viewFor(actor, supplier));
}

export async function getSupplierFile(actor: Actor, supplierId: string) {
  const supplier = await Supplier.findById(supplierId);
  if (!supplier) throw new AppError('NOT_FOUND');
  const [owner, branches] = await Promise.all([
    User.findById(supplier.ownerUserId),
    SupplierLocation.find({ supplierId, active: true }).sort({ _id: 1 }),
  ]);
  const phone = owner?.phone ?? '-';
  return {
    supplier: viewFor(actor, supplier),
    ownerName: owner?.name ?? '-',
    ownerPhone: actor.role.role === 'admin' ? phone : maskMobile(phone),
    locations: branches.map(locationView),
    reviews: supplier.reviews.map((review) => ({
      decision: review.decision,
      at: review.at.toISOString(),
      ...(review.reason ? { reason: review.reason } : {}),
      ...(review.checks ? { checks: plainChecks(review.checks) } : {}),
      ...(review.adminId ? { adminId: String(review.adminId) } : {}),
    })),
  };
}

function plainChecks(checks: VerificationChecks): VerificationChecks {
  const { licenceValid, tinValid, categoryMatches, phoneConfirmed, locationConfirmed, evidence } = checks;
  return { licenceValid, tinValid, categoryMatches, phoneConfirmed, locationConfirmed, evidence };
}

/** Written to the audit log before the link exists, so no view can go unrecorded. */
export async function openDocument(
  deps: Deps,
  actor: Actor,
  supplierId: string,
  documentId: string,
): Promise<LinkView> {
  const link = await documentLink(deps, supplierId, documentId);
  const target = { type: 'supplier', id: supplierId };
  await writeAudit(deps, actor, 'DOCUMENT_OPENED', target, { after: { documentId } });
  return link;
}

type Step = { from: readonly SupplierStatus[]; to: SupplierStatus; sms?: Template };
const STEPS: Record<Exclude<Decision, 'SUSPEND'>, Step> = {
  // A rejected business can be looked at again, for example when the rejection was a mistake.
  START_REVIEW: { from: ['SUBMITTED', 'REJECTED'], to: 'UNDER_REVIEW' },
  APPROVE: { from: ['UNDER_REVIEW'], to: 'APPROVED', sms: 'sms.supplierApproved' },
  REJECT: { from: ['UNDER_REVIEW'], to: 'REJECTED', sms: 'sms.supplierRejected' },
  REQUEST_CHANGES: { from: ['UNDER_REVIEW'], to: 'CHANGES_NEEDED', sms: 'sms.supplierChanges' },
  RESTORE: { from: ['SUSPENDED'], to: 'APPROVED', sms: 'sms.supplierRestored' },
};

export async function decideSupplier(
  deps: Deps,
  actor: Actor,
  supplierId: string,
  input: SupplierDecision,
): Promise<SupplierView> {
  const { decision } = input;
  if (decision === 'SUSPEND') {
    return inTransaction(async (session) => {
      await suspendSupplier(deps, actor, supplierId, input.reason ?? '-', session);
      const suspended = await Supplier.findById(supplierId).session(session);
      if (!suspended) throw new AppError('NOT_FOUND');
      return supplierView(suspended);
    });
  }
  const step = STEPS[decision];
  const work = inTransaction(async (session) => {
    const supplier = await Supplier.findById(supplierId).session(session);
    if (!supplier) throw new AppError('NOT_FOUND');
    if (!step.from.includes(supplier.status)) throw new AppError('INVALID_STATUS');

    if (step.to === 'APPROVED') {
      const missing: MissingItem[] = await missingItems(deps, supplier, session);
      if (!input.checks || Object.values(input.checks).includes(false)) missing.push('CHECKS');
      if (missing.length > 0) throw new AppError('CHECKS_INCOMPLETE', { details: { missing } });
      supplier.approvedAt = deps.now();
      await SupplierLocation.updateMany(
        { supplierId, active: true, pinVerifiedAt: null },
        { $set: { pinVerifiedAt: deps.now() } },
        { session },
      );
    }
    const before = { status: supplier.status };
    supplier.status = step.to;
    supplier.lastReason = step.to === 'APPROVED' ? undefined : (input.reason ?? supplier.lastReason);
    supplier.reviews.push({
      decision: input.decision,
      reason: input.reason,
      checks: input.checks,
      adminId: actor.userId,
      at: deps.now(),
    });
    await supplier.save({ session });
    await syncVisibility(supplier, session);
    // Prices from before a suspension may be old (business logic, section 13).
    if (input.decision === 'RESTORE') await expirePrices(deps, supplierId, session);
    const after = { status: step.to, reason: input.reason, checks: input.checks };
    await writeAudit(
      deps,
      actor,
      `SUPPLIER_${input.decision}`,
      { type: 'supplier', id: supplierId },
      { before, after },
      session,
    );
    if (step.sms) await queueSmsToUser(deps, String(supplier.ownerUserId), step.sms, {}, session);
    return supplierView(supplier);
  });
  return reportTakenTin(work);
}

/** For branches added or moved after the approval. */
export async function confirmLocation(
  deps: Deps,
  actor: Actor,
  supplierId: string,
  locationId: string,
  evidence: string,
): Promise<LocationView> {
  return inTransaction(async (session) => {
    const supplier = await Supplier.findById(supplierId).session(session);
    const branch = await SupplierLocation.findOne({ _id: locationId, supplierId, active: true }).session(
      session,
    );
    if (!supplier || !branch) throw new AppError('NOT_FOUND');
    if (supplier.status !== 'APPROVED') throw new AppError('INVALID_STATUS');
    branch.pinVerifiedAt = deps.now();
    await branch.save({ session });
    await syncVisibility(supplier, session);
    const target = { type: 'supplierLocation', id: locationId };
    const after = { evidence, coordinates: [...branch.pin.coordinates] };
    await writeAudit(deps, actor, 'LOCATION_CONFIRMED', target, { after }, session);
    return locationView(branch);
  });
}

const REMINDER_DAYS = [30, 14, 3];
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;

/** Job: suspends suppliers whose licence has expired and reminds the others in time (BR-TRU-02). */
export async function checkLicences(deps: Deps): Promise<{ suspended: number; reminded: number }> {
  const today = addisDay(deps.now());
  const result = { suspended: 0, reminded: 0 };

  const expired = await Supplier.find({ status: 'APPROVED', 'licence.expiresAt': { $lt: today } });
  for (const { id } of expired) {
    if (await suspendExpired(deps, id, today)) result.suspended += 1;
  }

  const limit = addisDay(new Date(deps.now().getTime() + Math.max(...REMINDER_DAYS) * 86_400_000));
  const soon = await Supplier.find({ status: 'APPROVED', 'licence.expiresAt': { $gte: today, $lte: limit } });
  for (const supplier of soon) {
    const days = dayNumber(supplier.licence.expiresAt) - dayNumber(today);
    const due = REMINDER_DAYS.filter((limitDays) => days <= limitDays);
    if (due.every((limitDays) => supplier.licenceReminders.includes(limitDays))) continue;
    const reminded = await inTransaction(async (session) => {
      const marked = await Supplier.updateOne(
        // The licence may have been renewed, or another worker may have sent it, since the list was read.
        {
          _id: supplier._id,
          'licence.expiresAt': supplier.licence.expiresAt,
          licenceReminders: { $not: { $all: due } },
        },
        { $set: { licenceReminders: due } },
        { session },
      );
      if (marked.modifiedCount !== 1) return false;
      await queueSmsToUser(deps, String(supplier.ownerUserId), 'sms.licenceReminder', { days }, session);
      return true;
    });
    if (reminded) result.reminded += 1;
  }
  return result;
}

async function suspendExpired(deps: Deps, supplierId: string, today: string): Promise<boolean> {
  return inTransaction(async (session) => {
    const supplier = await Supplier.findOne({
      _id: supplierId,
      status: 'APPROVED',
      'licence.expiresAt': { $lt: today },
    }).session(session);
    if (!supplier) return false;
    const reason = `Licence expired on ${supplier.licence.expiresAt}`;
    await suspendSupplier(deps, SYSTEM, supplierId, reason, session, 'sms.licenceExpired');
    return true;
  });
}
