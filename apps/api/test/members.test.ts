import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPhone, startApi, stopApi, type TestApi } from './helpers';
import { as, branch, completeSupplier, person, type TestSupplier } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(stopApi);

let supplier: Promise<TestSupplier> | undefined;
/** One draft supplier for tests that do not change it. */
const shared = () => (supplier ??= completeSupplier(api));

describe('staff and drivers', () => {
  it('gives the same answer for known and unknown numbers, and no name before acceptance', async () => {
    const { owner } = await completeSupplier(api);
    const known = await person(api);
    const invite = (phone: string) => as(api, owner, 'post', '/supplier/members', { phone, role: 'driver' });
    const answers = [await invite(known.phone), await invite(newPhone())];
    for (const { status, body } of answers) {
      expect([status, body.status, 'name' in body]).toEqual([201, 'INVITED', false]);
    }
    expect((await invite(known.phone)).body.code).toBe('ALREADY_EXISTS');
  });

  it('limits shop staff to their branches, and ends access at once', async () => {
    const { owner, locationId } = await completeSupplier(api);
    await as(api, owner, 'post', '/supplier/locations', branch({ name: 'Second branch' }));
    const worker = await person(api);
    const invite = { phone: worker.phone, role: 'supplier_staff', locationIds: [locationId] };
    await as(api, owner, 'post', '/supplier/members', invite);
    const [invitation] = (await as(api, worker, 'get', '/me/invitations')).body;
    expect(invitation).toMatchObject({ supplierName: 'Test Materials', role: 'supplier_staff' });
    const accepted = await as(api, worker, 'post', `/me/invitations/${invitation.id}`, { accept: true });
    expect(accepted.body.roles).toHaveLength(2);

    const headers = { 'X-Active-Role': 'supplier_staff' };
    const seen = await as(api, worker, 'get', '/supplier/locations', undefined, headers);
    expect(seen.body.map((item: { id: string }) => item.id)).toEqual([locationId]);
    for (const path of ['/supplier/profile', '/supplier/members']) {
      expect((await as(api, worker, 'get', path, undefined, headers)).status).toBe(403);
    }
    expect((await as(api, worker, 'post', '/supplier/locations', branch(), headers)).status).toBe(403);

    const [member] = (await as(api, owner, 'get', '/supplier/members')).body;
    expect(member).toMatchObject({ id: worker.id, name: 'Test Person', status: 'ACTIVE' });
    expect((await as(api, owner, 'delete', `/supplier/members/${member.id}`)).status).toBe(204);
    expect((await as(api, worker, 'get', '/supplier/locations', undefined, headers)).status).toBe(403);
  });

  it('refuses staff without a branch, or with a branch of another supplier', async () => {
    const { owner } = await shared();
    const other = await completeSupplier(api);
    const invite = (locationIds: string[]) =>
      as(api, owner, 'post', '/supplier/members', { phone: newPhone(), role: 'supplier_staff', locationIds });
    expect((await invite([])).status).toBe(400);
    expect((await invite([other.locationId])).status).toBe(400);
  });

  it('forgets a declined invitation, and refuses one that expired', async () => {
    const { owner } = await completeSupplier(api);
    const invited = await person(api);
    const invite = () =>
      as(api, owner, 'post', '/supplier/members', { phone: invited.phone, role: 'driver' });
    const answer = (id: string, accept: boolean) =>
      as(api, invited, 'post', `/me/invitations/${id}`, { accept });
    expect((await answer((await invite()).body.id, false)).body.roles).toHaveLength(1);
    const second = (await invite()).body.id;
    api.advance(15 * 24 * 3600);
    expect((await answer(second, true)).status).toBe(404);
  });

  it('cannot be used to send masses of SMS', async () => {
    const { owner } = await completeSupplier(api);
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++) {
      statuses.push(
        (await as(api, owner, 'post', '/supplier/members', { phone: newPhone(), role: 'driver' })).status,
      );
    }
    expect(statuses.filter((status) => status === 201)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });
});
