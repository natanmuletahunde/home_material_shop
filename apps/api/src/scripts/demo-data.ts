/**
 * Prepares the database of a demonstration: rules, indexes, and made-up shops with orders in every state.
 * Everything goes through the API, so the data obeys the same rules as real data. Runs before each start
 * of the demo server and does nothing when the data is already there.
 */
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';
import {
  type DeliveryView,
  type LocationInput,
  type OfferInput,
  type OfferView,
  type OrderView,
  type Role,
  type SupplierOrderView,
  windowChoices,
} from '@hm/shared';
import mongoose from 'mongoose';
import { createApp } from '../app';
import { loadConfig } from '../config';
import { startSession } from '../modules/auth/session.service';
import { createStaffAccount } from '../modules/auth/staff.service';
import { User } from '../modules/users/user.model';
import { connectDatabase, setupDatabase } from '../platform/database';
import { MIGRATIONS, MigrationRecord, runMigrations } from '../platform/migrations';
import { startProcess } from '../start';
import { addTestGoods } from './test-goods';

const DONE = 'demo-data-1';
const ADMIN = '+251900000009';

const config = loadConfig(process.env);
const { DEMO_CODE } = config;
if (!DEMO_CODE) throw new Error('Only for demonstrations: SMS_PROVIDER=demo and DEMO_CODE are needed.');
const password = process.env.DEMO_ADMIN_PASSWORD ?? '';
await connectDatabase(config.MONGODB_URI);
await setupDatabase();
await runMigrations(MIGRATIONS);

if (await MigrationRecord.exists({ _id: DONE })) console.log('The demo data is already there.');
else if (await User.exists({})) {
  throw new Error('This database is not empty and has no complete demo data. Use a new, empty database.');
} else await fill();
await mongoose.disconnect();

/** A plain grey picture, because these shops have no real documents. */
function picture(): Buffer {
  const [width, height] = [300, 400];
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width, 210)]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function fill(): Promise<void> {
  const { deps, logger, files } = await startProcess();
  logger.level = 'error';
  const server = createApp(deps, logger, files).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  type Method = 'GET' | 'POST' | 'PUT';
  class Person {
    constructor(
      private readonly token: string,
      readonly id: string,
      private readonly role?: Role,
    ) {}
    as = (role: Role) => new Person(this.token, this.id, role);
    async send<T>(method: Method, path: string, body?: unknown): Promise<T> {
      const response = await fetch(`${origin}/api/v1${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
          ...(this.role ? { 'X-Active-Role': this.role } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await response.text();
      if (!response.ok) throw new Error(`${method} ${path}: ${response.status} ${text}`);
      return (text ? JSON.parse(text) : undefined) as T;
    }
    get = <T>(path: string) => this.send<T>('GET', path);
    post = <T>(path: string, body: unknown = {}) => this.send<T>('POST', path, body);
    async upload(purpose: 'DOCUMENT' | 'PROOF'): Promise<string> {
      const content = picture();
      const contentType = 'image/png';
      const ticket = await this.post<{ uploadId: string; url: string }>('/uploads', {
        purpose,
        contentType,
        sizeBytes: content.length,
      });
      // The link shows the public address, which may not be reachable yet.
      const sent = await fetch(origin + new URL(ticket.url).pathname, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: new Uint8Array(content),
      });
      if (!sent.ok) throw new Error(`Upload failed: ${sent.status}`);
      return ticket.uploadId;
    }
  }

  const phoneOf = (number: number) => `+2519000000${String(number).padStart(2, '0')}`;
  async function person(number: number, name: string): Promise<Person> {
    const phone = phoneOf(number);
    const user = await User.create({ phone, name, language: 'en', roles: [{ role: 'customer' }] });
    return new Person((await startSession(deps, user, 'USER', 'Demo data')).accessToken, user.id);
  }

  const account = { phone: ADMIN, name: 'TEST Administrator', password, role: 'admin' as const };
  const { userId } = await createStaffAccount(config, account);
  const adminUser = await User.findById(userId);
  if (!adminUser) throw new Error('The administrator was not created');
  const admin = new Person((await startSession(deps, adminUser, 'STAFF', 'Demo data')).accessToken, userId);
  const goods = await addTestGoods(deps);

  interface Shop {
    owner: Person;
    locationId: string;
    hours: LocationInput['hours'];
    offers: OfferView[];
    driver: Person;
    vehicleId: string;
  }
  type Price = [
    item: string,
    price: number,
    terms: Omit<OfferInput, 'productId' | 'locationId' | 'price' | 'vatRateBp'>,
  ];
  const pack = (
    unit: OfferInput['unit'],
    comparisonFactor: number,
    weightGramsPerUnit: number,
    volumeLitresPerUnit: number,
    minQty = 1000,
  ): Price[2] => ({
    unit,
    comparisonFactor,
    weightGramsPerUnit,
    volumeLitresPerUnit,
    minQty,
    stepQty: 1000,
    stockMode: 'COUNTED',
    openingStock: 500_000,
    lowStock: 50_000,
  });
  const cement = pack('QUINTAL', 1000, 100_000, 70, 5000);
  const bar12 = pack('BAR', 10_660, 10_660, 2, 10_000);
  const sand = pack('M3', 1000, 1_600_000, 1000);
  const paint = pack('PIECE', 4000, 5500, 5);

  type Place = { landmark: string; subCity: string; pin: LocationInput['pin'] };
  type Fee = { base: number; perKm: number };
  /** A new shop that waits for the check by the administrator. */
  async function register(number: number, letter: string, place: Place, fee: Fee) {
    const asCustomer = await person(number, `TEST Owner ${letter}`);
    await asCustomer.post('/supplier/profile', {
      legalName: `TEST Trading ${letter} PLC`,
      tradeName: `TEST Shop ${letter}`,
      tin: `000000000${number}`,
      vatRegistered: true,
      licence: { number: `TEST-${letter}`, categories: ['Building materials'], expiresAt: '2035-01-01' },
      paymentAccounts: [
        {
          method: 'BANK_TRANSFER',
          provider: 'TEST Bank',
          accountName: `TEST Trading ${letter} PLC`,
          accountNumber: `00000000000${number}`,
        },
      ],
    });
    const owner = asCustomer.as('supplier_owner');
    for (const type of ['TRADE_LICENCE', 'TIN_CERTIFICATE']) {
      await owner.post('/supplier/documents', { type, uploadId: await owner.upload('DOCUMENT') });
    }
    // Open every day and long, so that something can be shown at any time.
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 360, to: 1320 }));
    const truck = { vehicleClass: 'LIGHT' as const, capacityKg: 3500, capacityLitres: 12_000 };
    const branch: LocationInput = {
      name: 'Main branch',
      phone: phoneOf(number),
      address: { city: 'Addis Ababa', subCity: place.subCity, landmark: place.landmark },
      pin: place.pin,
      hours,
      deliveryEnabled: true,
      maxKm: 40,
      feeClasses: [{ ...truck, ...fee, unloading: 0 }],
    };
    const { id: locationId } = await owner.post<{ id: string }>('/supplier/locations', branch);
    const { id } = await owner.get<{ id: string }>('/supplier/profile');
    await owner.post('/supplier/submit');
    return { id, owner, locationId, hours, truck };
  }
  async function shop(
    number: number,
    letter: string,
    place: Place,
    fee: Fee,
    prices: Price[],
  ): Promise<Shop> {
    const { id, owner, locationId, hours, truck } = await register(number, letter, place, fee);
    await admin.post(`/admin/suppliers/${id}/decision`, { decision: 'START_REVIEW' });
    await admin.post(`/admin/suppliers/${id}/decision`, {
      decision: 'APPROVE',
      checks: {
        licenceValid: true,
        tinValid: true,
        categoryMatches: true,
        phoneConfirmed: true,
        locationConfirmed: true,
        evidence: 'TEST data for a demonstration',
      },
    });
    const offers: OfferView[] = [];
    for (const [item, price, terms] of prices) {
      const productId = goods.get(item);
      if (!productId) throw new Error(`${item} is missing`);
      offers.push(
        await owner.post('/supplier/offers', { productId, locationId, price, vatRateBp: 1500, ...terms }),
      );
    }
    const { id: vehicleId } = await owner.post<{ id: string }>('/supplier/vehicles', {
      ...truck,
      plate: `TEST-${number}`,
    });
    const driver = await person(number + 20, `TEST Driver ${letter}`);
    const invite = { phone: phoneOf(number + 20), role: 'driver' };
    const invited = await owner.post<{ id: string }>('/supplier/members', invite);
    await driver.post(`/me/invitations/${invited.id}`, { accept: true });
    return { owner, locationId, hours, offers, driver: driver.as('driver'), vehicleId };
  }

  const shopA = await shop(
    2,
    'A',
    { subCity: 'Lideta', landmark: 'TEST place 1', pin: { lat: 9.012, lng: 38.735 } },
    { base: 60_000, perKm: 6000 },
    [
      ['TEST cement grade A', 198_000, cement],
      ['TEST cement grade B', 187_000, cement],
      ['TEST bar 12 mm', 112_000, bar12],
    ],
  );
  const shopB = await shop(
    3,
    'B',
    { subCity: 'Bole', landmark: 'TEST place 2', pin: { lat: 8.995, lng: 38.79 } },
    { base: 90_000, perKm: 4500 },
    [
      ['TEST cement grade A', 192_500, cement],
      ['TEST washed sand', 145_000, sand],
      ['TEST white paint, 4 litre can', 128_000, paint],
    ],
  );
  const shopC = await shop(
    4,
    'C',
    { subCity: 'Yeka', landmark: 'TEST place 3', pin: { lat: 9.04, lng: 38.83 } },
    { base: 40_000, perKm: 7500 },
    [
      ['TEST cement grade A', 204_000, cement],
      ['TEST bar 12 mm', 108_500, bar12],
      ['TEST bar 16 mm', 192_000, pack('BAR', 18_960, 18_960, 3, 10_000)],
    ],
  );

  const newPlace = { subCity: 'Arada', landmark: 'TEST place 4', pin: { lat: 9.035, lng: 38.75 } };
  await register(6, 'D', newPlace, { base: 50_000, perKm: 5000 });

  const customer = await person(1, 'TEST Customer');
  const second = await person(5, 'TEST Customer 2');
  const addresses = new Map<Person, string>();
  for (const who of [customer, second]) {
    const { id } = await who.post<{ id: string }>('/me/addresses', {
      label: 'TEST building site',
      city: 'Addis Ababa',
      subCity: 'Bole',
      landmark: 'TEST place 9',
      directions: 'Made-up place for the demonstration',
      phone: phoneOf(who === customer ? 1 : 5),
      pin: { lat: 9.005, lng: 38.81 },
      access: { roadType: 'COBBLESTONE', maxVehicleClass: 'MEDIUM', unloadingHelp: true },
    });
    addresses.set(who, id);
  }

  async function buy(who: Person, from: Shop, number: number, qty: number): Promise<SupplierOrderView> {
    const offer = from.offers[number];
    const window = windowChoices(from.hours, new Date())[0];
    if (!offer || !window) throw new Error('Nothing to buy');
    await who.post('/cart/items', { offerId: offer.id, qty });
    const group = {
      locationId: from.locationId,
      method: 'DELIVERY',
      // The cash limit counts all orders of one customer at one shop on one day.
      paymentMethod: who === customer ? 'CASH' : 'BANK_TRANSFER',
      windowStart: window.start.toISOString(),
      windowEnd: window.end.toISOString(),
    };
    const request = { addressId: addresses.get(who), groups: [group] };
    const { quoteHash } = await who.post<{ quoteHash: string }>('/checkout/quote', request);
    const order = await who.post<OrderView>('/checkout', { quoteHash, request });
    const [part] = order.supplierOrders;
    if (!part) throw new Error('The order is empty');
    return part;
  }
  async function move(from: Shop, id: string, ...actions: string[]): Promise<void> {
    for (const action of actions) {
      const { version } = await from.owner.get<SupplierOrderView>(`/supplier-orders/${id}`);
      await from.owner.post(`/supplier-orders/${id}/${action}`, { version });
    }
  }
  const event = () => ({ clientEventId: randomUUID(), happenedAt: new Date().toISOString() });
  async function drive(from: Shop, id: string, ...steps: string[]): Promise<string> {
    const { id: driverId } = from.driver;
    const { vehicleId } = from;
    const job = await from.owner.post<DeliveryView>(`/supplier-orders/${id}/delivery`, {
      driverId,
      vehicleId,
    });
    for (const status of steps)
      await from.driver.post(`/deliveries/${job.id}/events`, { ...event(), status });
    return job.id;
  }
  async function handOver(
    who: Person,
    from: Shop,
    part: SupplierOrderView,
    jobId: string,
    deliveredQty: number,
  ) {
    const { deliveryCode } = await who.get<SupplierOrderView>(`/supplier-orders/${part.id}`);
    const items = part.items.map(({ offerId }) => ({ offerId, deliveredQty }));
    const proof = { ...event(), capturedOffline: false, code: deliveryCode, items };
    await from.driver.post(`/deliveries/${jobId}/complete`, proof);
  }

  // One order for every situation that is worth showing.
  const finished = await buy(customer, shopA, 0, 10_000);
  await move(shopA, finished.id, 'accept', 'prepare', 'ready');
  await handOver(customer, shopA, finished, await drive(shopA, finished.id, 'LOADED'), 10_000);
  await shopA.owner.post(`/supplier-orders/${finished.id}/payments`, {
    amount: finished.total,
    method: 'CASH',
  });
  await customer.post(`/supplier-orders/${finished.id}/review`, { rating: 5, text: 'TEST review' });

  const short = await buy(second, shopC, 1, 20_000);
  await move(shopC, short.id, 'accept', 'prepare', 'ready');
  await handOver(second, shopC, short, await drive(shopC, short.id, 'LOADED'), 20_000);
  // Paid, so that the administrator can decide on a refund.
  await shopC.owner.post(`/supplier-orders/${short.id}/payments`, {
    amount: short.total,
    method: 'BANK_TRANSFER',
    reference: 'TEST-PAID-1',
  });
  await second.post('/complaints', {
    supplierOrderId: short.id,
    type: 'QUALITY',
    text: 'TEST complaint: some bars are rusty',
  });

  const moving = await buy(customer, shopB, 0, 8000);
  await move(shopB, moving.id, 'accept', 'prepare', 'ready');
  await drive(shopB, moving.id, 'LOADED', 'ON_THE_WAY');

  const next = await buy(second, shopA, 2, 20_000);
  await move(shopA, next.id, 'accept', 'prepare', 'ready');
  await drive(shopA, next.id);
  await buy(second, shopA, 1, 6000);

  await new Promise((resolve) => server.close(resolve));
  await MigrationRecord.create({ _id: DONE, appliedAt: new Date() });
  console.log('The demo data is ready.');
}
