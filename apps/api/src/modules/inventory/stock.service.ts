/**
 * Every change of stock. Each one is a single conditional update plus one permanent record, in the
 * transaction of the caller (business logic, section 4).
 */
import { MAX_QTY, type StockChangeType } from '@hm/shared';
import { type ClientSession, Types } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { SYSTEM, writeAudit } from '../audit/audit.model';
import { Offer } from '../offers/offer.models';
import { Inventory, type InventoryDocument, InventoryTransaction } from './inventory.models';

interface Change {
  offerId: string;
  type: StockChangeType;
  onHand: number;
  reserved: number;
  operationKey: string;
  actorId?: string | undefined;
  supplierOrderId?: string | undefined;
  reason?: string | undefined;
}

/** Null, and nothing changed, when the result would be negative or above the largest quantity. */
export async function changeStock(
  deps: Deps,
  session: ClientSession,
  { onHand, reserved, ...record }: Change,
): Promise<InventoryDocument | null> {
  const newOnHand = { $add: ['$onHandMilli', onHand] };
  const newReserved = { $add: ['$reservedMilli', reserved] };
  const stock = await Inventory.findOneAndUpdate(
    {
      offerId: record.offerId,
      $expr: {
        $and: [
          { $gte: [newReserved, 0] },
          { $gte: [newOnHand, newReserved] },
          { $lte: [newOnHand, MAX_QTY] },
        ],
      },
    },
    { $inc: { onHandMilli: onHand, reservedMilli: reserved } },
    { session, returnDocument: 'after' },
  );
  if (!stock) return null;
  const entry = {
    ...record,
    onHandDeltaMilli: onHand,
    reservedDeltaMilli: reserved,
    createdAt: deps.now(),
  };
  await InventoryTransaction.create([entry], { session });
  return stock;
}

/** Starts counting an offer. */
export async function openStock(
  deps: Deps,
  session: ClientSession,
  offerId: string,
  actorId: string,
  { opening, lowStock }: { opening: number; lowStock: number },
): Promise<void> {
  await Inventory.create([{ offerId, onHandMilli: 0, reservedMilli: 0, lowStockMilli: lowStock }], {
    session,
  });
  if (opening === 0) return;
  const operationKey = `opening:${offerId}`;
  const change = { offerId, type: 'OPENING', onHand: opening, reserved: 0, operationKey, actorId } as const;
  await changeStock(deps, session, change);
}

export interface OrderLine {
  offerId: string;
  supplierOrderId: string;
  /** Missing when the system acts. */
  actorId?: string;
  /** Counts up when the same order reserves again, for example for a second delivery attempt. */
  round?: number;
}

const keyFor = (type: string, { supplierOrderId, offerId, round = 1 }: OrderLine) =>
  `${type.toLowerCase()}:${supplierOrderId}:${offerId}${round > 1 ? `:${round}` : ''}`;

/** What this order has taken from the stock so far, according to the history. */
async function orderBalance({ supplierOrderId, offerId }: OrderLine, session: ClientSession) {
  const [sum] = await InventoryTransaction.aggregate<{ onHand: number; reserved: number }>([
    {
      $match: {
        supplierOrderId: new Types.ObjectId(supplierOrderId),
        offerId: new Types.ObjectId(offerId),
      },
    },
    {
      $group: {
        _id: null,
        onHand: { $sum: '$onHandDeltaMilli' },
        reserved: { $sum: '$reservedDeltaMilli' },
      },
    },
  ]).session(session);
  return { reserved: sum?.reserved ?? 0, dispatched: -(sum?.onHand ?? 0) };
}

/** False when the shop does not count this offer; the order then relies on its answer (INV-02). */
export async function reserveStock(
  deps: Deps,
  session: ClientSession,
  line: OrderLine,
  qtyMilli: number,
): Promise<boolean> {
  if (!Number.isSafeInteger(qtyMilli) || qtyMilli <= 0) throw new RangeError('qtyMilli must be above 0');
  const { round, ...record } = line;
  if (!(await Offer.exists({ _id: line.offerId, stockMode: 'COUNTED' }).session(session))) return false;
  const operationKey = keyFor('RESERVE', line);
  const change = { ...record, type: 'RESERVE', onHand: 0, reserved: qtyMilli, operationKey } as const;
  if (await changeStock(deps, session, change)) return true;
  const stock = await Inventory.findOne({ offerId: line.offerId }).session(session);
  const available = stock ? stock.onHandMilli - stock.reservedMilli : 0;
  throw new AppError('OUT_OF_STOCK', { details: { offerId: line.offerId, available } });
}

/**
 * Ends the reservation of an order. The quantity comes from the history, never from the caller, so
 * a second call finds nothing left and changes nothing (BR-INV-03).
 */
async function endReservation(
  deps: Deps,
  session: ClientSession,
  type: 'RELEASE' | 'DISPATCH',
  line: OrderLine,
): Promise<boolean> {
  const { round, ...record } = line;
  const { reserved } = await orderBalance(line, session);
  if (reserved === 0) return false;
  const onHand = type === 'DISPATCH' ? -reserved : 0;
  const operationKey = keyFor(type, line);
  const done = await changeStock(deps, session, {
    ...record,
    type,
    onHand,
    reserved: -reserved,
    operationKey,
  });
  if (!done) throw new Error(`Stock of offer ${line.offerId} does not match its history`);
  return true;
}

export const releaseStock = (deps: Deps, session: ClientSession, line: OrderLine) =>
  endReservation(deps, session, 'RELEASE', line);
export const dispatchStock = (deps: Deps, session: ClientSession, line: OrderLine) =>
  endReservation(deps, session, 'DISPATCH', line);

/** Goods that came back and that the shop found in good condition (BR-INV-05). */
export async function returnStock(
  deps: Deps,
  session: ClientSession,
  line: OrderLine,
  goodQtyMilli: number,
): Promise<boolean> {
  const { round, ...record } = line;
  const { dispatched } = await orderBalance(line, session);
  if (!Number.isSafeInteger(goodQtyMilli) || goodQtyMilli < 0 || goodQtyMilli > dispatched) {
    throw new AppError('VALIDATION', { fields: [{ path: 'goodQty', message: 'is more than was sent' }] });
  }
  if (goodQtyMilli === 0) return false;
  const operationKey = keyFor('RETURN', line);
  const change = { ...record, type: 'RETURN', onHand: goodQtyMilli, reserved: 0, operationKey } as const;
  if (!(await changeStock(deps, session, change))) throw new Error('Returned goods could not be added');
  return true;
}

interface Totals {
  onHand: number;
  reserved: number;
}

/**
 * Job: compares every stock count with its history and reports differences in the audit log. It never
 * corrects them, because a difference means a fault that a person has to look at (INV-05).
 */
export async function checkStock(deps: Deps): Promise<{ checked: number; different: number }> {
  // One transaction, so that both are read as they were at the same moment.
  const { counts, sums } = await inTransaction(async (session) => ({
    counts: await Inventory.find().session(session),
    sums: await InventoryTransaction.aggregate<Totals & { _id: Types.ObjectId }>([
      {
        $group: {
          _id: '$offerId',
          onHand: { $sum: '$onHandDeltaMilli' },
          reserved: { $sum: '$reservedDeltaMilli' },
        },
      },
    ]).session(session),
  }));
  const none: Totals = { onHand: 0, reserved: 0 };
  const history = new Map(sums.map(({ _id, onHand, reserved }) => [String(_id), { onHand, reserved }]));
  const counted = new Map(
    counts.map((stock) => [
      String(stock.offerId),
      { onHand: stock.onHandMilli, reserved: stock.reservedMilli },
    ]),
  );
  let different = 0;
  const offerIds = new Set([...history.keys(), ...counted.keys()]);
  for (const id of offerIds) {
    const count = counted.get(id) ?? none;
    const expected = history.get(id) ?? none;
    if (count.onHand === expected.onHand && count.reserved === expected.reserved) continue;
    different += 1;
    await writeAudit(deps, SYSTEM, 'STOCK_DIFFERENCE', { type: 'offer', id }, { after: { count, expected } });
  }
  return { checked: offerIds.size, different };
}
