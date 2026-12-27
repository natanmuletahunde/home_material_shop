/** Drivers, their steps and the proof of delivery (business logic, section 11). */
import {
  type CountedItem,
  type DeliveryCompleteInput,
  type DeliveryEventInput,
  type DeliveryFailInput,
  type DeliveryStatus,
  type DeliveryView,
  type DriverView,
  fitsRoad,
  type Page,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { plainAddress } from '../addresses/address.model';
import { SYSTEM } from '../audit/audit.model';
import { openComplaint } from '../complaints/complaint.service';
import { publicLocation } from '../market/market.service';
import { notify, shopUsers } from '../notifications/notification.service';
import { codeKey, isOrderCode } from '../orders/code';
import {
  changePart,
  dispatchGoods,
  enterCounted,
  findPart,
  finishIfPaid,
  moveTo,
  requireStatus,
  savePart,
} from '../orders/lifecycle';
import { Order, SupplierOrder, type SupplierOrderDocument } from '../orders/order.models';
import { amountDue, itemViews } from '../orders/order.view';
import { addPayment, cashAllowed, reportUsedReference } from '../payments/payment.service';
import { SupplierLocation, Vehicle } from '../suppliers/supplier.models';
import { ownSupplierId } from '../suppliers/supplier.service';
import { checkUpload, LINK_MS, markUploadUsed, type StoredFile } from '../uploads/upload.service';
import { User } from '../users/user.model';
import {
  Delivery,
  type DeliveryDocument,
  latestDelivery,
  MAX_CODE_ATTEMPTS,
  OPEN_DELIVERY,
} from './delivery.model';

async function deliveryView(deps: Deps, delivery: DeliveryDocument): Promise<DeliveryView> {
  const part = await SupplierOrder.findById(delivery.supplierOrderId);
  const [order, branch, driver, vehicle] = await Promise.all([
    Order.findById(part?.orderId),
    SupplierLocation.findById(part?.locationId),
    User.findById(delivery.driverId),
    Vehicle.findById(delivery.vehicleId),
  ]);
  if (!part || !order?.address || !branch || !vehicle)
    throw new Error(`Delivery ${delivery.id} is incomplete`);
  const files = [...(delivery.proof?.photos ?? []), ...(delivery.failure?.photos ?? [])];
  const until = new Date(deps.now().getTime() + LINK_MS);
  const photoUrls = await Promise.all(
    files.map((file) => deps.storage.downloadLink(file.storageKey, file.contentType, until)),
  );
  const { proof, failure } = delivery;
  const note = failure?.note ?? proof?.reason;
  return {
    id: delivery.id,
    supplierOrderId: part.id,
    status: delivery.status,
    pickup: publicLocation(deps, branch, part.supplierName),
    dropOff: plainAddress(order.address),
    items: itemViews(part),
    amountDue: Math.max(0, amountDue(part) - part.paidSantim),
    cashAllowed: await cashAllowed(part),
    windowStart: part.delivery.windowStart.toISOString(),
    windowEnd: part.delivery.windowEnd.toISOString(),
    needsCustomerConfirmation: part.needsCustomerConfirmation,
    orderNumber: part.number,
    attempt: delivery.attempt,
    trips: part.delivery.trips,
    driverId: String(delivery.driverId),
    driverName: driver?.name ?? '-',
    vehicleId: vehicle.id,
    vehiclePlate: vehicle.plate,
    codeBlocked: delivery.codeAttempts >= MAX_CODE_ATTEMPTS,
    ...(proof?.recipientName ? { recipientName: proof.recipientName } : {}),
    ...(failure ? { failureReason: failure.reason } : {}),
    ...(note ? { note } : {}),
    ...(photoUrls.length > 0 ? { photoUrls } : {}),
  };
}

/** Drivers see their own deliveries. Everyone else sees those of the orders they may see. */
async function findDelivery(
  actor: Actor,
  id: string,
  session: ClientSession | null = null,
): Promise<DeliveryDocument> {
  const isDriver = actor.role.role === 'driver';
  const mine = isDriver ? { driverId: actor.userId, supplierId: ownSupplierId(actor) } : {};
  const delivery = await Delivery.findOne({ _id: id, ...mine }).session(session);
  if (!delivery) throw new AppError('NOT_FOUND');
  if (!isDriver) await findPart(actor, String(delivery.supplierOrderId), session);
  return delivery;
}

export const getDelivery = async (deps: Deps, actor: Actor, id: string): Promise<DeliveryView> =>
  deliveryView(deps, await findDelivery(actor, id));

export async function listDeliveries(
  deps: Deps,
  filter: Record<string, unknown>,
  query: { state?: 'OPEN' | 'DONE'; status?: DeliveryStatus; cursor?: string; limit: number },
): Promise<Page<DeliveryView>> {
  const deliveries = await Delivery.find({
    ...filter,
    ...(query.state
      ? { status: query.state === 'OPEN' ? OPEN_DELIVERY : { $in: ['DELIVERED', 'FAILED'] } }
      : {}),
    ...(query.status ? { status: query.status } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(deliveries, query.limit, (delivery) => delivery);
  return { ...page, items: await Promise.all(page.items.map((delivery) => deliveryView(deps, delivery))) };
}

/** The drivers of the business, and the owner, who may drive as well. */
const driversOf = (supplierId: string) => ({
  status: 'ACTIVE' as const,
  roles: { $elemMatch: { supplierId, role: { $in: ['driver', 'supplier_owner'] as const } } },
});
export async function listDrivers(actor: Actor): Promise<DriverView[]> {
  const drivers = await User.find(driversOf(ownSupplierId(actor))).sort({ name: 1 });
  return drivers.map((driver) => ({ id: driver.id, name: driver.name }));
}

export async function assignDelivery(
  deps: Deps,
  actor: Actor,
  supplierOrderId: string,
  { driverId, vehicleId }: { driverId: string; vehicleId: string },
): Promise<DeliveryView> {
  const supplierId = ownSupplierId(actor);
  await changePart(deps, actor, supplierOrderId, null, async (part, session) => {
    requireStatus(part, 'ACCEPTED', 'PREPARING', 'READY');
    if (part.delivery.method !== 'DELIVERY') throw new AppError('INVALID_STATUS');
    const driver = await User.findOne({ _id: driverId, ...driversOf(supplierId) }).session(session);
    if (!driver) throw invalidField('driverId', 'does not work for this business');
    const vehicle = await Vehicle.findOne({ _id: vehicleId, supplierId, active: true }).session(session);
    if (!vehicle) throw invalidField('vehicleId', 'is not one of your vehicles');
    const order = await Order.findById(part.orderId).session(session);
    if (!fitsRoad(vehicle.vehicleClass, order?.address?.access?.maxVehicleClass ?? 'HEAVY')) {
      throw invalidField('vehicleId', 'is too large for the road to the customer');
    }
    const last = await latestDelivery(part._id).session(session);
    let delivery = last?.status === 'ASSIGNED' ? last : null;
    const changedDriver = !delivery?.driverId.equals(driver._id);
    if (delivery) {
      delivery.set({ driverId, vehicleId });
      await delivery.save({ session });
    } else {
      const attempt = (last?.attempt ?? 0) + 1;
      const record = { supplierOrderId, supplierId, attempt, driverId, vehicleId, events: [] };
      [delivery = null] = await Delivery.create([record], { session });
    }
    if (delivery && changedDriver) {
      const params = { number: part.number };
      const link = `delivery/${delivery.id as string}`;
      await notify(deps, session, [driverId], 'deliveryAssigned', { params, link, sms: true });
    }
  });
  const delivery = await latestDelivery(supplierOrderId);
  if (!delivery) throw new AppError('NOT_FOUND');
  return deliveryView(deps, delivery);
}

/** The goods leave the shop with the first step the driver reports. */
async function dispatchIfNeeded(
  deps: Deps,
  session: ClientSession,
  actor: Actor,
  part: SupplierOrderDocument,
  delivery: DeliveryDocument,
): Promise<void> {
  if (part.status === 'IN_DELIVERY') return;
  requireStatus(part, 'READY');
  // While the customer waits for an answer to a cancellation, the truck must not leave.
  if (part.cancelRequest) throw new AppError('INVALID_STATUS');
  await dispatchGoods(deps, session, part, actor.userId);
  moveTo(deps, part, 'IN_DELIVERY', actor);
  await notify(deps, session, [part.customerId], 'dispatched', {
    params: { number: part.number },
    link: `order/${String(part.orderId)}`,
    sms: true,
    codeFor: codeKey(part.id, delivery.attempt),
  });
}

const STEP_ORDER: readonly DeliveryStatus[] = ['ASSIGNED', 'LOADED', 'ON_THE_WAY', 'ARRIVED'];
const isOpen = (delivery: DeliveryDocument) => STEP_ORDER.includes(delivery.status);
const isRepeat = (delivery: DeliveryDocument, clientEventId: string) =>
  delivery.events.some((event) => event.clientEventId === clientEventId);

function logEvent(
  deps: Deps,
  delivery: DeliveryDocument,
  status: DeliveryStatus,
  { clientEventId, happenedAt, pin }: Pick<DeliveryEventInput, 'clientEventId' | 'happenedAt' | 'pin'>,
): void {
  delivery.events.push({
    clientEventId,
    status,
    happenedAt: new Date(happenedAt),
    receivedAt: deps.now(),
    ...(pin ? { pin } : {}),
  });
}

/** Loads both records, lets the caller change them, and saves them together. */
async function changeDelivery(
  deps: Deps,
  actor: Actor,
  id: string,
  clientEventId: string,
  work: (delivery: DeliveryDocument, part: SupplierOrderDocument, session: ClientSession) => Promise<void>,
): Promise<DeliveryView> {
  await inTransaction(async (session) => {
    const delivery = await findDelivery(actor, id, session);
    if (isRepeat(delivery, clientEventId)) return;
    const part = await SupplierOrder.findById(delivery.supplierOrderId).session(session);
    if (!part) throw new AppError('NOT_FOUND');
    await work(delivery, part, session);
    await delivery.save({ session });
    await savePart(part, session);
  }).catch(reportUsedReference);
  return getDelivery(deps, actor, id);
}

/** Steps can arrive late or twice when the driver had no connection. They never lead backwards. */
export const addDeliveryEvent = (deps: Deps, actor: Actor, id: string, input: DeliveryEventInput) =>
  changeDelivery(deps, actor, id, input.clientEventId, async (delivery, part, session) => {
    logEvent(deps, delivery, input.status, input);
    if (!isOpen(delivery)) return;
    await dispatchIfNeeded(deps, session, actor, part, delivery);
    if (STEP_ORDER.indexOf(input.status) > STEP_ORDER.indexOf(delivery.status))
      delivery.status = input.status;
  });

type Proof = { type: 'CODE' | 'PHOTO'; wrongCode: boolean };

/** Counts the attempt outside the transaction, so that a wrong guess stays counted. */
async function checkProof(
  deps: Deps,
  delivery: DeliveryDocument,
  input: DeliveryCompleteInput,
): Promise<Proof> {
  const hasPhoto = Boolean(input.photoUploadIds && input.recipientName && input.fallbackReason);
  if (!input.code) return { type: 'PHOTO', wrongCode: false };
  const counted = await Delivery.updateOne(
    { _id: delivery._id, codeAttempts: { $lt: MAX_CODE_ATTEMPTS } },
    { $inc: { codeAttempts: 1 } },
  );
  const key = codeKey(String(delivery.supplierOrderId), delivery.attempt);
  if (counted.modifiedCount === 1 && isOrderCode(deps, key, input.code)) {
    return { type: 'CODE', wrongCode: false };
  }
  if (hasPhoto) return { type: 'PHOTO', wrongCode: true };
  // The driver has left already. The delivery is kept, and the customer is asked (section 11).
  if (input.capturedOffline) return { type: 'CODE', wrongCode: true };
  throw new AppError('CODE_INVALID', { details: { blocked: counted.modifiedCount !== 1 } });
}

async function checkPhotos(deps: Deps, actor: Actor, uploadIds: readonly string[]): Promise<StoredFile[]> {
  return Promise.all([...new Set(uploadIds)].map((uploadId) => checkUpload(deps, actor, uploadId, 'PROOF')));
}

export async function completeDelivery(
  deps: Deps,
  actor: Actor,
  id: string,
  input: DeliveryCompleteInput,
): Promise<DeliveryView> {
  const seen = await findDelivery(actor, id);
  if (isRepeat(seen, input.clientEventId)) return deliveryView(deps, seen);
  if (!isOpen(seen)) throw new AppError('INVALID_STATUS');
  const uploadIds = [...new Set(input.photoUploadIds ?? [])];
  const photos = await checkPhotos(deps, actor, uploadIds);
  const proof = await checkProof(deps, seen, input);
  const agreed = proof.type === 'CODE' && !proof.wrongCode;

  return changeDelivery(deps, actor, id, input.clientEventId, async (delivery, part, session) => {
    if (!isOpen(delivery)) throw new AppError('INVALID_STATUS');
    await dispatchIfNeeded(deps, session, actor, part, delivery);
    for (const uploadId of uploadIds) await markUploadUsed(deps, uploadId, session);
    enterCounted(part, input.items satisfies CountedItem[]);
    delivery.status = 'DELIVERED';
    delivery.set('proof', {
      ...proof,
      photos,
      recipientName: input.recipientName,
      reason: input.fallbackReason,
    });
    logEvent(deps, delivery, 'DELIVERED', input);
    part.needsCustomerConfirmation = !agreed;
    moveTo(deps, part, 'DELIVERED', actor);
    for (const [index, payment] of (input.payments ?? []).entries()) {
      await addPayment(deps, session, actor, part, payment, `${input.clientEventId}:${index}`);
    }
    finishIfPaid(deps, part, actor);
    await notify(deps, session, [part.customerId], agreed ? 'delivered' : 'confirmDelivery', {
      params: { number: part.number },
      link: `order/${String(part.orderId)}`,
      sms: !agreed,
    });
  });
}

export async function failDelivery(
  deps: Deps,
  actor: Actor,
  id: string,
  input: DeliveryFailInput,
): Promise<DeliveryView> {
  const seen = await findDelivery(actor, id);
  if (isRepeat(seen, input.clientEventId)) return deliveryView(deps, seen);
  if (!isOpen(seen)) throw new AppError('INVALID_STATUS');
  const uploadIds = [...new Set(input.photoUploadIds)];
  const photos = await checkPhotos(deps, actor, uploadIds);
  return changeDelivery(deps, actor, id, input.clientEventId, async (delivery, part, session) => {
    if (!isOpen(delivery)) throw new AppError('INVALID_STATUS');
    await dispatchIfNeeded(deps, session, actor, part, delivery);
    for (const uploadId of uploadIds) await markUploadUsed(deps, uploadId, session);
    delivery.status = 'FAILED';
    delivery.set('failure', { reason: input.reason, note: input.note, photos });
    logEvent(deps, delivery, 'FAILED', input);
    moveTo(deps, part, 'DELIVERY_FAILED', actor, input.reason);
    const params = { number: part.number };
    const link = `order/${String(part.orderId)}`;
    await notify(deps, session, [part.customerId], 'deliveryFailed', { params, link, sms: true });
    const shop = await shopUsers(part.supplierId, part.locationId, session);
    await notify(deps, session, shop, 'deliveryFailed', { params, link: `supplier-order/${part.id}` });
  });
}

/** Without a code, the customer says whether the goods really arrived as written. */
export async function answerDelivery(
  deps: Deps,
  actor: Actor,
  id: string,
  { agree, note }: { agree: boolean; note?: string | undefined },
): Promise<DeliveryView> {
  await inTransaction(async (session) => {
    const delivery = await findDelivery(actor, id, session);
    const part = await findPart(actor, String(delivery.supplierOrderId), session);
    if (!part.needsCustomerConfirmation || delivery.status !== 'DELIVERED')
      throw new AppError('INVALID_STATUS');
    part.needsCustomerConfirmation = false;
    if (agree) finishIfPaid(deps, part, actor);
    else {
      const text = note ?? 'The customer did not agree with the delivery record.';
      await openComplaint(deps, session, part, { type: 'NOT_DELIVERED', text, photos: [] });
    }
    await savePart(part, session);
  });
  return getDelivery(deps, actor, id);
}

const ANSWER_MS = 48 * 3_600_000;

/** Job: a customer who does not object within two days agrees. */
export async function acceptUnanswered(deps: Deps): Promise<number> {
  const limit = new Date(deps.now().getTime() - ANSWER_MS);
  const waiting = {
    status: 'DELIVERED' as const,
    needsCustomerConfirmation: true,
    deliveredAt: { $lt: limit },
  };
  let accepted = 0;
  for (const { _id } of await SupplierOrder.find(waiting).select('_id').limit(500)) {
    await inTransaction(async (session) => {
      const part = await SupplierOrder.findOne({ _id, ...waiting }).session(session);
      if (!part) return;
      part.needsCustomerConfirmation = false;
      finishIfPaid(deps, part, SYSTEM);
      await savePart(part, session);
      accepted += 1;
    });
  }
  return accepted;
}
