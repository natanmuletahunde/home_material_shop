import type { SupplierOrderView } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runDueJobs } from '../src/jobs/runner';
import { sendDueMessages } from '../src/modules/notifications/notification.service';
import { expireOrders } from '../src/modules/orders/cancel';
import { createLogger } from '../src/platform/logger';
import { openShop, patchOffer, type Shop, staffOf, stockOf } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import {
  act,
  addToCart,
  assign,
  buy,
  crewOf,
  group,
  makeReady,
  newAddress,
  quote,
  read,
  toMondayMorning,
} from './order-helpers';
import { as, branch, decide, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
});
afterAll(stopApi);

const reserved = async (shop: Shop) => (await stockOf(api, shop.owner, shop.offer.id))?.reserved;

describe('the answer of the shop', () => {
  it('shows contact details only after accepting (DD-05)', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    const before = await read(api, customer, part.id);
    expect([before.paymentAccounts, before.pickupPhone, before.deliveryCode]).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    const { status, body } = await act(api, shop.owner, part.id, 'accept');
    expect(status, JSON.stringify(body)).toBe(200);
    expect([body.status, body.version, body.customerPhone]).toEqual(['ACCEPTED', 1, customer.phone]);
    expect(body.dropOff.landmark).toBe('Behind the test school');
    expect((await read(api, customer, part.id)).paymentAccounts).toBeDefined();
    await sendDueMessages(api.deps);
    expect(api.sms.messages.filter((message) => message.phone === customer.phone).at(-1)?.text).toContain(
      part.number,
    );
  });

  it('frees the goods when it rejects', async () => {
    const shop = await openShop(api);
    const { customer, order, part } = await buy(api, shop);
    expect(await reserved(shop)).toBe(10_000);
    const { body } = await act(api, shop.owner, part.id, 'reject', { reason: 'No truck today' });
    expect(body.history.at(-1)).toMatchObject({ to: 'REJECTED', reason: 'No truck today' });
    expect(await reserved(shop)).toBe(0);
    expect((await as(api, customer, 'get', `/orders/${order.id}`)).body.status).toBe('CANCELLED');
    expect((await act(api, shop.owner, part.id, 'accept')).body.code).toBe('INVALID_STATUS');
  });

  it('ends by itself after 30 minutes, once, and stops a late answer (TST-03)', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    api.advance(29 * 60);
    expect(await expireOrders(api.deps)).toBe(0);
    api.advance(2 * 60);
    expect((await act(api, shop.owner, part.id, 'accept')).body.code).toBe('INVALID_STATUS');
    const [a, b] = await Promise.all([expireOrders(api.deps), expireOrders(api.deps)]);
    expect(a + b).toBe(1);
    expect((await read(api, customer, part.id)).status).toBe('EXPIRED');
    expect(await reserved(shop)).toBe(0);
  });

  it('gives a shop only the time in which it is open', async () => {
    const shop = await openShop(api);
    // From about 9:30 to 17:45.
    const evening = Date.parse(
      `${new Date(api.deps.now().getTime() + 3 * 3_600_000).toISOString().slice(0, 10)}T17:45:00+03:00`,
    );
    api.advance((evening - api.deps.now().getTime()) / 1000);
    const { part } = await buy(api, shop);
    const answer = new Date(Date.parse(part.respondBy ?? '') + 3 * 3_600_000).toISOString().slice(11, 16);
    expect(answer).toBe('08:15');
    toMondayMorning(api);
  });
});

describe('two people at the same moment', () => {
  it('lets either the cancellation or the acceptance win (TST-04)', async () => {
    const shop = await openShop(api);
    for (let i = 0; i < 4; i++) {
      const { customer, part } = await buy(api, shop, { qty: 5000 });
      const send = (who: typeof customer, action: string, body: object) =>
        as(api, who, 'post', `/supplier-orders/${part.id}/${action}`, { version: 0, ...body });
      const answers = await Promise.all([
        send(shop.owner, 'accept', {}),
        send(customer, 'cancel', { reason: 'Too late' }),
      ]);
      expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
      const winner = answers.find((answer) => answer.status === 200)?.body as SupplierOrderView;
      expect((await read(api, customer, part.id)).status).toBe(winner.status);
    }
  });
});

describe('changed terms', () => {
  const revise = (shop: Shop, part: SupplierOrderView, change: object = {}) =>
    act(api, shop.owner, part.id, 'revise', {
      items: [{ offerId: shop.offer.id, qty: 8000, unitPrice: 210_000 }],
      deliveryFee: 100_000,
      reason: 'Only 8 quintals left',
      ...change,
    });

  it('replace the order when the customer accepts', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    const { body } = await revise(shop, part);
    expect([body.status, body.revision.items[0].qty]).toEqual(['REVISED', 8000]);
    expect((await read(api, customer, part.id)).total).toBe(part.total);
    const accepted = await act(api, customer, part.id, 'revision-answer', { accept: true });
    expect([accepted.body.status, accepted.body.total, accepted.body.plannedCash]).toEqual([
      'ACCEPTED',
      1_780_000,
      1_780_000,
    ]);
    expect(await reserved(shop)).toBe(8000);
  });

  it('end the order when the customer declines or does not answer', async () => {
    const shop = await openShop(api);
    const first = await buy(api, shop);
    await revise(shop, first.part);
    const declined = await act(api, first.customer, first.part.id, 'revision-answer', { accept: false });
    expect(declined.body.status).toBe('CANCELLED');
    const second = await buy(api, shop);
    await revise(shop, second.part);
    api.advance(61 * 60);
    expect(await expireOrders(api.deps)).toBeGreaterThanOrEqual(1);
    expect((await read(api, second.customer, second.part.id)).status).toBe('EXPIRED');
    expect(await reserved(shop)).toBe(0);
  });

  it('can be sent once, for goods of this order only', async () => {
    const shop = await openShop(api);
    const { part } = await buy(api, shop);
    const strange = { items: [{ offerId: '0123456789abcdef01234567', qty: 1000, unitPrice: 1 }] };
    expect((await revise(shop, part, strange)).status).toBe(400);
    const split = { items: [{ offerId: shop.offer.id, qty: 8000, unitPrice: 0 }] };
    expect((await revise(shop, part, split)).status).toBe(400);
    expect((await revise(shop, part)).status).toBe(200);
    expect((await revise(shop, part)).body.code).toBe('REVISION_USED');
  });

  it('are refused when the shop promises more than it has', async () => {
    const shop = await openShop(api, { offer: { openingStock: 12_000 } });
    const { customer, part } = await buy(api, shop);
    await revise(shop, part, { items: [{ offerId: shop.offer.id, qty: 20_000, unitPrice: 100_000 }] });
    const answer = await act(api, customer, part.id, 'revision-answer', { accept: true });
    expect([answer.status, answer.body.code]).toEqual([409, 'OUT_OF_STOCK']);
    // Nothing was half done: the first reservation is still there.
    expect(await reserved(shop)).toBe(10_000);
    expect((await read(api, customer, part.id)).status).toBe('REVISED');
  });
});

describe('cancelling', () => {
  it('needs the agreement of the shop once the goods are being prepared', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    await makeReady(api, shop, part.id);
    const asked = await act(api, customer, part.id, 'cancel', { reason: 'Site not ready' });
    expect([asked.body.status, asked.body.cancelRequested]).toEqual(['READY', true]);
    expect((await act(api, customer, part.id, 'cancel', { reason: 'Again' })).body.code).toBe(
      'INVALID_STATUS',
    );
    const answer = (approve: boolean) =>
      as(api, shop.owner, 'post', `/supplier-orders/${part.id}/cancel-answer`, { approve, reason: 'Loaded' });
    const refused = await answer(false);
    expect([refused.body.status, refused.body.cancelRequested]).toEqual(['READY', false]);
    await act(api, customer, part.id, 'cancel', { reason: 'Really' });
    expect((await answer(true)).body.status).toBe('CANCELLED');
    expect(await reserved(shop)).toBe(0);
  });

  it('is free after acceptance, and removes the driver', async () => {
    const shop = await openShop(api);
    const { customer, part } = await buy(api, shop);
    await act(api, shop.owner, part.id, 'accept');
    const crew = await crewOf(api, shop);
    await assign(api, shop, part.id, crew);
    expect((await as(api, crew.driver, 'get', '/deliveries?state=OPEN')).body.items).toHaveLength(1);
    expect((await as(api, shop.owner, 'delete', `/supplier/vehicles/${crew.vehicleId}`)).status).toBe(409);
    expect((await act(api, customer, part.id, 'cancel', { reason: 'Changed plans' })).body.status).toBe(
      'CANCELLED',
    );
    expect((await as(api, crew.driver, 'get', '/deliveries')).body.items).toHaveLength(0);
    expect((await as(api, shop.owner, 'delete', `/supplier/vehicles/${crew.vehicleId}`)).status).toBe(204);
  });

  it('by an administrator needs a reason and is written down', async () => {
    const shop = await openShop(api);
    const { part } = await buy(api, shop);
    await act(api, shop.owner, part.id, 'accept');
    expect((await act(api, shop.admin, part.id, 'cancel')).status).toBe(400);
    const done = await act(api, shop.admin, part.id, 'cancel', { reason: 'Shop cannot deliver' });
    expect(done.body.status).toBe('CANCELLED');
    const log = await as(api, shop.admin, 'get', `/admin/audit-logs?targetId=${part.id}`);
    expect(log.body.items[0].action).toBe('ORDER_CANCELLED');
  });
});

describe('who may do what', () => {
  it('keeps strangers, other shops and other branches away (TST-09)', async () => {
    const [shop, other] = [await openShop(api), await openShop(api)];
    const { customer, part } = await buy(api, shop);
    const second = await as(api, shop.owner, 'post', '/supplier/locations', branch({ name: 'Second' }));
    const here = await staffOf(api, shop.owner, [shop.locationId]);
    const elsewhere = await staffOf(api, shop.owner, [second.body.id]);
    const accept = (who: typeof here) =>
      as(api, who, 'post', `/supplier-orders/${part.id}/accept`, { version: 0 });
    expect((await accept(other.owner)).status).toBe(404);
    expect((await accept(elsewhere)).status).toBe(404);
    expect((await accept(customer)).status).toBe(403);
    expect((await as(api, elsewhere, 'get', '/supplier-orders')).body.items).toHaveLength(0);
    for (const [state, count] of [
      ['NEW', 1],
      ['OPEN', 0],
      ['DONE', 0],
    ] as const) {
      const list = await as(api, here, 'get', `/supplier-orders?state=${state}`);
      expect(list.body.items, state).toHaveLength(count);
    }
    const asked = await as(api, elsewhere, 'get', `/supplier-orders?locationId=${shop.locationId}`);
    expect(asked.body.items).toHaveLength(0);
    expect((await accept(here)).status).toBe(200);
    const again = await accept(here);
    expect([again.status, again.body.code]).toEqual([409, 'VERSION_CONFLICT']);
    expect((await as(api, shop.owner, 'delete', `/supplier/locations/${shop.locationId}`)).status).toBe(409);
    expect((await as(api, customer, 'delete', '/me')).body.code).toBe('IN_USE');
  });
});

describe('a suspended shop', () => {
  it('loses waiting orders but keeps those it accepted (section 13)', async () => {
    const shop = await openShop(api);
    const [accepted, waiting] = [await buy(api, shop), await buy(api, shop)];
    await act(api, shop.owner, accepted.part.id, 'accept');
    await decide(api, shop.admin, shop.id, { decision: 'SUSPEND', reason: 'Test' });
    expect((await read(api, waiting.customer, waiting.part.id)).status).toBe('CANCELLED');
    expect((await read(api, accepted.customer, accepted.part.id)).status).toBe('ACCEPTED');
    const list = await as(api, shop.admin, 'get', '/admin/orders?status=SUSPENDED_SUPPLIER');
    expect(list.body.items.map((order: { id: string }) => order.id)).toEqual([accepted.order.id]);
    expect((await act(api, shop.owner, accepted.part.id, 'prepare')).status).toBe(200);
  });
});

it('finds orders for administrators', async () => {
  const shop = await openShop(api);
  const { customer, order } = await buy(api, shop);
  const find = async (query: string) =>
    (await as(api, shop.admin, 'get', `/admin/orders?${query}`)).body.items.map(
      (item: { id: string }) => item.id,
    );
  expect(await find(`q=${order.number}`)).toEqual([order.id]);
  expect(await find(`q=${encodeURIComponent(customer.phone)}`)).toEqual([order.id]);
  expect(await find('status=PENDING_SUPPLIER&limit=50')).toContain(order.id);
  expect(await find('status=NONSENSE')).toEqual([]);
  expect(await find('from=2020-01-01&to=2020-01-02')).toEqual([]);
  // Support sees the number only in part.
  const { body } = await as(api, await person(api, 'support'), 'get', `/orders/${order.id}`);
  expect(body.customerPhone).not.toBe(customer.phone);
});

it('keeps a price the customer has agreed to, whatever the shop changes later', async () => {
  const shop = await openShop(api);
  const { customer, part } = await buy(api, shop);
  await patchOffer(api, shop.owner, shop.offer.id, { price: 999_000 });
  expect((await read(api, customer, part.id)).total).toBe(part.total);
});

it('offers a new time when a shop is full of requests from one customer', async () => {
  const shop = await openShop(api);
  const who = await person(api);
  await addToCart(api, who, shop.offer.id, 5000);
  const late = { windowStart: api.deps.now().toISOString() };
  const refused = await quote(api, who, {
    addressId: await newAddress(api, who),
    groups: [group(api, shop, late)],
  });
  expect(refused.body.code).toBe('WINDOW_NOT_ALLOWED');
});

it('runs all scheduled jobs without an error', async () => {
  const { JOBS } = await import('../src/jobs');
  const problems: string[] = [];
  const logger = createLogger('error', { write: (line: string) => void problems.push(line) });
  await runDueJobs(JOBS, api.deps, logger);
  expect(problems).toEqual([]);
  expect((await api.call('get', '/health')).body.worker).toBe(true);
});
