import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { removeUnusedUploads } from '../src/modules/uploads/upload.service';
import { User } from '../src/modules/users/user.model';
import { newPhone, startApi, stopApi, type TestApi } from './helpers';
import {
  as,
  attach,
  branch,
  business,
  completeSupplier,
  decide,
  JPEG,
  type Person,
  person,
  send,
  type TestSupplier,
  upload,
} from './supplier-helpers';

let api: TestApi;
let admin: Person;
beforeAll(async () => {
  api = await startApi();
  admin = await person(api, 'admin');
});
afterAll(stopApi);

describe('registration', () => {
  it('saves a draft, says what is missing, then accepts it', async () => {
    const owner = await person(api);
    const created = await as(api, owner, 'post', '/supplier/profile', business());
    expect([created.status, created.body.status]).toEqual([201, 'DRAFT']);
    const early = await as(api, owner, 'post', '/supplier/submit');
    expect(early.body.code).toBe('CHECKS_INCOMPLETE');
    expect(early.body.details.missing).toEqual(['TRADE_LICENCE', 'TIN_CERTIFICATE', 'BRANCH']);
    await attach(api, owner, 'TRADE_LICENCE');
    await attach(api, owner, 'TIN_CERTIFICATE');
    await as(api, owner, 'post', '/supplier/locations', branch());
    const submitted = await as(api, owner, 'post', '/supplier/submit');
    expect([submitted.status, submitted.body.status]).toEqual([200, 'SUBMITTED']);
    expect((await as(api, owner, 'post', '/supplier/submit')).body.code).toBe('INVALID_STATUS');
  });

  it('gives one person one business, even when the button is pressed twice', async () => {
    const owner = await person(api);
    const answers = await Promise.all(
      [1, 2, 3].map(() => as(api, owner, 'post', '/supplier/profile', business())),
    );
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409, 409]);
    expect((await User.findById(owner.id))?.roles).toHaveLength(2);
  });

  it('refuses staff accounts and an expired licence', async () => {
    expect((await as(api, admin, 'post', '/supplier/profile', business())).status).toBe(403);
    const licence = { number: 'TL-1', categories: ['Cement'], expiresAt: '2020-01-01' };
    const { owner } = await completeSupplier(api, { licence });
    const response = await as(api, owner, 'post', '/supplier/submit');
    expect(response.body.details.missing).toEqual(['LICENCE_EXPIRED']);
  });

  it('lets one of two businesses with the same TIN through', async () => {
    const [a, b] = [
      await completeSupplier(api, { tin: '9999999991' }),
      await completeSupplier(api, { tin: '9999999991' }),
    ];
    const answers = await Promise.all([a, b].map(({ owner }) => as(api, owner, 'post', '/supplier/submit')));
    expect(answers.map((answer) => answer.body.code ?? 'OK').sort()).toEqual(['OK', 'TIN_TAKEN']);
    const third = await person(api);
    const late = await as(api, third, 'post', '/supplier/profile', business({ tin: '9999999991' }));
    expect(late.body.code).toBe('TIN_TAKEN');
  });

  it.each([
    ['swapped coordinates', { pin: { lat: 38.76, lng: 9.01 } }],
    ['closing before opening', { hours: [{ weekday: 1, from: 1080, to: 480 }] }],
    [
      'overlapping hours',
      {
        hours: [
          { weekday: 1, from: 480, to: 720 },
          { weekday: 1, from: 700, to: 900 },
        ],
      },
    ],
    ['delivery without a vehicle class', { feeClasses: [] }],
    ['delivery to nowhere', { maxKm: 0 }],
    ['an unknown field', { visible: true }],
  ])('refuses a branch with %s', async (_name, change) => {
    const { owner } = await shared();
    const response = await as(api, owner, 'post', '/supplier/locations', { ...branch(), ...change });
    expect(response.body.code).toBe('VALIDATION');
  });
});

let supplier: Promise<TestSupplier> | undefined;
/** One draft supplier for tests that do not change it. */
const shared = () => (supplier ??= completeSupplier(api));

describe('documents', () => {
  const ticketFor = async (owner: Person, contentType = 'image/jpeg', sizeBytes = JPEG.length) =>
    (await as(api, owner, 'post', '/uploads', { purpose: 'DOCUMENT', contentType, sizeBytes })).body;
  const attachUpload = (owner: Person, uploadId: string) =>
    as(api, owner, 'post', '/supplier/documents', { type: 'OTHER', uploadId });

  it('opens a document through a link that expires in five minutes', async () => {
    const { owner, documentId } = await shared();
    const link = (await as(api, owner, 'get', `/supplier/documents/${documentId}`)).body;
    const path = new URL(link.url).pathname;
    const file = await request(api.app).get(path);
    expect(Buffer.compare(file.body, JPEG)).toBe(0);
    expect(file.headers['cache-control']).toMatch(/no-store/);
    const otherEnd = path.endsWith('0') ? '1' : '0';
    expect((await request(api.app).get(`${path.slice(0, -1)}${otherEnd}`)).status).toBe(403);
    const [, body = '', signature = ''] = /([^/.]+)\.([^.]+)$/.exec(path) ?? [];
    const ticket = JSON.parse(Buffer.from(body, 'base64url').toString());
    const longer = Buffer.from(JSON.stringify({ ...ticket, expires: ticket.expires + 1 })).toString(
      'base64url',
    );
    expect((await request(api.app).get(path.replace(body, longer))).status, signature).toBe(403);
    api.advance(301);
    expect((await request(api.app).get(path)).status).toBe(403);
    expect(api.logs.join('')).not.toContain('local-files');
  });

  it('refuses a file that is not what it claims to be', async () => {
    const { owner } = await shared();
    const page = Buffer.from('<script>alert(1)</script>'.padEnd(JPEG.length));
    const ticket = await ticketFor(owner);
    expect((await send(api, ticket.url, page)).status).toBe(200);
    expect((await attachUpload(owner, ticket.uploadId)).body.code).toBe('UPLOAD_INVALID');
  });

  it('refuses another type or size than announced, and replacing a sent file', async () => {
    const { owner } = await shared();
    const ticket = await ticketFor(owner);
    expect((await send(api, ticket.url, JPEG, 'text/html')).status).toBe(422);
    expect((await send(api, ticket.url, Buffer.concat([JPEG, JPEG]))).status).toBe(422);
    expect((await send(api, ticket.url, JPEG)).status).toBe(200);
    expect((await send(api, ticket.url, JPEG)).status).toBe(422);
    const huge = { purpose: 'DOCUMENT', contentType: 'image/jpeg', sizeBytes: 10 * 1024 * 1024 + 1 };
    expect((await as(api, owner, 'post', '/uploads', huge)).status).toBe(400);
  });

  it('refuses missing, borrowed and reused uploads', async () => {
    const { owner } = await shared();
    const unsent = await ticketFor(owner);
    expect((await attachUpload(owner, unsent.uploadId)).body.code).toBe('UPLOAD_INVALID');
    const foreign = await upload(api, await person(api));
    expect((await attachUpload(owner, foreign)).body.code).toBe('UPLOAD_INVALID');
    const mine = await upload(api, owner);
    const answers = await Promise.all([attachUpload(owner, mine), attachUpload(owner, mine)]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 422]);
  });

  it('removes files that were never attached, and only those', async () => {
    const other = await completeSupplier(api);
    const forgotten = await upload(api, other.owner);
    api.advance(25 * 3600);
    expect(await removeUnusedUploads(api.deps)).toBeGreaterThan(0);
    expect((await attachUpload(other.owner, forgotten)).body.code).toBe('UPLOAD_INVALID');
    const link = await as(api, other.owner, 'get', `/supplier/documents/${other.documentId}`);
    expect((await request(api.app).get(new URL(link.body.url).pathname)).status).toBe(200);
  });
});

it('answers 404 for every record of another supplier, and leaves it unchanged (SEC-01)', async () => {
  const victim = await completeSupplier(api);
  const vehicle = { plate: 'AA 3-11111', vehicleClass: 'LIGHT', capacityKg: 3500, capacityLitres: 9000 };
  const vehicleId = (await as(api, victim.owner, 'post', '/supplier/vehicles', vehicle)).body.id;
  const invite = { phone: newPhone(), role: 'driver' };
  const memberId = (await as(api, victim.owner, 'post', '/supplier/members', invite)).body.id;
  const { owner: attacker } = await shared();
  const attempts = [
    ['get', `/supplier/documents/${victim.documentId}`, undefined],
    ['put', `/supplier/locations/${victim.locationId}`, branch({ name: 'Stolen' })],
    ['delete', `/supplier/locations/${victim.locationId}`, undefined],
    ['put', `/supplier/vehicles/${vehicleId}`, vehicle],
    ['delete', `/supplier/vehicles/${vehicleId}`, undefined],
    ['delete', `/supplier/members/${memberId}`, undefined],
    ['post', `/me/invitations/${memberId}`, { accept: true }],
  ] as const;
  for (const [method, path, body] of attempts) {
    expect((await as(api, attacker, method, path, body)).status, `${method} ${path}`).toBe(404);
  }
  const branches = (await as(api, victim.owner, 'get', '/supplier/locations')).body;
  expect(branches).toMatchObject([{ id: victim.locationId, location: { name: 'Main branch' } }]);
  expect((await as(api, victim.owner, 'get', '/supplier/vehicles')).body).toHaveLength(1);
  expect((await as(api, victim.owner, 'get', '/supplier/members')).body).toHaveLength(1);
  const customer = await person(api);
  expect((await as(api, customer, 'get', '/supplier/profile')).status).toBe(403);
});

it('treats an address that is not an ID as not found', async () => {
  const { owner } = await shared();
  expect((await as(api, owner, 'delete', '/supplier/vehicles/abc')).status).toBe(404);
});

it('knows a truck by one spelling of its plate, and lets a new owner add a sold one', async () => {
  const [seller, buyer] = [await completeSupplier(api), await completeSupplier(api)];
  const truck = (plate: string) => ({
    plate,
    vehicleClass: 'HEAVY',
    capacityKg: 20_000,
    capacityLitres: 18_000,
  });
  const added = await as(api, seller.owner, 'post', '/supplier/vehicles', truck('aa 3-22222'));
  expect(added.body.vehicle.plate).toBe('AA-3-22222');
  expect((await as(api, buyer.owner, 'post', '/supplier/vehicles', truck('AA-3 22222'))).body.code).toBe(
    'ALREADY_EXISTS',
  );
  expect((await as(api, seller.owner, 'delete', `/supplier/vehicles/${added.body.id}`)).status).toBe(204);
  expect((await as(api, buyer.owner, 'post', '/supplier/vehicles', truck('AA-3 22222'))).status).toBe(201);
});

it('locks everything a reviewer looks at while the review is running', async () => {
  const { owner, id, locationId, profile } = await completeSupplier(api);
  await as(api, owner, 'post', '/supplier/submit');
  const edits = [
    () => as(api, owner, 'put', '/supplier/profile', { ...profile, legalName: 'Other name' }),
    () =>
      as(api, owner, 'put', `/supplier/locations/${locationId}`, branch({ pin: { lat: 9.2, lng: 38.9 } })),
    () => as(api, owner, 'post', '/supplier/locations', branch()),
    () => as(api, owner, 'delete', `/supplier/locations/${locationId}`),
    async () =>
      as(api, owner, 'post', '/supplier/documents', { type: 'OTHER', uploadId: await upload(api, owner) }),
  ];
  expect((await decide(api, admin, id, { decision: 'START_REVIEW' })).status).toBe(200);
  for (const edit of edits) expect((await edit()).body.code).toBe('INVALID_STATUS');
});
