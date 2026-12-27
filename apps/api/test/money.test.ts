import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { escalateComplaints } from '../src/modules/complaints/complaint.service';
import { remindPayments } from '../src/modules/payments/payment.service';
import { closeRefunds } from '../src/modules/payments/refund.service';
import { openShop, patchOffer, type Shop } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import {
  addToCart,
  buy,
  complete,
  finish,
  group,
  newAddress,
  type OnTheWay,
  pay,
  photo,
  quote,
  read,
  sendOut,
  toMondayMorning,
} from './order-helpers';
import { as, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
});
afterAll(stopApi);

const paymentsOf = async (trip: OnTheWay) =>
  (await as(api, trip.customer, 'get', `/supplier-orders/${trip.part.id}/payments`)).body;

describe('payments', () => {
  it('can be split, and need a reference that was never used before (TST-07)', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await complete(api, trip);
    const send = (who: typeof trip.customer, body: object) => pay(api, who, trip.part.id, body);
    expect((await send(trip.customer, { amount: 100_000, method: 'TELEBIRR' })).body.code).toBe(
      'REFERENCE_REQUIRED',
    );
    const reference = `ref ${randomUUID().slice(0, 8)}`;
    const first = await send(trip.customer, { amount: 1_000_000, method: 'TELEBIRR', reference });
    expect(first.body.payment.reference).toBe(reference.replace(' ', '').toUpperCase());
    const same = { amount: 1, method: 'TELEBIRR', reference: reference.toUpperCase() };
    expect((await send(trip.customer, same)).body.code).toBe('REFERENCE_USED');
    const rest = { amount: 1_102_000, method: 'CASH' };
    expect((await send(shop.owner, { ...rest, amount: 1_102_001 })).body.code).toBe('OVER_AMOUNT_DUE');
    expect((await send(shop.owner, rest)).body.status).toBe('CONFIRMED');
    expect((await read(api, trip.customer, trip.part.id)).status).toBe('DELIVERED');
    const path = `/payments/${first.body.id}/confirmation`;
    expect((await as(api, trip.customer, 'post', path, { received: true })).status).toBe(403);
    expect((await as(api, shop.owner, 'post', path, { received: true })).status).toBe(200);
    expect((await read(api, trip.customer, trip.part.id)).status).toBe('COMPLETED');
  });

  it('are recorded once when the same request arrives twice', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await complete(api, trip);
    const key = randomUUID();
    const body = { amount: 500_000, method: 'CASH' };
    const answers = await Promise.all([1, 2, 3].map(() => pay(api, trip.customer, trip.part.id, body, key)));
    expect(answers.map((answer) => answer.status)).toEqual([201, 201, 201]);
    expect(await paymentsOf(trip)).toHaveLength(1);
    const other = await pay(api, trip.customer, trip.part.id, { ...body, amount: 1 }, key);
    expect(other.body.code).toBe('IDEMPOTENCY_MISMATCH');
  });

  it('go to an administrator when the shop did not get the money', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await complete(api, trip, { payments: [{ amount: 2_102_000, method: 'CASH' }] });
    const [payment] = await paymentsOf(trip);
    const answer = { received: false, note: 'The driver has no money' };
    const refused = await as(api, shop.owner, 'post', `/payments/${payment.id}/confirmation`, answer);
    expect(refused.body.status).toBe('DISPUTED');
    const path = `/admin/payments/${payment.id}/decision`;
    const decision = { decision: 'VOID', reason: 'Recorded by mistake' };
    expect((await as(api, await person(api, 'support'), 'post', path, decision)).status).toBe(403);
    expect((await as(api, shop.admin, 'post', path, decision)).body.status).toBe('VOID');
    expect((await as(api, shop.admin, 'post', path, decision)).body.code).toBe('INVALID_STATUS');
    // The amount is due again.
    expect((await pay(api, shop.owner, trip.part.id, { amount: 2_102_000, method: 'CASH' })).status).toBe(
      201,
    );
  });

  it('keep and mark cash above the limit', async () => {
    const shop = await openShop(api);
    const options = { qty: 20_000, choice: { paymentMethod: 'BANK_TRANSFER' as const } };
    const trip = await sendOut(api, shop, options);
    expect(trip.part.total).toBe(4_082_000);
    await complete(api, trip);
    const paid = await pay(api, shop.owner, trip.part.id, { amount: 3_000_001, method: 'CASH' });
    expect(paid.body.flags).toEqual(['OVER_CASH_LIMIT']);
    const list = await as(api, shop.admin, 'get', '/admin/payments?flag=OVER_CASH_LIMIT');
    expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([paid.body.id]);
  });

  it('remind the shop once after a day', async () => {
    const shop = await openShop(api);
    const trip = await sendOut(api, shop);
    await complete(api, trip, { payments: [{ amount: 2_102_000, method: 'CASH' }] });
    api.advance(25 * 3600);
    expect(await remindPayments(api.deps)).toBeGreaterThanOrEqual(1);
    expect(await remindPayments(api.deps)).toBe(0);
    toMondayMorning(api);
  });
});

const refundOf = async (shop: Shop, trip: OnTheWay, amount: number) => {
  const [payment] = await paymentsOf(trip);
  return as(
    api,
    shop.admin,
    'post',
    '/admin/refunds',
    { paymentId: payment.id, amount, reason: 'Test refund' },
    { 'Idempotency-Key': randomUUID() },
  );
};
const decideRefund = (shop: Shop, id: string, approve = true) =>
  as(api, shop.admin, 'post', `/admin/refunds/${id}/decision`, { approve, reason: 'Checked' });

describe('refunds', () => {
  it('are paid by the shop and confirmed by the customer (AC-06)', async () => {
    const shop = await openShop(api);
    const trip = await finish(api, shop);
    const { body: refund } = await refundOf(shop, trip, 200_000);
    expect(refund.status).toBe('REQUESTED');
    expect((await decideRefund(shop, refund.id)).body.dueAt).toBeDefined();
    const uploadId = await photo(api, shop.owner, 'REFUND');
    const proof = { reference: `R${randomUUID().slice(0, 8)}`, uploadId };
    const paid = await as(api, shop.owner, 'post', `/refunds/${refund.id}/proof`, proof);
    expect([paid.body.status, typeof paid.body.proofUrl]).toEqual(['PAID', 'string']);
    const answer = (received: boolean) =>
      as(api, trip.customer, 'post', `/refunds/${refund.id}/confirmation`, { received });
    expect((await answer(false)).body.status).toBe('APPROVED');
    await as(api, shop.owner, 'post', `/refunds/${refund.id}/proof`, {
      reference: `S${randomUUID().slice(0, 8)}`,
    });
    expect((await answer(true)).body.status).toBe('CONFIRMED');
    expect((await as(api, trip.customer, 'get', '/refunds')).body.items).toHaveLength(1);
    expect((await as(api, shop.owner, 'get', '/supplier/refunds')).body.items).toHaveLength(1);
  });

  it('never exceed what was paid, even when two are approved together (TST-08)', async () => {
    const shop = await openShop(api);
    const trip = await finish(api, shop);
    expect((await refundOf(shop, trip, 2_102_001)).body.code).toBe('REFUND_TOO_LARGE');
    const two = [await refundOf(shop, trip, 1_500_000), await refundOf(shop, trip, 1_500_000)];
    const answers = await Promise.all(two.map(({ body }) => decideRefund(shop, body.id)));
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 422]);
  });

  it('block new orders of a shop that does not pay (DD-06)', async () => {
    const shop = await openShop(api);
    const trip = await finish(api, shop);
    const { body: refund } = await refundOf(shop, trip, 200_000);
    await decideRefund(shop, refund.id);
    api.advance(8 * 86_400);
    toMondayMorning(api);
    await patchOffer(api, shop.owner, shop.offer.id, { price: 198_000 });
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 5000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    expect((await quote(api, who, request)).body.details.reason).toBe('BLOCKED');
    const reference = `T${randomUUID().slice(0, 8)}`;
    await as(api, shop.owner, 'post', `/refunds/${refund.id}/proof`, { reference });
    expect((await quote(api, who, request)).status).toBe(200);
    api.advance(8 * 86_400);
    expect(await closeRefunds(api.deps)).toBe(1);
    toMondayMorning(api);
  });
});

describe('complaints', () => {
  const complain = (trip: OnTheWay, change: object = {}) =>
    as(api, trip.customer, 'post', '/complaints', {
      supplierOrderId: trip.part.id,
      type: 'DAMAGE',
      text: 'Two bags were wet',
      ...change,
    });

  it('go to the shop first, then to an administrator, and can end with a refund (AC-07)', async () => {
    const shop = await openShop(api);
    const trip = await finish(api, shop);
    const photoUploadIds = [await photo(api, trip.customer, 'COMPLAINT')];
    const { status, body } = await complain(trip, { photoUploadIds });
    expect([status, body.status, body.messages[0].photoUrls.length]).toEqual([201, 'AWAITING_SUPPLIER', 1]);
    expect((await complain(trip)).body.code).toBe('INVALID_STATUS');
    const path = `/complaints/${body.id}`;
    expect((await as(api, await person(api), 'get', path)).status).toBe(404);
    const reply = { text: 'We will check' };
    expect((await as(api, shop.owner, 'post', `${path}/messages`, reply)).body.status).toBe('UNDER_REVIEW');
    const [payment] = await paymentsOf(trip);
    const decision = {
      outcome: 'PARTIAL_REFUND',
      reason: 'Two bags were damaged',
      refundPaymentId: payment.id,
    };
    expect((await as(api, shop.admin, 'post', `${path}/decision`, decision)).status).toBe(400);
    const full = { ...decision, refundAmount: 198_000 };
    const resolved = await as(api, shop.admin, 'post', `${path}/decision`, full);
    expect([resolved.body.status, resolved.body.decision]).toEqual(['RESOLVED', 'PARTIAL_REFUND']);
    const [refund] = (await as(api, trip.customer, 'get', '/refunds')).body.items;
    expect([refund.status, refund.refund.amount]).toEqual(['APPROVED', 198_000]);
    expect((await read(api, trip.customer, trip.part.id)).disputed).toBe(false);
    expect((await as(api, trip.customer, 'post', `${path}/messages`, reply)).body.code).toBe(
      'INVALID_STATUS',
    );
  });

  it('must arrive in time (D-10)', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    const early = { supplierOrderId: part.id, type: 'DAMAGE', text: 'Not even here yet' };
    expect((await as(api, customer, 'post', '/complaints', early)).body.code).toBe('INVALID_STATUS');
    const trip = await finish(api, shop);
    api.advance(49 * 3600);
    expect((await complain(trip)).body.code).toBe('WINDOW_CLOSED');
    expect((await complain(trip, { type: 'QUALITY' })).status).toBe(201);
    api.advance(25 * 3600);
    expect(await escalateComplaints(api.deps)).toBeGreaterThanOrEqual(1);
    toMondayMorning(api);
  });

  it('can suspend a shop', async () => {
    const shop = await openShop(api);
    const trip = await finish(api, shop);
    const { body } = await complain(trip);
    const decision = { outcome: 'SUSPENSION', reason: 'Third case of fraud' };
    await as(api, shop.admin, 'post', `/complaints/${body.id}/decision`, decision);
    expect((await api.call('get', `/suppliers/${shop.id}`)).status).toBe(404);
  });
});

describe('reviews', () => {
  it('come only from customers whose order is completed, once (TST-11)', async () => {
    const shop = await openShop(api);
    const open = await buy(api, shop);
    const send = (who: typeof open.customer, partId: string, rating = 4) =>
      as(api, who, 'post', `/supplier-orders/${partId}/review`, { rating, text: 'Good cement' });
    expect((await send(open.customer, open.part.id)).body.code).toBe('INVALID_STATUS');
    const trip = await finish(api, shop);
    expect((await send(await person(api), trip.part.id)).status).toBe(404);
    expect((await send(trip.customer, trip.part.id)).body.authorName).toBe('Test');
    expect((await send(trip.customer, trip.part.id)).body.code).toBe('ALREADY_EXISTS');
    const second = await finish(api, shop);
    const low = (await send(second.customer, second.part.id, 1)).body;
    const rating = async () => {
      const { body } = await api.call('get', `/suppliers/${shop.id}`);
      return [body.ratingAverageBp, body.ratingCount];
    };
    expect(await rating()).toEqual([25_000, 2]);
    const reply = await as(api, shop.owner, 'put', `/supplier/reviews/${low.id}/reply`, { text: 'Sorry' });
    expect(reply.body.reply).toBe('Sorry');
    const hide = (hidden: boolean) =>
      as(api, shop.admin, 'post', `/admin/reviews/${low.id}/visibility`, { hidden, reason: 'Insult' });
    await hide(true);
    await hide(true);
    expect(await rating()).toEqual([40_000, 1]);
    expect((await api.call('get', `/suppliers/${shop.id}/reviews`)).body.items).toHaveLength(1);
    expect((await as(api, shop.admin, 'get', '/admin/reviews')).body.items[0].hidden).toBe(true);
  });
});
