import { randomUUID } from 'node:crypto';
import {
  type AddressInput,
  type DeliveryView,
  type GroupChoice,
  type OrderView,
  type SupplierOrderView,
  windowChoices,
} from '@hm/shared';
import { expect } from 'vitest';
import type { Shop } from './catalogue-helpers';
import type { TestApi } from './helpers';
import { as, branch, JPEG, type Person, person, send } from './supplier-helpers';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** Moves the clock to a Monday morning, 9:00 in Addis Ababa, when the test shops are open. */
export function toMondayMorning(api: TestApi): void {
  const now = api.deps.now().getTime();
  const local = new Date(now + 180 * MINUTE);
  const midnight = Math.floor(local.getTime() / DAY) * DAY;
  let target = midnight + 9 * 60 * MINUTE;
  while (new Date(target).getUTCDay() !== 1 || target <= local.getTime()) target += DAY;
  api.advance((target - local.getTime()) / 1000);
}

/** A delivery time the shop offers. Number 0 is the first half day that is still possible. */
export function windowOf(api: TestApi, number = 1): Pick<GroupChoice, 'windowStart' | 'windowEnd'> {
  const choice = windowChoices(branch().hours, api.deps.now())[number];
  if (!choice) throw new Error('No window');
  return { windowStart: choice.start.toISOString(), windowEnd: choice.end.toISOString() };
}

export const address = (change: Partial<AddressInput> = {}): AddressInput => ({
  label: 'Building site',
  city: 'Addis Ababa',
  landmark: 'Behind the test school',
  phone: '+251911222333',
  pin: { lat: 9.03, lng: 38.8 },
  ...change,
});
export async function newAddress(api: TestApi, who: Person, change?: Partial<AddressInput>): Promise<string> {
  const response = await as(api, who, 'post', '/me/addresses', address(change));
  expect(response.status).toBe(201);
  return response.body.id;
}

export const addToCart = (api: TestApi, who: Person, offerId: string, qty: number) =>
  as(api, who, 'post', '/cart/items', { offerId, qty });

export const group = (
  api: TestApi,
  shop: Pick<Shop, 'locationId'>,
  change: Partial<GroupChoice> = {},
): GroupChoice => ({
  locationId: shop.locationId,
  method: 'DELIVERY',
  paymentMethod: 'CASH',
  ...windowOf(api),
  ...change,
});

export interface Request {
  addressId?: string;
  groups: GroupChoice[];
}
export const quote = (api: TestApi, who: Person, request: Request) =>
  as(api, who, 'post', '/checkout/quote', request);
export const checkout = (
  api: TestApi,
  who: Person,
  request: Request,
  quoteHash: string,
  key: string = randomUUID(),
) => as(api, who, 'post', '/checkout', { quoteHash, request }, { 'Idempotency-Key': key });

export interface Bought {
  customer: Person;
  order: OrderView;
  part: SupplierOrderView;
}
/** One customer orders from one shop. */
export async function buy(
  api: TestApi,
  shop: Shop,
  { qty = 10_000, customer, choice }: { qty?: number; customer?: Person; choice?: Partial<GroupChoice> } = {},
): Promise<Bought> {
  const who = customer ?? (await person(api));
  expect((await addToCart(api, who, shop.offer.id, qty)).status).toBe(200);
  const groups = [group(api, shop, choice)];
  const request = {
    groups,
    ...(choice?.method === 'PICKUP' ? {} : { addressId: await newAddress(api, who) }),
  };
  const quoted = await quote(api, who, request);
  expect(quoted.status, JSON.stringify(quoted.body)).toBe(200);
  const ordered = await checkout(api, who, request, quoted.body.quoteHash);
  expect(ordered.status, JSON.stringify(ordered.body)).toBe(201);
  const order = ordered.body as OrderView;
  const [part] = order.supplierOrders;
  if (!part) throw new Error('No supplier order');
  return { customer: who, order, part };
}

export async function read(api: TestApi, who: Person, partId: string): Promise<SupplierOrderView> {
  const response = await as(api, who, 'get', `/supplier-orders/${partId}`);
  expect(response.status).toBe(200);
  return response.body;
}
/** Acts on the order as it is now. */
export async function act(api: TestApi, who: Person, partId: string, action: string, body: object = {}) {
  const { version } = await read(api, who, partId);
  return as(api, who, 'post', `/supplier-orders/${partId}/${action}`, { version, ...body });
}
export async function makeReady(api: TestApi, shop: Shop, partId: string): Promise<void> {
  for (const action of ['accept', 'prepare', 'ready']) {
    const response = await act(api, shop.owner, partId, action);
    expect(response.status, `${action}: ${JSON.stringify(response.body)}`).toBe(200);
  }
}

export interface Crew {
  driver: Person;
  vehicleId: string;
}
let plate = 10_000;
export async function crewOf(api: TestApi, shop: Shop): Promise<Crew> {
  const driver = await person(api);
  const invite = { phone: driver.phone, role: 'driver', locationIds: [] };
  const { body } = await as(api, shop.owner, 'post', '/supplier/members', invite);
  expect((await as(api, driver, 'post', `/me/invitations/${body.id}`, { accept: true })).status).toBe(200);
  driver.acting = 'driver';
  const vehicle = { vehicleClass: 'LIGHT', plate: `3-A${plate++}`, capacityKg: 3500, capacityLitres: 12_000 };
  const created = await as(api, shop.owner, 'post', '/supplier/vehicles', vehicle);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return { driver, vehicleId: created.body.id };
}
export async function assign(api: TestApi, shop: Shop, partId: string, crew: Crew): Promise<DeliveryView> {
  const body = { driverId: crew.driver.id, vehicleId: crew.vehicleId };
  const response = await as(api, shop.owner, 'post', `/supplier-orders/${partId}/delivery`, body);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body;
}
export const step = (api: TestApi, who: Person, id: string, status: string, clientEventId = randomUUID()) =>
  as(api, who, 'post', `/deliveries/${id}/events`, {
    clientEventId,
    status,
    happenedAt: api.deps.now().toISOString(),
  });

export interface OnTheWay extends Bought {
  shop: Shop;
  crew: Crew;
  delivery: DeliveryView;
  code: string;
}
/** An order that has left the shop. */
export async function sendOut(
  api: TestApi,
  shop: Shop,
  options?: Parameters<typeof buy>[2],
): Promise<OnTheWay> {
  const bought = await buy(api, shop, options);
  await makeReady(api, shop, bought.part.id);
  const crew = await crewOf(api, shop);
  const delivery = await assign(api, shop, bought.part.id, crew);
  expect((await step(api, crew.driver, delivery.id, 'LOADED')).status).toBe(200);
  const code = (await read(api, bought.customer, bought.part.id)).deliveryCode ?? '';
  expect(code).toMatch(/^\d{6}$/);
  return { ...bought, shop, crew, delivery, code };
}

export const complete = (api: TestApi, trip: OnTheWay, change: object = {}) =>
  as(api, trip.crew.driver, 'post', `/deliveries/${trip.delivery.id}/complete`, {
    clientEventId: randomUUID(),
    happenedAt: api.deps.now().toISOString(),
    capturedOffline: false,
    items: [{ offerId: trip.shop.offer.id, deliveredQty: trip.part.items[0]?.qty }],
    code: trip.code,
    ...change,
  });

export async function photo(api: TestApi, who: Person, purpose: string): Promise<string> {
  const body = { purpose, contentType: 'image/jpeg', sizeBytes: JPEG.length };
  const ticket = (await as(api, who, 'post', '/uploads', body)).body;
  expect((await send(api, ticket.url, JPEG)).status).toBe(200);
  return ticket.uploadId;
}

export const pay = (api: TestApi, who: Person, partId: string, body: object, key: string = randomUUID()) =>
  as(api, who, 'post', `/supplier-orders/${partId}/payments`, body, { 'Idempotency-Key': key });

/** Delivered, paid in cash to the shop, and therefore completed. */
export async function finish(api: TestApi, shop: Shop): Promise<OnTheWay> {
  const trip = await sendOut(api, shop);
  expect((await complete(api, trip)).status).toBe(200);
  const paid = await pay(api, shop.owner, trip.part.id, { amount: trip.part.total, method: 'CASH' });
  expect(paid.status, JSON.stringify(paid.body)).toBe(201);
  return trip;
}
