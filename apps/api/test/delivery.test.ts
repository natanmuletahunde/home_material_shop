import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Delivery } from '../src/modules/deliveries/delivery.model';
import { acceptUnanswered } from '../src/modules/deliveries/delivery.service';
import { sendDueMessages } from '../src/modules/notifications/notification.service';
import { openShop, stockOf } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import {
  act,
  assign,
  buy,
  complete,
  crewOf,
  makeReady,
  type OnTheWay,
  pay,
  photo,
  read,
  sendOut,
  step,
  toMondayMorning,
  windowOf,
} from './order-helpers';
import { as, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
});
afterAll(stopApi);

const fail = async (trip: OnTheWay, reason: string, clientEventId = randomUUID()) =>
  as(api, trip.crew.driver, 'post', `/deliveries/${trip.delivery.id}/fail`, {
    clientEventId,
    happenedAt: api.deps.now().toISOString(),
    reason,
    photoUploadIds: [await photo(api, trip.crew.driver, 'PROOF')],
  });
const wrong = (code: string) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');

describe('a delivery with a code', () => {
  it('goes from the shop to the customer and ends with the payment (AC-04)', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    expect(await stockOf(api, shop.owner, shop.offer.id)).toMatchObject({ onHand: 90_000, reserved: 0 });
    await sendDueMessages(api.deps);
    const sms = api.sms.messages.filter((message) => message.phone === trip.customer.phone).at(-1);
    expect(sms?.text).toContain(trip.code);
    // Neither the driver nor the shop ever sees the code.
    const forDriver = await as(api, trip.crew.driver, 'get', `/deliveries/${trip.delivery.id}`);
    expect(JSON.stringify(forDriver.body)).not.toContain(trip.code);
    expect((await read(api, shop.owner, trip.part.id)).deliveryCode).toBeUndefined();
    expect([forDriver.body.amountDue, forDriver.body.cashAllowed]).toEqual([2_102_000, 2_102_000]);

    await step(api, trip.crew.driver, trip.delivery.id, 'ARRIVED');
    const payments = [{ amount: 2_102_000, method: 'CASH' }];
    const done = await complete(api, trip, { payments });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect([done.body.status, done.body.needsCustomerConfirmation]).toEqual(['DELIVERED', false]);
    const [payment] = (await as(api, shop.owner, 'get', `/supplier-orders/${trip.part.id}/payments`)).body;
    expect(payment.status).toBe('RECORDED');
    const confirm = { received: true };
    await as(api, shop.owner, 'post', `/payments/${payment.id}/confirmation`, confirm);
    const end = await read(api, trip.customer, trip.part.id);
    expect([end.status, end.paid, end.amountDue]).toEqual(['COMPLETED', 2_102_000, 2_102_000]);
    expect((await as(api, trip.customer, 'get', `/orders/${trip.order.id}`)).body.status).toBe('COMPLETED');
  });

  it('lowers the amount due when less arrived', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    const items = (deliveredQty: number) => [{ offerId: shop.offer.id, deliveredQty }];
    expect((await complete(api, trip, { items: items(11_000) })).status).toBe(400);
    expect((await complete(api, trip, { items: items(0) })).status).toBe(400);
    const done = await complete(api, trip, { items: items(9000) });
    expect(done.body.amountDue).toBe(9 * 198_000 + 122_000);
    expect((await read(api, trip.customer, trip.part.id)).items[0]?.deliveredQty).toBe(9000);
  });

  it('blocks the code after five wrong guesses, then accepts a photo (TST-06)', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    const guess = wrong(trip.code);
    for (let i = 0; i < 5; i++) {
      const refused = await complete(api, trip, { code: guess });
      expect([refused.status, refused.body.code]).toEqual([422, 'CODE_INVALID']);
    }
    // Now even the right code is refused.
    expect((await complete(api, trip)).body.details.blocked).toBe(true);
    const seen = await as(api, trip.crew.driver, 'get', `/deliveries/${trip.delivery.id}`);
    expect(seen.body.codeBlocked).toBe(true);
    const withPhoto = {
      code: undefined,
      photoUploadIds: [await photo(api, trip.crew.driver, 'PROOF')],
      recipientName: 'Site guard',
      fallbackReason: 'The phone was off',
    };
    const done = await complete(api, trip, withPhoto);
    expect([done.status, done.body.needsCustomerConfirmation, done.body.photoUrls.length]).toEqual([
      200,
      true,
      1,
    ]);
    // Paid in full, but the customer still has to agree.
    await pay(api, shop.owner, trip.part.id, { amount: 2_102_000, method: 'CASH' });
    expect((await read(api, trip.customer, trip.part.id)).status).toBe('DELIVERED');
    const answer = `/deliveries/${trip.delivery.id}/customer-answer`;
    expect((await as(api, await person(api), 'post', answer, { agree: true })).status).toBe(404);
    expect((await as(api, trip.customer, 'post', answer, { agree: true })).status).toBe(200);
    expect((await read(api, trip.customer, trip.part.id)).status).toBe('COMPLETED');
  });
});

describe('a phone without connection', () => {
  it('can send every step twice, and in any order, without harm (TST-05)', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    await makeReady(api, shop, part.id);
    const crew = await crewOf(api, shop);
    const { id } = await assign(api, shop, part.id, crew);
    const key = randomUUID();
    const twice = await Promise.all([
      step(api, crew.driver, id, 'ON_THE_WAY', key),
      step(api, crew.driver, id, 'ON_THE_WAY', key),
    ]);
    expect(twice.map((answer) => answer.status)).toEqual([200, 200]);
    expect((await step(api, crew.driver, id, 'LOADED')).body.status).toBe('ON_THE_WAY');
    expect((await Delivery.findById(id))?.events).toHaveLength(2);
    const { deliveryCode, status } = await read(api, customer, part.id);
    expect(status).toBe('IN_DELIVERY');
    const body = {
      clientEventId: randomUUID(),
      happenedAt: api.deps.now().toISOString(),
      capturedOffline: true,
      items: [{ offerId: shop.offer.id, deliveredQty: 10_000 }],
      code: deliveryCode,
      payments: [{ amount: 1_000_000, method: 'CASH' }],
    };
    const path = `/deliveries/${id}/complete`;
    const sent = [
      await as(api, crew.driver, 'post', path, body),
      await as(api, crew.driver, 'post', path, body),
    ];
    expect(sent.map((answer) => answer.status)).toEqual([200, 200]);
    expect((await as(api, customer, 'get', `/supplier-orders/${part.id}/payments`)).body).toHaveLength(1);
  });

  it('keeps a delivery with a wrong code and asks the customer', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    const done = await complete(api, trip, { code: wrong(trip.code), capturedOffline: true });
    expect([done.status, done.body.needsCustomerConfirmation]).toEqual([200, true]);
    const path = `/deliveries/${trip.delivery.id}/customer-answer`;
    await as(api, trip.customer, 'post', path, { agree: false, note: 'Nobody came here' });
    const part = await read(api, trip.customer, trip.part.id);
    expect([part.disputed, part.needsCustomerConfirmation]).toEqual([true, false]);
    const [complaint] = (await as(api, shop.owner, 'get', '/complaints')).body.items;
    expect([complaint.complaint.type, complaint.complaint.text]).toEqual([
      'NOT_DELIVERED',
      'Nobody came here',
    ]);
  });

  it('counts silence of two days as agreement', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await complete(api, trip, { code: wrong(trip.code), capturedOffline: true });
    api.advance(47 * 3600);
    expect(await acceptUnanswered(api.deps)).toBe(0);
    api.advance(2 * 3600);
    expect(await acceptUnanswered(api.deps)).toBe(1);
    toMondayMorning(api);
  });
});

describe('a failed delivery', () => {
  it('is tried again with a new code and a new reservation', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    expect((await fail(trip, 'NOBODY_THERE')).body.status).toBe('FAILED');
    expect((await complete(api, trip)).body.code).toBe('INVALID_STATUS');
    const back = (goodQty: number) => ({
      action: 'RETRY',
      items: [{ offerId: shop.offer.id, goodQty }],
      ...windowOf(api, 2),
    });
    expect((await act(api, shop.owner, trip.part.id, 'return', back(11_000))).status).toBe(400);
    const again = await act(api, shop.owner, trip.part.id, 'return', back(9000));
    expect(again.body.status, JSON.stringify(again.body)).toBe('READY');
    // One quintal was damaged: 100 - 1 on hand, 10 of them reserved again.
    expect(await stockOf(api, shop.owner, shop.offer.id)).toMatchObject({ onHand: 99_000, reserved: 10_000 });
    const second = await assign(api, shop, trip.part.id, trip.crew);
    expect(second.attempt).toBe(2);
    await step(api, trip.crew.driver, second.id, 'LOADED');
    const code = (await read(api, trip.customer, trip.part.id)).deliveryCode ?? '';
    expect(code).not.toBe(trip.code);
    expect((await complete(api, { ...trip, delivery: second })).body.code).toBe('CODE_INVALID');
    expect((await complete(api, { ...trip, delivery: second, code })).status).toBe(200);
  });

  it('costs the delivery fee when the customer refuses correct goods (D-09)', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await fail(trip, 'REFUSED');
    const body = { action: 'CANCEL', items: [{ offerId: shop.offer.id, goodQty: 10_000 }] };
    const { body: part } = await act(api, shop.owner, trip.part.id, 'return', body);
    expect([part.status, part.amountDue]).toEqual(['CANCELLED', 122_000]);
    expect(await stockOf(api, shop.owner, shop.offer.id)).toMatchObject({ onHand: 100_000, reserved: 0 });
    expect((await pay(api, shop.owner, trip.part.id, { amount: 122_000, method: 'CASH' })).status).toBe(201);
    expect((await pay(api, shop.owner, trip.part.id, { amount: 1, method: 'CASH' })).status).toBe(422);
  });

  it('costs nothing when it was not the fault of the customer', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await fail(trip, 'VEHICLE_FAULT');
    const body = { action: 'CANCEL', items: [{ offerId: shop.offer.id, goodQty: 10_000 }] };
    expect((await act(api, shop.owner, trip.part.id, 'return', body)).body.amountDue).toBe(0);
  });
});

describe('drivers', () => {
  it('see their own deliveries only, and must belong to the shop', async () => {
    const [shop, other] = [await openShop(api), await openShop(api)];
    const trip = await sendOut(api, shop);
    const stranger = await crewOf(api, other);
    expect((await as(api, stranger.driver, 'get', `/deliveries/${trip.delivery.id}`)).status).toBe(404);
    expect((await step(api, stranger.driver, trip.delivery.id, 'ARRIVED')).status).toBe(404);
    const { part } = await buy(api, shop);
    await act(api, shop.owner, part.id, 'accept');
    const send = (driverId: string, vehicleId: string) =>
      as(api, shop.owner, 'post', `/supplier-orders/${part.id}/delivery`, { driverId, vehicleId });
    expect((await send(stranger.driver.id, trip.crew.vehicleId)).status).toBe(400);
    expect((await send(trip.crew.driver.id, stranger.vehicleId)).status).toBe(400);
    expect((await send(shop.owner.id, trip.crew.vehicleId)).body.driverId).toBe(shop.owner.id);
    const names = (await as(api, shop.owner, 'get', '/supplier/drivers')).body;
    expect(names).toHaveLength(2);
    // The goods cannot leave before the shop has packed them.
    const { deliveryId } = await read(api, shop.owner, part.id);
    expect((await step(api, shop.owner, deliveryId ?? '', 'LOADED')).body.code).toBe('INVALID_STATUS');
    expect((await as(api, shop.owner, 'delete', `/supplier/members/${trip.crew.driver.id}`)).status).toBe(
      409,
    );
    const list = await as(api, shop.admin, 'get', '/admin/deliveries?status=LOADED&limit=50');
    expect(list.body.items.some((item: { id: string }) => item.id === trip.delivery.id)).toBe(true);
  });
});

describe('collecting at the shop', () => {
  it('needs the code of the customer, and what is left stays in stock', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop, { choice: { method: 'PICKUP' } });
    expect([part.deliveryFee, part.dropOff]).toEqual([0, undefined]);
    await makeReady(api, shop, part.id);
    const code = (await read(api, customer, part.id)).deliveryCode ?? '';
    const items = [{ offerId: shop.offer.id, deliveredQty: 7000 }];
    const refused = await act(api, shop.owner, part.id, 'pickup', { code: wrong(code), items });
    expect(refused.body.code).toBe('CODE_INVALID');
    const done = await act(api, shop.owner, part.id, 'pickup', { code, items });
    expect([done.body.status, done.body.amountDue]).toEqual(['DELIVERED', 7 * 198_000]);
    expect(await stockOf(api, shop.owner, shop.offer.id)).toMatchObject({ onHand: 93_000, reserved: 0 });
  });
});
