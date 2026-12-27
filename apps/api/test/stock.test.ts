import { randomBytes, randomUUID } from 'node:crypto';
import mongoose, { type ClientSession } from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit.model';
import { Inventory, InventoryTransaction } from '../src/modules/inventory/inventory.models';
import {
  checkStock,
  dispatchStock,
  type OrderLine,
  releaseStock,
  reserveStock,
  returnStock,
} from '../src/modules/inventory/stock.service';
import { inTransaction } from '../src/platform/database';
import { AppError } from '../src/platform/errors';
import { adjust, openShop, patchOffer, type Shop, stockOf } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import { as } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(stopApi);
/** Whatever a test did, the counts must still agree with the history. */
afterEach(async () => {
  expect((await checkStock(api.deps)).different).toBe(0);
});

const newOrder = (shop: Shop): OrderLine => ({
  offerId: shop.offer.id,
  supplierOrderId: randomBytes(12).toString('hex'),
});
const run = <T>(work: (session: ClientSession) => Promise<T>) => inTransaction(work);
const reserve = (line: OrderLine, qty: number) =>
  run((session) => reserveStock(api.deps, session, line, qty));
const release = (line: OrderLine) => run((session) => releaseStock(api.deps, session, line));
const dispatch = (line: OrderLine) => run((session) => dispatchStock(api.deps, session, line));
const giveBack = (line: OrderLine, qty: number) =>
  run((session) => returnStock(api.deps, session, line, qty));
const counts = async (shop: Shop) => {
  const { onHand, reserved, available } = await stockOf(api, shop.owner, shop.offer.id);
  return [onHand, reserved, available];
};
const shopWith = (openingStock: number) => openShop(api, { offer: { openingStock } });

describe('reserving stock', () => {
  it('sells the last 10 units to exactly 10 of 50 simultaneous buyers (TST-01)', async () => {
    const shop = await shopWith(10_000);
    const results = await Promise.allSettled(Array.from({ length: 50 }, () => reserve(newOrder(shop), 1000)));
    const refused = results.filter((result) => result.status === 'rejected').map((result) => result.reason);
    expect(results.length - refused.length).toBe(10);
    expect(refused.every((error) => error instanceof AppError && error.code === 'OUT_OF_STOCK')).toBe(true);
    expect(await counts(shop)).toEqual([10_000, 10_000, 0]);
    expect(await InventoryTransaction.countDocuments({ offerId: shop.offer.id, type: 'RESERVE' })).toBe(10);
  });

  it('takes all items of an order or none (BR-INV-02)', async () => {
    const [plenty, short] = [await shopWith(50_000), await shopWith(2000)];
    const supplierOrderId = randomBytes(12).toString('hex');
    const order = run(async (session) => {
      await reserveStock(api.deps, session, { offerId: plenty.offer.id, supplierOrderId }, 5000);
      await reserveStock(api.deps, session, { offerId: short.offer.id, supplierOrderId }, 3000);
    });
    const details = { offerId: short.offer.id, available: 2000 };
    await expect(order).rejects.toMatchObject({ code: 'OUT_OF_STOCK', extra: { details } });
    expect(await counts(plenty)).toEqual([50_000, 0, 50_000]);
    expect(await InventoryTransaction.countDocuments({ supplierOrderId })).toBe(0);
  });

  it('counts one order once, even when it is sent twice', async () => {
    const shop = await shopWith(10_000);
    const line = newOrder(shop);
    const results = await Promise.allSettled([reserve(line, 4000), reserve(line, 4000)]);
    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await counts(shop)).toEqual([10_000, 4000, 6000]);
  });

  it('leaves offers alone that the shop does not count (INV-02)', async () => {
    const shop = await openShop(api, { offer: { stockMode: 'CONFIRM_ON_ORDER' } });
    const line = newOrder(shop);
    expect([await reserve(line, 5000), await release(line), await dispatch(line)]).toEqual([
      false,
      false,
      false,
    ]);
    expect(shop.offer.stock).toBeUndefined();
  });
});

describe('ending a reservation', () => {
  it('releases exactly once, also with ten attempts at the same time (BR-INV-03)', async () => {
    const shop = await shopWith(10_000);
    const line = newOrder(shop);
    await reserve(newOrder(shop), 3000);
    await reserve(line, 4000);
    const results = await Promise.all(Array.from({ length: 10 }, () => release(line)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await counts(shop)).toEqual([10_000, 3000, 7000]);
  });

  it('either releases or dispatches when both happen at once (BR-INV-04)', async () => {
    const shop = await shopWith(100_000);
    for (let i = 0; i < 10; i++) {
      const before = await counts(shop);
      const line = newOrder(shop);
      await reserve(line, 5000);
      const [released, dispatched] = await Promise.all([release(line), dispatch(line)]);
      expect([released, dispatched].filter(Boolean)).toHaveLength(1);
      expect(await counts(shop)).toEqual(
        dispatched ? [(before[0] ?? 0) - 5000, 0, (before[2] ?? 0) - 5000] : before,
      );
    }
  });

  it('takes back only good goods, no more than were sent, and can send again (BR-INV-05)', async () => {
    const shop = await shopWith(10_000);
    const line = newOrder(shop);
    await reserve(line, 6000);
    await dispatch(line);
    expect(await counts(shop)).toEqual([4000, 0, 4000]);
    await expect(giveBack(line, 6001)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await giveBack(line, 5000)).toBe(true);
    await expect(giveBack(line, 1001)).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await counts(shop)).toEqual([9000, 0, 9000]);
    const again = { ...line, round: 2 };
    await reserve(again, 6000);
    expect(await dispatch(again)).toBe(true);
    expect(await counts(shop)).toEqual([3000, 0, 3000]);
  });

  it('works after the shop stopped counting the offer', async () => {
    const shop = await shopWith(10_000);
    const line = newOrder(shop);
    await reserve(line, 4000);
    await patchOffer(api, shop.owner, shop.offer.id, { stockMode: 'CONFIRM_ON_ORDER' });
    expect(await dispatch(line)).toBe(true);
    await patchOffer(api, shop.owner, shop.offer.id, { stockMode: 'COUNTED' });
    expect(await counts(shop)).toEqual([6000, 0, 6000]);
  });
});

describe('adjusting stock', () => {
  it('records who changed what and why (BR-INV-06)', async () => {
    const shop = await shopWith(10_000);
    expect((await adjust(api, shop.owner, shop.offer.id, -2500, undefined, 'Two broken bags')).status).toBe(
      200,
    );
    const { body } = await as(api, shop.owner, 'get', `/supplier/inventory/${shop.offer.id}/history`);
    expect(body.items).toMatchObject([
      { type: 'ADJUST', onHandDelta: -2500, reason: 'Two broken bags', byName: 'Test Person' },
      { type: 'OPENING', onHandDelta: 10_000 },
    ]);
  });

  it('never goes below what is reserved', async () => {
    const shop = await shopWith(10_000);
    await reserve(newOrder(shop), 6000);
    expect((await adjust(api, shop.owner, shop.offer.id, -4001)).body.code).toBe('BELOW_RESERVED');
    expect((await adjust(api, shop.owner, shop.offer.id, -4000)).body.count.available).toBe(0);
    expect((await adjust(api, shop.owner, shop.offer.id, 1_000_000_000)).status).toBe(400);
    expect((await adjust(api, shop.owner, shop.offer.id, 0)).status).toBe(400);
  });

  it('applies a repeated request once, and refuses its key for another change', async () => {
    const shop = await shopWith(10_000);
    const key = randomUUID();
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => adjust(api, shop.owner, shop.offer.id, 1000, key)),
    );
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200]);
    expect(await counts(shop)).toEqual([11_000, 0, 11_000]);
    expect((await adjust(api, shop.owner, shop.offer.id, 2000, key)).body.code).toBe('IDEMPOTENCY_MISMATCH');
    expect((await adjust(api, shop.owner, shop.offer.id, 1000, 'not-a-uuid')).status).toBe(400);
  });

  it('is refused for an offer that is not counted', async () => {
    const shop = await openShop(api, { offer: { stockMode: 'CONFIRM_ON_ORDER' } });
    expect((await adjust(api, shop.owner, shop.offer.id, 1000)).body.code).toBe('INVALID_STATUS');
  });

  it('lists what is running low (INV-04)', async () => {
    const shop = await openShop(api, { offer: { openingStock: 10_000, lowStock: 5000 } });
    const low = async () =>
      (await as(api, shop.owner, 'get', '/supplier/inventory?lowOnly=true')).body.items.length;
    expect(await low()).toBe(0);
    await reserve(newOrder(shop), 5000);
    expect(await low()).toBe(1);
    await patchOffer(api, shop.owner, shop.offer.id, { lowStock: 0 });
    expect(await low()).toBe(0);
    expect((await as(api, shop.owner, 'get', '/supplier/inventory')).body.items).toHaveLength(1);
  });
});

describe('safety nets', () => {
  it('lets MongoDB itself refuse impossible stock', async () => {
    const shop = await shopWith(1000);
    const raw = mongoose.connection.collection('inventory');
    const where = { offerId: new mongoose.Types.ObjectId(shop.offer.id) };
    await expect(raw.updateOne(where, { $set: { reservedMilli: 1001 } })).rejects.toMatchObject({
      code: 121,
    });
    await expect(raw.updateOne(where, { $set: { onHandMilli: -1 } })).rejects.toMatchObject({ code: 121 });
  });

  it('reports a count that differs from its history, and leaves it as it is (INV-05)', async () => {
    const shop = await shopWith(10_000);
    await Inventory.updateOne({ offerId: shop.offer.id }, { $set: { onHandMilli: 9000 } });
    expect((await checkStock(api.deps)).different).toBe(1);
    const entry = await AuditLog.findOne({ action: 'STOCK_DIFFERENCE', targetId: shop.offer.id });
    expect(entry).toMatchObject({
      role: 'system',
      after: { count: { onHand: 9000, reserved: 0 }, expected: { onHand: 10_000, reserved: 0 } },
    });
    expect((await counts(shop))[0]).toBe(9000);
    await Inventory.updateOne({ offerId: shop.offer.id }, { $set: { onHandMilli: 10_000 } });
  });
});
