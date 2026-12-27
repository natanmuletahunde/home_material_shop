import { ROLES, type Role } from '@hm/shared';
import express, { type ErrorRequestHandler, Router } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ROUTES } from '../src/app';
import { loadConfig } from '../src/config';
import { Session } from '../src/modules/auth/auth.models';
import { createAuthenticate, startSession } from '../src/modules/auth/session.service';
import { Supplier } from '../src/modules/suppliers/supplier.models';
import { User } from '../src/modules/users/user.model';
import { decryptField, encryptField } from '../src/platform/crypto';
import { assertDatabaseIsSetUp, inTransaction, MODELS, setupDatabase } from '../src/platform/database';
import { AppError } from '../src/platform/errors';
import { mountRoutes, route } from '../src/platform/http';
import { MigrationRecord, runMigrations } from '../src/platform/migrations';
import { countUse } from '../src/platform/rate-limit';
import { design, newPhone, startApi, stopApi, type TestApi, testEnv } from './helpers';
import { business } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(stopApi);

const newUser = (roles: Role[]) =>
  User.create({ phone: newPhone(), name: 'Person', language: 'en', roles: roles.map((role) => ({ role })) });

describe('API design', () => {
  it.each(ROUTES.map((r) => [r.id, r] as const))('%s matches the approved design', (_id, definition) => {
    const operation = design.paths[definition.path.replace(/:(\w+)/g, '{$1}')]?.[definition.method];
    expect(operation?.operationId).toBe(definition.id);
    const access = definition.access;
    expect(operation?.['x-roles']).toEqual(typeof access === 'string' ? [access] : [...access]);
    const statuses = Object.keys(operation?.responses ?? {});
    expect(statuses.includes(String(definition.status)) || statuses.includes('204')).toBe(true);
  });

  it.each(ROUTES.filter((r) => r.access !== 'public').map((r) => [r.id, r] as const))(
    '%s refuses visitors who are not logged in',
    async (_id, definition) => {
      const response = await request(api.app)
        [definition.method](`/api/v1${definition.path}`)
        .send({ bad: 1 });
      expect([response.status, response.body.code]).toEqual([401, 'UNAUTHENTICATED']);
    },
  );
});

describe('roles', () => {
  /** A small app with one endpoint per role, using the real access code. */
  const guarded = () => {
    const app = express();
    const router = Router();
    const routes = ROLES.map((role) =>
      route({
        id: role,
        method: 'get',
        path: `/${role}`,
        access: [role],
        handle: async ({ actor }) => actor.role,
      }),
    );
    mountRoutes(router, routes, api.deps, createAuthenticate(api.deps));
    app.use(router);
    const onError: ErrorRequestHandler = (error, _req, res, _next) =>
      void res.status(error instanceof AppError ? 403 : 500).json({ code: error.code });
    return app.use(onError);
  };

  it('lets every role reach only its own endpoint', async () => {
    const app = guarded();
    for (const own of ROLES) {
      const kind = own === 'admin' || own === 'support' ? 'STAFF' : 'USER';
      const { accessToken } = await startSession(api.deps, await newUser([own]), kind);
      for (const target of ROLES) {
        const response = await request(app).get(`/${target}`).auth(accessToken, { type: 'bearer' });
        expect(response.status, `${own} calling ${target}`).toBe(own === target ? 200 : 403);
      }
    }
  });

  it('uses the chosen role and refuses one the account does not hold', async () => {
    const app = guarded();
    const { accessToken } = await startSession(api.deps, await newUser(['customer', 'driver']), 'USER');
    const as = (role: string, path: string) =>
      request(app).get(path).auth(accessToken, { type: 'bearer' }).set('X-Active-Role', role);
    expect((await as('driver', '/driver')).status).toBe(200);
    expect((await as('customer', '/driver')).status).toBe(403);
    expect((await as('admin', '/admin')).status).toBe(403);
  });

  it('gives staff powers only after a staff login', async () => {
    const user = await newUser(['customer', 'admin']);
    const { accessToken } = await startSession(api.deps, user, 'USER');
    const response = await request(guarded()).get('/admin').auth(accessToken, { type: 'bearer' });
    expect(response.status).toBe(403);
  });
});

describe('database', () => {
  it('can be set up twice without harm', async () => {
    await setupDatabase();
    expect((await User.collection.indexes()).some((index) => index.unique && index.key.phone)).toBe(true);
  });

  it('refuses to start before the database is set up', async () => {
    await expect(assertDatabaseIsSetUp()).resolves.toBeUndefined();
    await MigrationRecord.collection.drop();
    await expect(assertDatabaseIsSetUp()).rejects.toThrow(/Missing: migrations/);
    await setupDatabase();
  });

  it('runs each migration once, in order, and repeats one that failed', async () => {
    const log: string[] = [];
    let broken = true;
    const second = async () => {
      if (broken) throw new Error('broken');
      log.push('b');
    };
    const list = [
      { id: 'a', run: async () => void log.push('a') },
      { id: 'b', run: second },
    ];
    await expect(runMigrations(list)).rejects.toThrow('broken');
    broken = false;
    expect(await runMigrations(list)).toEqual(['b']);
    expect(await runMigrations(list)).toEqual([]);
    expect(log).toEqual(['a', 'b']);
  });

  it('refuses invalid records even when written without the application', async () => {
    const raw = User.collection;
    await expect(raw.insertOne({ name: 'No phone' })).rejects.toThrow(/validation/i);
    const bad = {
      phone: newPhone(),
      name: 'X Y',
      language: 'xx',
      roles: [],
      status: 'ACTIVE',
      calendar: 'ETHIOPIAN',
    };
    await expect(raw.insertOne(bad)).rejects.toThrow(/validation/i);
  });

  it.each(MODELS.map((m) => [m.modelName, m] as const))('%s refuses unknown fields', (_name, model) => {
    for (const schema of [model.schema, ...model.schema.childSchemas.map((child) => child.schema)]) {
      expect([schema.get('strict'), schema.get('strictQuery')]).toEqual(['throw', 'throw']);
    }
  });

  it('refuses unknown fields and two accounts with one number', async () => {
    const phone = newPhone();
    const person = { phone, name: 'Person', language: 'en' as const, roles: [{ role: 'customer' as const }] };
    await expect(User.create({ ...person, admin: true } as never)).rejects.toThrow(/strict/i);
    await User.create(person);
    await expect(User.create(person)).rejects.toMatchObject({ code: 11_000 });
  });

  it('undoes everything when a transaction fails', async () => {
    const user = await newUser(['customer']);
    const attempt = inTransaction(async (session) => {
      await User.updateOne({ _id: user._id }, { name: 'Half done' }, { session });
      throw new Error('stop');
    });
    await expect(attempt).rejects.toThrow('stop');
    expect((await User.findById(user._id))?.name).toBe('Person');
  });

  it('deletes expired sessions and codes by itself', async () => {
    const indexes = await Session.collection.indexes();
    expect(indexes.some((index) => index.expireAfterSeconds === 0 && index.key.expiresAt)).toBe(true);
  });
});

describe('rate limit', () => {
  it('counts exactly, even when many requests arrive together', async () => {
    const limit = { name: 'test', max: 10, windowSeconds: 3600 };
    const results = await Promise.allSettled(Array.from({ length: 30 }, () => countUse(limit, 'same', 0)));
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(10);
    await countUse(limit, 'same', 3_600_000);
    await countUse(limit, 'other', 0);
  });
});

describe('server basics', () => {
  it('reports health', async () => {
    const health = { status: 'ok', database: true, worker: false };
    expect((await api.call('get', '/health')).body).toEqual(health);
  });
  it('answers unknown addresses, broken JSON and large bodies with the standard error', async () => {
    const missing = await request(api.app).get('/api/v1/nothing');
    expect([missing.status, missing.body.code]).toEqual([404, 'NOT_FOUND']);
    expect(missing.body.requestId).toBe(missing.headers['x-request-id']);
    const post = (body: string) =>
      request(api.app).post('/api/v1/auth/otp').set('Content-Type', 'application/json').send(body);
    expect((await post('{"phone":')).status).toBe(400);
    expect((await post(JSON.stringify({ phone: 'x'.repeat(200_000) }))).status).toBe(400);
  });
  it('allows only known websites', async () => {
    const response = await request(api.app).get('/api/v1/health').set('Origin', 'https://evil.example');
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('configuration', () => {
  it('names what is missing without printing secrets', () => {
    expect(() => loadConfig({ ...testEnv, JWT_SECRET: 'short-secret' })).toThrow(/JWT_SECRET/);
    expect(() => loadConfig({ ...testEnv, JWT_SECRET: 'short-secret' })).not.toThrow(/short-secret/);
    expect(() => loadConfig({})).toThrow(/MONGODB_URI/);
    const key = Buffer.alloc(32, 7);
    const withKey = (value: string) => loadConfig({ ...testEnv, FIELD_ENCRYPTION_KEY: value });
    expect(withKey(key.toString('base64')).FIELD_ENCRYPTION_KEY).toBe(key.toString('hex'));
    expect(() => withKey(Buffer.alloc(31, 7).toString('base64'))).toThrow(/FIELD_ENCRYPTION_KEY/);
    const online = { ...testEnv, STORAGE_PROVIDER: 'database', NODE_ENV: 'production' };
    expect(() => loadConfig({ ...online, PUBLIC_URL: 'http://open.example' })).toThrow(/PUBLIC_URL/);
  });
  it('refuses the fake SMS sender in production', () => {
    expect(() => loadConfig({ ...testEnv, NODE_ENV: 'production' })).toThrow(/SMS_PROVIDER/);
  });
  it('refuses one secret used twice', () => {
    expect(() => loadConfig({ ...testEnv, OTP_PEPPER: testEnv.JWT_SECRET })).toThrow(/OTP_PEPPER/);
  });
});

it('encrypts fields so that changes are detected', () => {
  const stored = encryptField(testEnv.FIELD_ENCRYPTION_KEY, 'secret text');
  expect(stored).not.toContain('secret');
  expect(decryptField(testEnv.FIELD_ENCRYPTION_KEY, stored)).toBe('secret text');
  const data = Buffer.from(stored, 'base64');
  data[data.length - 1] = (data.at(-1) ?? 0) ^ 1;
  expect(() => decryptField(testEnv.FIELD_ENCRYPTION_KEY, data.toString('base64'))).toThrow();
});

it('repeats a transaction after a conflict, also when it saves embedded documents', async () => {
  const owner = new mongoose.Types.ObjectId();
  await Supplier.create({ ...business(), ownerUserId: owner, paymentAccounts: [] });
  let attempts = 0;
  await inTransaction(async (session) => {
    const supplier = await Supplier.findOne({ ownerUserId: owner }).session(session);
    if (!supplier) throw new Error('Supplier is missing');
    supplier.licence.number = 'TL-2';
    supplier.reviews.push({ decision: 'START_REVIEW', at: new Date() });
    await supplier.save({ session });
    attempts += 1;
    if (attempts === 1) {
      throw new mongoose.mongo.MongoServerError({
        message: 'conflict',
        code: 112,
        errorLabels: ['TransientTransactionError'],
      });
    }
  });
  const saved = await Supplier.findOne({ ownerUserId: owner });
  expect([attempts, saved?.licence.number, saved?.reviews.length]).toEqual([2, 'TL-2', 1]);
});
