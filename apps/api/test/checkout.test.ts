import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Order, SupplierOrder } from '../src/modules/orders/order.models';
import { openShop, patchOffer, stockOf } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import {
  address,
  addToCart,
  buy,
  checkout,
  group,
  newAddress,
  quote,
  read,
  toMondayMorning,
  windowOf,
} from './order-helpers';
import { as, decide, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
});
afterAll(stopApi);

describe('addresses', () => {
  it('belong to one customer only', async () => {
    const [mine, stranger] = [await person(api), await person(api)];
    const id = await newAddress(api, mine);
    expect((await as(api, stranger, 'put', `/me/addresses/${id}`, address())).status).toBe(404);
    expect((await as(api, stranger, 'delete', `/me/addresses/${id}`)).status).toBe(404);
    const changed = await as(api, mine, 'put', `/me/addresses/${id}`, address({ label: 'New site' }));
    expect(changed.body.address.label).toBe('New site');
    expect((await as(api, mine, 'delete', `/me/addresses/${id}`)).status).toBe(204);
    expect((await as(api, mine, 'get', '/me/addresses')).body).toEqual([]);
  });
});

describe('cart', () => {
  it('groups by shop, adds up, and shows problems instead of failing', async () => {
    const [one, two] = [await openShop(api), await openShop(api)];
    const who = await person(api);
    await addToCart(api, who, one.offer.id, 5000);
    await addToCart(api, who, one.offer.id, 5000);
    const cart = (await addToCart(api, who, two.offer.id, 3000)).body;
    expect(cart.groups).toHaveLength(2);
    expect(cart.groups[0].lines[0].qty).toBe(10_000);
    expect(cart.groups[1].lines[0].problem).toBe('BELOW_MINIMUM');
    expect(cart.total).toBe(1_980_000 + 594_000);
    const { itemId } = cart.groups[1].lines[0];
    const patch = async (qty: number) =>
      api.call('patch', `/cart/items/${itemId}`, { token: await who.token(), body: { qty } });
    expect((await patch(5000)).body.groups[1].lines[0].problem).toBeUndefined();
    expect((await patch(1500)).status).toBe(200);
    expect((await as(api, who, 'delete', `/cart/items/${itemId}`)).body.groups).toHaveLength(1);
    expect((await as(api, who, 'delete', `/cart/items/${itemId}`)).status).toBe(404);
    const stranger = await person(api);
    expect((await as(api, stranger, 'get', '/cart')).body).toEqual({ groups: [], total: 0 });
  });

  it('keeps every addition when they arrive together', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 5000);
    await Promise.all(Array.from({ length: 5 }, () => addToCart(api, who, shop.offer.id, 1000)));
    expect((await as(api, who, 'get', '/cart')).body.groups[0].lines[0].qty).toBe(10_000);
  });

  it('refuses goods of a shop that is not approved any more', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await decide(api, shop.admin, shop.id, { decision: 'SUSPEND', reason: 'Test' });
    const response = await addToCart(api, who, shop.offer.id, 5000);
    expect([response.status, response.body.code]).toEqual([422, 'SUPPLIER_UNAVAILABLE']);
  });
});

describe('quote', () => {
  it('calculates goods, tax and delivery on the server', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 10_000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    const { body } = await quote(api, who, request);
    const [part] = body.groups;
    expect([part.items, part.vat, part.distanceKm, part.trips, part.deliveryFee]).toEqual([
      1_980_000, 258_261, 7, 1, 122_000,
    ]);
    expect([part.total, body.total, part.cashAllowed]).toEqual([2_102_000, 2_102_000, 2_102_000]);
    expect(body.warnings).toEqual(['DISTANCE_ESTIMATED']);
  });

  it('uses the road distance when the map service answers', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 10_000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    const before = api.deps.roads;
    api.deps.roads = async () => 9.2;
    const { body } = await quote(api, who, request);
    api.deps.roads = before;
    expect([body.groups[0].distanceKm, body.groups[0].deliveryIsEstimate, body.warnings]).toEqual([
      10,
      false,
      [],
    ]);
  });

  it('refuses what cannot work, with the reason', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 10_000);
    const addressId = await newAddress(api, who);
    const attempt = async (change: object, request: object = { addressId }) => {
      const { status, body } = await quote(api, who, { ...request, groups: [group(api, shop, change)] });
      return [status, body.code, body.details?.reason];
    };
    const night = { windowStart: windowOf(api).windowStart, windowEnd: windowOf(api, 3).windowEnd };
    expect(await attempt(night)).toEqual([422, 'WINDOW_NOT_ALLOWED', undefined]);
    expect(await attempt({}, {})).toEqual([400, 'VALIDATION', undefined]);
    const strangers = await newAddress(api, await person(api));
    expect(await attempt({}, { addressId: strangers })).toEqual([400, 'VALIDATION', undefined]);
    const far = await newAddress(api, who, { pin: { lat: 7.05, lng: 38.47 } });
    expect(await attempt({}, { addressId: far })).toEqual([422, 'SUPPLIER_UNAVAILABLE', 'TOO_FAR']);
    expect(await attempt({ method: 'PICKUP' }, {})).toEqual([200, undefined, undefined]);
    expect(await attempt({ plannedCash: 9_000_000 })).toEqual([400, 'VALIDATION', undefined]);
  });

  it('respects truck hours, once an administrator has entered them', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 10_000);
    const addressId = await newAddress(api, who, { city: 'Truck Town' });
    const attempt = async () =>
      (await quote(api, who, { addressId, groups: [group(api, shop)] })).body.details?.reason;
    expect(await attempt()).toBeUndefined();
    const rule = {
      city: 'truck town',
      minKg: 1000,
      maxKg: 9000,
      weekdays: [0, 1, 2, 3, 4, 5, 6],
      blockedFrom: 360,
      blockedTo: 1200,
      source: 'Made up for this test',
      verifiedAt: '2026-01-01',
    };
    const created = await as(api, shop.admin, 'post', '/admin/truck-rules', rule);
    expect(created.status).toBe(201);
    expect(await attempt()).toBe('TRUCK_HOURS');
    expect((await as(api, shop.admin, 'get', '/admin/truck-rules')).body).toHaveLength(1);
    expect((await as(api, shop.admin, 'delete', `/admin/truck-rules/${created.body.id}`)).status).toBe(204);
    expect(await attempt()).toBeUndefined();
  });
});

describe('checkout', () => {
  it('splits an order by shop, reserves the goods and leaves the rest in the cart', async () => {
    const [one, two, three] = [await openShop(api), await openShop(api), await openShop(api)];
    const who = await person(api);
    for (const shop of [one, two, three]) await addToCart(api, who, shop.offer.id, 5000);
    const groups = [group(api, one), group(api, two, { method: 'PICKUP', paymentMethod: 'TELEBIRR' })];
    const request = { addressId: await newAddress(api, who), groups };
    const quoted = await quote(api, who, request);
    const { status, body } = await checkout(api, who, request, quoted.body.quoteHash);
    expect(status, JSON.stringify(body)).toBe(201);
    expect(body.number).toMatch(/^HM-\d{6}-\d{5}$/);
    expect(body.supplierOrders.map((part: { number: string }) => part.number.slice(-2))).toEqual([
      '-A',
      '-B',
    ]);
    expect([body.status, body.total]).toEqual(['AWAITING_CONFIRMATION', quoted.body.total]);
    expect(await stockOf(api, one.owner, one.offer.id)).toMatchObject({ onHand: 100_000, reserved: 5000 });
    const cart = (await as(api, who, 'get', '/cart')).body;
    expect(cart.groups.map((entry: { locationId: string }) => entry.locationId)).toEqual([three.locationId]);
    // A shop sees only its own part, and no name or address before it accepts.
    const seen = await read(api, one.owner, body.supplierOrders[0].id);
    expect([seen.customerName, seen.customerPhone, seen.dropOff]).toEqual([undefined, undefined, undefined]);
    expect((await as(api, one.owner, 'get', `/supplier-orders/${body.supplierOrders[1].id}`)).status).toBe(
      404,
    );
  });

  it('creates one order when the same request arrives several times', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 5000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    const { quoteHash } = (await quote(api, who, request)).body;
    const key = randomUUID();
    const answers = await Promise.all(
      Array.from({ length: 4 }, () => checkout(api, who, request, quoteHash, key)),
    );
    expect(answers.map((answer) => answer.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(answers.map((answer) => answer.body.id)).size).toBe(1);
    expect(await Order.countDocuments({ customerId: who.id })).toBe(1);
    const other = { ...request, groups: [group(api, shop, { paymentMethod: 'TELEBIRR' })] };
    const reused = await checkout(api, who, other, quoteHash, key);
    expect([reused.status, reused.body.code]).toEqual([409, 'IDEMPOTENCY_MISMATCH']);
  });

  it('asks again when a price has changed since the quote', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 5000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    const { quoteHash } = (await quote(api, who, request)).body;
    await patchOffer(api, shop.owner, shop.offer.id, { price: 200_000 });
    const refused = await checkout(api, who, request, quoteHash);
    expect([refused.status, refused.body.code]).toEqual([409, 'QUOTE_CHANGED']);
    expect(refused.body.details.quote.groups[0].items).toBe(1_000_000);
    expect(await Order.countDocuments({ customerId: who.id })).toBe(0);
  });

  it('sells the last goods once and creates nothing for the others (TST-02)', async () => {
    const shop = await openShop(api, { offer: { openingStock: 10_000 } });
    const buyers = await Promise.all(Array.from({ length: 5 }, () => person(api)));
    const ready = await Promise.all(
      buyers.map(async (who) => {
        await addToCart(api, who, shop.offer.id, 10_000);
        const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
        return { who, request, hash: (await quote(api, who, request)).body.quoteHash as string };
      }),
    );
    const results = await Promise.all(
      ready.map(({ who, request, hash }) => checkout(api, who, request, hash)),
    );
    expect(results.filter((result) => result.status === 201)).toHaveLength(1);
    expect(results.filter((result) => result.body.code === 'OUT_OF_STOCK')).toHaveLength(4);
    expect(await stockOf(api, shop.owner, shop.offer.id)).toMatchObject({ onHand: 10_000, reserved: 10_000 });
    expect(await SupplierOrder.countDocuments({ supplierId: shop.id })).toBe(1);
  });

  it('creates nothing when one of two shops cannot deliver', async () => {
    const [one, two] = [await openShop(api), await openShop(api)];
    const who = await person(api);
    for (const shop of [one, two]) await addToCart(api, who, shop.offer.id, 5000);
    const request = { addressId: await newAddress(api, who), groups: [group(api, one), group(api, two)] };
    const { quoteHash } = (await quote(api, who, request)).body;
    await decide(api, two.admin, two.id, { decision: 'SUSPEND', reason: 'Test' });
    expect((await checkout(api, who, request, quoteHash)).body.code).toBe('SUPPLIER_UNAVAILABLE');
    expect(await stockOf(api, one.owner, one.offer.id)).toMatchObject({ reserved: 0 });
    expect(await Order.countDocuments({ customerId: who.id })).toBe(0);
  });

  it('refuses an expired price', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 5000);
    api.advance(25 * 3600);
    const request = { addressId: await newAddress(api, who), groups: [group(api, shop)] };
    const refused = await quote(api, who, request);
    expect([refused.status, refused.body.code]).toEqual([422, 'PRICE_EXPIRED']);
    toMondayMorning(api);
  });
});

describe('cash limit of 30,000 birr per customer, shop and day (D-03)', () => {
  it('limits one order, and lets the rest be transferred', async () => {
    const shop = await openShop(api);
    const who = await person(api);
    await addToCart(api, who, shop.offer.id, 20_000);
    const addressId = await newAddress(api, who);
    const refused = await quote(api, who, { addressId, groups: [group(api, shop)] });
    expect([refused.status, refused.body.code, refused.body.details.cashAllowed]).toEqual([
      422,
      'CASH_LIMIT',
      3_000_000,
    ]);
    const mixed = { addressId, groups: [group(api, shop, { plannedCash: 3_000_000 })] };
    expect((await quote(api, who, mixed)).status).toBe(200);
    const transfer = { addressId, groups: [group(api, shop, { paymentMethod: 'BANK_TRANSFER' })] };
    expect((await quote(api, who, transfer)).status).toBe(200);
  });

  it('counts all orders of the day, also when they arrive together', async () => {
    const shop = await openShop(api);
    const customer = await person(api);
    const bought = await buy(api, shop, { customer });
    await addToCart(api, customer, shop.offer.id, 10_000);
    const addressId = await newAddress(api, customer);
    const request = { addressId, groups: [group(api, shop)] };
    expect((await quote(api, customer, request)).body.details.cashAllowed).toBe(3_000_000 - 2_102_000);
    // The next day has its own limit.
    const tomorrow = { addressId, groups: [group(api, shop, windowOf(api, 3))] };
    expect((await quote(api, customer, tomorrow)).status).toBe(200);
    // Another customer has their own limit, too.
    await buy(api, shop);

    const cancelled = await as(api, customer, 'post', `/supplier-orders/${bought.part.id}/cancel`, {
      version: 0,
      reason: 'Changed my mind',
    });
    expect(cancelled.body.status).toBe('CANCELLED');
    const { quoteHash } = (await quote(api, customer, request)).body;
    const both = await Promise.all([
      checkout(api, customer, request, quoteHash),
      checkout(api, customer, request, quoteHash),
    ]);
    expect(both.filter((answer) => answer.status === 201)).toHaveLength(1);
  });
});

it('puts the goods of an earlier order into the cart again', async () => {
  const shop = await openShop(api);
  const { customer, order } = await buy(api, shop);
  const again = await as(api, customer, 'post', `/orders/${order.id}/reorder`);
  expect(again.body.groups[0].lines[0].qty).toBe(10_000);
  const stranger = await person(api);
  expect((await as(api, stranger, 'post', `/orders/${order.id}/reorder`)).status).toBe(404);
  expect((await as(api, stranger, 'get', `/orders/${order.id}`)).status).toBe(404);
  expect((await as(api, customer, 'get', '/orders?status=OPEN')).body.items).toHaveLength(1);
  expect((await as(api, customer, 'get', '/orders?status=COMPLETED')).body.items).toHaveLength(0);
});
