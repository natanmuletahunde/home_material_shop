import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPORTS } from '@hm/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { loadConfig } from '../src/config';
import { keepDemoPrices } from '../src/jobs/demo';
import { remindPrices, removeOldDistances } from '../src/jobs/reminders';
import { createStaffAccount } from '../src/modules/auth/staff.service';
import { Notification, PushToken } from '../src/modules/notifications/notification.model';
import { sendDueMessages } from '../src/modules/notifications/notification.service';
import { Offer } from '../src/modules/offers/offer.models';
import { SupplierOrder } from '../src/modules/orders/order.models';
import { googleRoadDistance } from '../src/platform/distance';
import { createLogger } from '../src/platform/logger';
import { ExpoPushSender } from '../src/platform/push';
import { DatabaseFileStorage } from '../src/platform/storage';
import { makeCategory, makeItem, openShop, type Shop, terms } from './catalogue-helpers';
import { newPhone, startApi, stopApi, type TestApi, testEnv } from './helpers';
import { act, address, buy, finish, group, read, toMondayMorning } from './order-helpers';
import { as, person } from './supplier-helpers';

let api: TestApi;
let shop: Shop;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
  shop = await openShop(api);
});
afterAll(stopApi);

describe('people', () => {
  it('can be found, blocked and released by an administrator', async () => {
    const who = await person(api);
    const found = await as(api, shop.admin, 'get', `/admin/users?q=${who.phone.slice(-8)}`);
    expect(found.body.items.map((user: { id: string }) => user.id)).toEqual([who.id]);
    const token = await who.token();
    const set = async (id: string, status: string) =>
      api.call('patch', `/admin/users/${id}`, {
        token: await shop.admin.token(),
        body: { status, reason: 'Test' },
      });
    expect((await set(who.id, 'BLOCKED')).body.status).toBe('BLOCKED');
    expect((await api.call('get', '/me', { token })).status).toBe(401);
    expect((await set(who.id, 'ACTIVE')).body.status).toBe('ACTIVE');
    expect((await set(shop.admin.id, 'BLOCKED')).status).toBe(400);
  });

  it('become staff with a password that is shown once', async () => {
    const input = { phone: newPhone(), name: 'New Agent', role: 'support' };
    const created = await as(api, shop.admin, 'post', '/admin/staff', input);
    expect([created.status, created.body.password.length]).toEqual([201, 20]);
    expect(created.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
    expect((await as(api, shop.admin, 'post', '/admin/staff', input)).status).toBe(409);
    expect((await as(api, await person(api, 'support'), 'post', '/admin/staff', input)).status).toBe(403);
  });
});

describe('settings', () => {
  it('change the rules at once and are written down', async () => {
    const list = (await as(api, shop.admin, 'get', '/admin/settings')).body;
    expect(list.find((item: { key: string }) => item.key === 'cashLimit').value).toBe(3_000_000);
    const set = (value: number, key = 'supplierAnswerMinutes') =>
      as(api, shop.admin, 'put', `/admin/settings/${key}`, { value, reason: 'Test' });
    expect((await set(90)).body).toMatchObject({ value: 90, defaultValue: 30 });
    const { part } = await buy(api, shop, { qty: 5000 });
    expect(Date.parse(part.respondBy ?? '') - api.deps.now().getTime()).toBeGreaterThan(80 * 60_000);
    await set(30);
    expect((await set(1, 'nonsense')).status).toBe(404);
    const log = await as(api, shop.admin, 'get', '/admin/audit-logs?targetId=supplierAnswerMinutes');
    expect(log.body.items).toHaveLength(2);
  });
});

describe('orders by phone (FR-ORD-12)', () => {
  it('need the code that the caller got by SMS', async () => {
    const agent = await person(api, 'support');
    const phone = newPhone();
    const items = [{ offerId: shop.offer.id, qty: 5000 }];
    const base = { address: address(), items, groups: [group(api, shop)] };
    const quoted = await as(api, agent, 'post', '/admin/assisted-orders/quote', base);
    expect(quoted.status, JSON.stringify(quoted.body)).toBe(200);
    expect((await as(api, agent, 'post', '/admin/assisted-orders/otp', { phone })).status).toBe(202);
    const code = api.sms.lastCode(phone);
    const key = randomUUID();
    const place = (change: object) =>
      as(
        api,
        agent,
        'post',
        '/admin/assisted-orders',
        { ...base, phone, code, ...change },
        { 'Idempotency-Key': key },
      );
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, '0');
    expect((await place({ code: wrong })).status).toBe(401);
    expect((await place({})).body.code).toBe('REGISTRATION_REQUIRED');
    const done = await place({ name: 'Phone Customer', quoteHash: quoted.body.quoteHash });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect([done.body.assisted, done.body.customerName]).toEqual([true, 'Phone Customer']);
    expect((await place({ name: 'Phone Customer' })).body.id).toBe(done.body.id);
  });
});

describe('messages', () => {
  it('reach the phone, the list in the app, and only their owner', async () => {
    const { customer, order, part } = await buy(api, shop, { qty: 5000 });
    const body = { token: `ExponentPushToken[${randomUUID()}]`, platform: 'ANDROID' };
    expect((await as(api, customer, 'put', '/me/push-token', body)).status).toBe(204);
    await act(api, shop.owner, part.id, 'accept');
    await sendDueMessages(api.deps);
    const sent = api.push.messages.filter((message) => message.token === body.token);
    expect(sent.map((message) => message.link)).toEqual([`order/${order.id}`]);
    const list = async () => (await as(api, customer, 'get', '/notifications')).body.items;
    const [message] = await list();
    expect([message.title, message.read]).toEqual(['Order accepted', false]);
    const stranger = await person(api);
    expect((await as(api, stranger, 'post', `/notifications/${message.id}/read`)).status).toBe(404);
    await as(api, customer, 'post', `/notifications/${message.id}/read`);
    expect((await list())[0].read).toBe(true);
    expect((await as(api, customer, 'post', '/notifications/read-all')).status).toBe(204);
    // A phone that no longer exists is forgotten.
    await as(api, customer, 'put', '/me/push-token', { token: 'gone-1234567890', platform: 'ANDROID' });
    await act(api, shop.owner, part.id, 'prepare');
    await act(api, shop.owner, part.id, 'ready');
    await as(api, shop.owner, 'post', `/supplier-orders/${part.id}/cancel-answer`, {
      approve: true,
      reason: 'x x',
    });
    await act(api, customer, part.id, 'cancel', { reason: 'Test' });
    await as(api, shop.owner, 'post', `/supplier-orders/${part.id}/cancel-answer`, {
      approve: true,
      reason: 'x x',
    });
    await sendDueMessages(api.deps);
    expect(await PushToken.countDocuments({ token: 'gone-1234567890' })).toBe(0);
  });

  it('never store a delivery code', async () => {
    const trip = await finish(api, shop);
    const stored = JSON.stringify(await Notification.find({ userId: trip.customer.id }).lean());
    expect(stored).not.toContain(trip.code);
    expect(stored).toContain(trip.part.number);
  });

  it('remind shops of old prices once a day, not before 8 o’clock', async () => {
    api.advance(20 * 3600);
    // 5:00 in the morning.
    expect(await remindPrices(api.deps)).toBe(0);
    api.advance(4 * 3600);
    expect(await remindPrices(api.deps)).toBe(1);
    expect(await remindPrices(api.deps)).toBe(0);
    toMondayMorning(api);
    shop = await openShop(api);
  });
});

describe('numbers', () => {
  it('shows what waits, and every report', async () => {
    const trip = await finish(api, shop);
    const board = (await as(api, shop.admin, 'get', '/admin/dashboard')).body;
    expect(board.openComplaints).toBe(0);
    // Orders carry the real time, while the clock of this test runs ahead.
    const period = 'from=2026-01-01&to=2026-12-31'.replaceAll('2026', String(new Date().getFullYear()));
    for (const name of REPORTS) {
      const { status, body } = await as(api, shop.admin, 'get', `/admin/reports/${name}?${period}`);
      expect(status, name).toBe(200);
      if (name !== 'complaints') expect(body.rows.length, name).toBeGreaterThan(0);
    }
    expect((await as(api, shop.admin, 'get', '/admin/reports/nothing')).status).toBe(404);
    expect((await as(api, shop.admin, 'get', '/admin/reports/orders?from=2020-01-01')).status).toBe(400);
    for (const groupBy of ['DAY', 'PRODUCT', 'LOCATION']) {
      const { body } = await as(api, shop.owner, 'get', `/supplier/reports/sales?groupBy=${groupBy}`);
      expect(body.rows[0].salesSantim, groupBy).toBe(trip.part.itemsTotal);
    }
  });
});

describe('outside services', () => {
  const answer = (body: unknown, ok = true) =>
    (async () => ({ ok, status: ok ? 200 : 500, json: async () => body })) as unknown as typeof fetch;
  const [a, b] = [
    { lat: 9, lng: 38.7 },
    { lat: 9.1, lng: 38.8 },
  ];

  it('may fail without stopping an order', async () => {
    expect(await googleRoadDistance('k', answer({ routes: [{ distanceMeters: 12_300 }] }))(a, b)).toBe(12.3);
    expect(await googleRoadDistance('k', answer({}, false))(a, b)).toBeNull();
    expect(await googleRoadDistance('k', answer({ routes: [] }))(a, b)).toBeNull();
    const broken = (async () => {
      throw new Error('no connection');
    }) as typeof fetch;
    expect(await googleRoadDistance('k', broken)(a, b)).toBeNull();
  });

  it('tell apart a phone that is gone and a push service that is down', async () => {
    const message = { title: 'T', text: 'X' };
    const send = (body: unknown, ok = true) => new ExpoPushSender(answer(body, ok)).send('t', message);
    expect(await send({ data: { status: 'ok' } })).toBe(true);
    expect(await send({ data: { status: 'error', details: { error: 'DeviceNotRegistered' } } })).toBe(false);
    await expect(send({}, false)).rejects.toThrow();
    await expect(send({ data: { status: 'error' } })).rejects.toThrow();
  });

  it('forgets road distances from Google after 30 days', async () => {
    const { part } = await buy(api, shop, { qty: 5000 });
    const old = new Date(api.deps.now().getTime() - 31 * 86_400_000);
    await SupplierOrder.collection.updateOne(
      { number: part.number },
      { $set: { createdAt: old, 'delivery.isEstimate': false } },
    );
    expect(await removeOldDistances(api.deps)).toBe(1);
    expect((await read(api, shop.owner, part.id)).distanceKm).toBeUndefined();
  });

  it('keeps files in the database when no file storage is set up', async () => {
    const storage = new DatabaseFileStorage('http://x', 's'.repeat(32), api.deps.now);
    await (storage as unknown as { save(key: string, body: Buffer): Promise<void> }).save(
      'a/b',
      Buffer.from('%PDF-1'),
    );
    const file = await storage.inspect('a/b');
    expect([file?.sizeBytes, file?.head.toString()]).toEqual([6, '%PDF-1']);
    await storage.remove('a/b');
    expect(await storage.inspect('a/b')).toBeNull();
  });
});

describe('a demonstration server', () => {
  it('accepts made-up numbers with its own code only, and never in production', async () => {
    const env = { ...testEnv, SMS_PROVIDER: 'demo', DEMO_CODE: '424242' };
    const { config } = api.deps;
    api.deps.config = loadConfig(env);
    const ask = (phone: string) => api.call('post', '/auth/otp', { body: { phone } });
    expect((await ask('+251911234567')).status).toBe(400);
    expect((await ask('+251900000055')).status).toBe(202);
    const verify = (code: string) =>
      api.call('post', '/auth/otp/verify', {
        body: { phone: '+251900000055', code, name: 'Demo Person', consentVersion: '1', device: 'Test' },
      });
    expect((await verify('424243')).status).toBe(401);
    expect((await verify('424242')).status).toBe(200);
    api.deps.config = config;
    expect(() => loadConfig({ ...env, NODE_ENV: 'production', STORAGE_PROVIDER: 'database' })).toThrow(
      /demo sender/,
    );
    expect(() => loadConfig({ ...testEnv, DEMO_CODE: '424242' })).toThrow(/DEMO_CODE/);
  });

  it('uses the same code as second factor of staff, still with the password', async () => {
    const { config } = api.deps;
    const phone = '+251900000056';
    const password = 'a long demo password';
    await createStaffAccount(config, { phone, password, name: 'Demo Admin', role: 'admin' });
    const login = (body: object) =>
      api.call('post', '/auth/admin/login', { body: { phone, password, totp: '424242', ...body } });
    expect((await login({})).status).toBe(401);
    api.deps.config = loadConfig({
      ...testEnv,
      SMS_PROVIDER: 'demo',
      DEMO_CODE: '424242',
      PUBLIC_URL: 'https://demo.example',
    });
    expect((await login({ totp: '424243' })).status).toBe(401);
    expect((await login({ password: 'another long password' })).status).toBe(401);
    const response = await login({});
    api.deps.config = config;
    expect(response.status).toBe(200);
    // Behind https, the login never travels over an open connection.
    for (const cookie of response.get('Set-Cookie') ?? []) expect(cookie).toContain('Secure');
  });

  it('keeps the made-up prices valid, but touches no price anywhere else', async () => {
    const { config } = api.deps;
    const product = await makeItem(api, shop.admin, await makeCategory(api, shop.admin));
    const offer = await as(api, shop.owner, 'post', '/supplier/offers', terms(product, shop.locationId));
    expect(offer.status).toBe(201);
    const validUntil = async () => (await Offer.findById(offer.body.id))?.priceValidUntil.getTime() ?? 0;
    const before = await validUntil();
    api.advance(3600);
    expect(await keepDemoPrices(api.deps)).toBe(0);
    expect(await validUntil()).toBe(before);
    api.deps.config = loadConfig({ ...testEnv, SMS_PROVIDER: 'demo', DEMO_CODE: '424242' });
    expect(await keepDemoPrices(api.deps)).toBeGreaterThan(0);
    api.deps.config = config;
    expect(await validUntil()).toBeGreaterThan(before);
  });
});

describe('the websites', () => {
  it('are delivered next to the API, without hiding its answers', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'hm-web-'));
    for (const name of ['app', 'admin']) {
      mkdirSync(path.join(folder, name));
      writeFileSync(path.join(folder, name, 'index.html'), `<p>${name}</p>`);
      writeFileSync(path.join(folder, name, 'main-0a1b2c3d.js'), 'run()');
    }
    writeFileSync(path.join(folder, 'secret.txt'), 'secret');
    const config = loadConfig({ ...testEnv, WEB_FOLDER: folder });
    const app = createApp({ ...api.deps, config }, createLogger('silent'));
    const open = (address: string, accept = 'text/html') => request(app).get(address).set('Accept', accept);
    expect((await open('/')).text).toContain('app');
    expect((await open('/orders/1')).text).toContain('app');
    expect((await open('/admin')).text).toContain('admin');
    expect((await open('/admin/suppliers/1')).text).toContain('admin');
    const file = await open('/admin/main-0a1b2c3d.js');
    expect(file.headers['cache-control']).toContain('immutable');
    expect(file.headers['content-security-policy']).toContain("script-src 'self'");
    expect((await open('/missing.js')).status).toBe(404);
    expect((await open('/api/v1/nothing')).body.code).toBe('NOT_FOUND');
    for (const address of ['/..%2fsecret.txt', '/admin/..%2f..%2fsecret.txt', '/%2e%2e/secret.txt']) {
      expect((await open(address)).text).not.toContain('secret');
    }
    rmSync(folder, { recursive: true });
  });
});
