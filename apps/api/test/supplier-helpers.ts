import type { DocumentType, LocationInput, Role, SupplierInput, UploadTicket } from '@hm/shared';
import request, { type Response } from 'supertest';
import { expect } from 'vitest';
import { startSession } from '../src/modules/auth/session.service';
import { User } from '../src/modules/users/user.model';
import { newPhone, type TestApi } from './helpers';

/** Made-up test data. No real business is described here. */
let tin = 1_000_000_000;
export const newTin = () => String(tin++);

export const business = (change: Partial<SupplierInput> = {}): SupplierInput => ({
  legalName: 'Test Trading PLC',
  tradeName: 'Test Materials',
  tin: newTin(),
  vatRegistered: true,
  licence: { number: 'TL-1', categories: ['Building materials'], expiresAt: '2030-01-01' },
  ...change,
});
export const branch = (change: Partial<LocationInput> = {}): LocationInput => ({
  name: 'Main branch',
  phone: '+251911000000',
  address: { city: 'Addis Ababa', landmark: 'Next to the test square' },
  pin: { lat: 9.01, lng: 38.76 },
  hours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 480, to: 1080 })),
  deliveryEnabled: true,
  maxKm: 40,
  feeClasses: [
    {
      vehicleClass: 'LIGHT',
      base: 80_000,
      perKm: 6_000,
      unloading: 0,
      capacityKg: 3500,
      capacityLitres: 12_000,
    },
  ],
  ...change,
});
export const allChecks = {
  licenceValid: true,
  tinValid: true,
  categoryMatches: true,
  phoneConfirmed: true,
  locationConfirmed: true,
  evidence: 'Visited the shop',
};

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]);

export interface Person {
  id: string;
  phone: string;
  /** The role chosen in the app. Without it the API takes the first one that fits. */
  acting?: Role;
  /** Always a fresh token, because tests move the clock. */
  token(): Promise<string>;
}

export async function person(api: TestApi, role: Role = 'customer'): Promise<Person> {
  const phone = newPhone();
  const user = await User.create({ phone, name: 'Test Person', language: 'en', roles: [{ role }] });
  const kind = role === 'admin' || role === 'support' ? 'STAFF' : 'USER';
  return { id: user.id, phone, token: async () => (await startSession(api.deps, user, kind)).accessToken };
}

type Method = 'get' | 'post' | 'put' | 'delete';
export async function as(
  api: TestApi,
  who: Person,
  method: Method,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return api.call(method, path, {
    token: await who.token(),
    headers: { ...(who.acting ? { 'X-Active-Role': who.acting } : {}), ...headers },
    ...(body === undefined ? {} : { body }),
  });
}

/** Sends the bytes to the link, as the phone does. */
export function send(api: TestApi, url: string, content: Buffer, type = 'image/jpeg') {
  return request(api.app).put(new URL(url).pathname).set('Content-Type', type).send(content);
}

export async function upload(api: TestApi, who: Person, content = JPEG): Promise<string> {
  const body = { purpose: 'DOCUMENT', contentType: 'image/jpeg', sizeBytes: content.length };
  const ticket = (await as(api, who, 'post', '/uploads', body)).body as UploadTicket;
  expect((await send(api, ticket.url, content)).status).toBe(200);
  return ticket.uploadId;
}

export async function attach(api: TestApi, who: Person, type: DocumentType): Promise<string> {
  const response = await as(api, who, 'post', '/supplier/documents', {
    type,
    uploadId: await upload(api, who),
  });
  expect(response.status).toBe(201);
  return response.body.id;
}

export interface TestSupplier {
  owner: Person;
  id: string;
  locationId: string;
  documentId: string;
  profile: SupplierInput;
}

export async function completeSupplier(api: TestApi, change?: Partial<SupplierInput>): Promise<TestSupplier> {
  const owner = await person(api);
  const profile = business(change);
  const created = await as(api, owner, 'post', '/supplier/profile', profile);
  expect(created.status).toBe(201);
  owner.acting = 'supplier_owner';
  const documentId = await attach(api, owner, 'TRADE_LICENCE');
  await attach(api, owner, 'TIN_CERTIFICATE');
  const location = await as(api, owner, 'post', '/supplier/locations', branch());
  return { owner, id: created.body.id, locationId: location.body.id, documentId, profile };
}

export const decide = (api: TestApi, admin: Person, id: string, body: object) =>
  as(api, admin, 'post', `/admin/suppliers/${id}/decision`, body);

export async function approvedSupplier(api: TestApi, admin: Person, change?: Partial<SupplierInput>) {
  const supplier = await completeSupplier(api, change);
  expect((await as(api, supplier.owner, 'post', '/supplier/submit')).status).toBe(200);
  expect((await decide(api, admin, supplier.id, { decision: 'START_REVIEW' })).status).toBe(200);
  const approved = await decide(api, admin, supplier.id, { decision: 'APPROVE', checks: allChecks });
  expect(approved.body.status).toBe('APPROVED');
  return supplier;
}

/** What a customer gets: the number of visible branches, or 0 when the supplier does not exist for them. */
export async function visibleBranches(api: TestApi, id: string): Promise<number> {
  const response = await api.call('get', `/suppliers/${id}`);
  return response.status === 200 ? response.body.locations.length : 0;
}
