import { addisDay } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit.model';
import { sendDueMessages } from '../src/modules/notifications/notification.service';
import { checkLicences } from '../src/modules/suppliers/verification.service';
import { startApi, stopApi, type TestApi } from './helpers';
import {
  allChecks,
  approvedSupplier,
  as,
  branch,
  completeSupplier,
  decide,
  type Person,
  person,
  visibleBranches,
} from './supplier-helpers';

let api: TestApi;
let admin: Person;
beforeAll(async () => {
  api = await startApi();
  admin = await person(api, 'admin');
});
afterAll(stopApi);

const messagesTo = (phone: string) => api.sms.messages.filter((message) => message.phone === phone);
const inDays = (days: number) => addisDay(new Date(api.deps.now().getTime() + days * 86_400_000));
const licence = (days: number) => ({ number: 'TL-9', categories: ['Cement'], expiresAt: inDays(days) });

describe('approval (TST-12)', () => {
  it('shows a supplier to customers only from approval on', async () => {
    const { owner, id } = await completeSupplier(api);
    expect(await visibleBranches(api, id)).toBe(0);
    await as(api, owner, 'post', '/supplier/submit');
    expect(await visibleBranches(api, id)).toBe(0);
    await decide(api, admin, id, { decision: 'START_REVIEW' });
    expect(await visibleBranches(api, id)).toBe(0);
    const approved = await decide(api, admin, id, { decision: 'APPROVE', checks: allChecks });
    expect(approved.body.status).toBe('APPROVED');
    expect(await visibleBranches(api, id)).toBe(1);
    await sendDueMessages(api.deps);
    expect(messagesTo(owner.phone).map((message) => message.text)).toEqual([
      expect.stringMatching(/approved/),
    ]);
  });

  it('needs every check, evidence and a reason', async () => {
    const { owner, id } = await completeSupplier(api);
    await as(api, owner, 'post', '/supplier/submit');
    await decide(api, admin, id, { decision: 'START_REVIEW' });
    expect((await decide(api, admin, id, { decision: 'APPROVE' })).status).toBe(400);
    expect((await decide(api, admin, id, { decision: 'REJECT' })).status).toBe(400);
    const half = { ...allChecks, locationConfirmed: false };
    const refused = await decide(api, admin, id, { decision: 'APPROVE', checks: half });
    expect(refused.body.details.missing).toEqual(['CHECKS']);
    const changes = await decide(api, admin, id, { decision: 'REQUEST_CHANGES', reason: 'Photo is blurred' });
    expect(changes.body).toMatchObject({ status: 'CHANGES_NEEDED', lastReason: 'Photo is blurred' });
    expect((await as(api, owner, 'post', '/supplier/submit')).body.status).toBe('SUBMITTED');
  });

  it('allows only the steps in the design', async () => {
    const reason = 'Test reason';
    const all = [
      { decision: 'START_REVIEW' },
      { decision: 'APPROVE', checks: allChecks },
      { decision: 'REJECT', reason },
      { decision: 'REQUEST_CHANGES', reason },
      { decision: 'SUSPEND', reason },
      { decision: 'RESTORE', reason, checks: allChecks },
    ];
    const refused = async (id: string, allowed: string[]) => {
      for (const step of all.filter(({ decision }) => !allowed.includes(decision))) {
        expect((await decide(api, admin, id, step)).body.code, step.decision).toBe('INVALID_STATUS');
      }
    };
    const { owner, id } = await completeSupplier(api);
    await refused(id, []);
    await as(api, owner, 'post', '/supplier/submit');
    await refused(id, ['START_REVIEW']);
    await decide(api, admin, id, { decision: 'START_REVIEW' });
    await refused(id, ['APPROVE', 'REJECT', 'REQUEST_CHANGES']);
    await decide(api, admin, id, { decision: 'APPROVE', checks: allChecks });
    await refused(id, ['SUSPEND']);
    await decide(api, admin, id, { decision: 'SUSPEND', reason });
    await refused(id, ['RESTORE']);
  });

  it('records one decision when two administrators decide at the same moment', async () => {
    const { owner, id } = await completeSupplier(api);
    await as(api, owner, 'post', '/supplier/submit');
    await decide(api, admin, id, { decision: 'START_REVIEW' });
    const answers = await Promise.all([
      decide(api, admin, id, { decision: 'APPROVE', checks: allChecks }),
      decide(api, admin, id, { decision: 'REJECT', reason: 'Not a real shop' }),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 422]);
    const approved = answers[0]?.status === 200;
    expect(await visibleBranches(api, id)).toBe(approved ? 1 : 0);
  });

  it('never approves a pin the reviewer has not seen', async () => {
    const round = async () => {
      const { owner, id, locationId } = await completeSupplier(api);
      await as(api, owner, 'post', '/supplier/submit');
      const moved = branch({ pin: { lat: 9.3, lng: 38.5 } });
      const [review, move] = await Promise.all([
        decide(api, admin, id, { decision: 'START_REVIEW' }),
        as(api, owner, 'put', `/supplier/locations/${locationId}`, moved),
      ]);
      expect(review.status).toBe(200);
      const file = (await as(api, admin, 'get', `/admin/suppliers/${id}`)).body;
      expect(file.locations[0].location.pin.lat).toBe(move.status === 200 ? 9.3 : 9.01);
    };
    await Promise.all(Array.from({ length: 10 }, round));
  });

  it('frees the TIN of a rejected business', async () => {
    const tin = '8888888881';
    const first = await completeSupplier(api, { tin });
    await as(api, first.owner, 'post', '/supplier/submit');
    await decide(api, admin, first.id, { decision: 'START_REVIEW' });
    await decide(api, admin, first.id, { decision: 'REJECT', reason: 'Used the TIN of someone else' });
    const real = await completeSupplier(api, { tin });
    expect((await as(api, real.owner, 'post', '/supplier/submit')).status).toBe(200);
    expect((await decide(api, admin, first.id, { decision: 'START_REVIEW' })).body.code).toBe('TIN_TAKEN');
  });
});

describe('changes after approval', () => {
  it('hides a new or moved branch until its pin is confirmed', async () => {
    const { owner, id, locationId } = await approvedSupplier(api, admin);
    const added = await as(api, owner, 'post', '/supplier/locations', branch({ name: 'New branch' }));
    expect(await visibleBranches(api, id)).toBe(1);
    await as(
      api,
      owner,
      'put',
      `/supplier/locations/${locationId}`,
      branch({ pin: { lat: 9.05, lng: 38.7 } }),
    );
    expect(await visibleBranches(api, id)).toBe(0);
    const waiting = await as(api, admin, 'get', '/admin/suppliers?locationCheck=NEEDED&status=APPROVED');
    expect(waiting.body.items.map((item: { id: string }) => item.id)).toContain(id);
    const confirm = `/admin/suppliers/${id}/locations/${added.body.id}/confirm`;
    expect((await as(api, admin, 'post', confirm, { evidence: 'Dated photo' })).body.pinVerified).toBe(true);
    expect(await visibleBranches(api, id)).toBe(1);
  });

  it('keeps the confirmation when only the opening hours change', async () => {
    const { owner, id, locationId } = await approvedSupplier(api, admin);
    const hours = [{ weekday: 0, from: 540, to: 720 }];
    const changed = await as(api, owner, 'put', `/supplier/locations/${locationId}`, branch({ hours }));
    expect(changed.body.pinVerified).toBe(true);
    expect(await visibleBranches(api, id)).toBe(1);
  });

  it('checks a changed licence again, but not a changed trade name', async () => {
    const { owner, id, profile } = await approvedSupplier(api, admin);
    const save = (change: object) => as(api, owner, 'put', '/supplier/profile', { ...profile, ...change });
    expect((await save({ tradeName: 'New sign' })).body.status).toBe('APPROVED');
    expect((await save({ licence: licence(-1) })).body.code).toBe('CHECKS_INCOMPLETE');
    expect(await visibleBranches(api, id)).toBe(1);
    expect((await save({ licence: licence(400) })).body.status).toBe('SUBMITTED');
    expect(await visibleBranches(api, id)).toBe(0);
  });

  it('warns the owner about changed payment accounts, without logging the number', async () => {
    const { owner, id, profile } = await approvedSupplier(api, admin);
    const account = {
      method: 'BANK_TRANSFER',
      provider: 'Test Bank',
      accountName: 'Test',
      accountNumber: '1000222333444',
    };
    await as(api, owner, 'put', '/supplier/profile', { ...profile, paymentAccounts: [account] });
    await sendDueMessages(api.deps);
    expect(messagesTo(owner.phone).at(-1)?.text).toMatch(/payment accounts/);
    const entry = await AuditLog.findOne({ targetId: id, action: 'PAYMENT_ACCOUNTS_CHANGED' });
    expect(entry?.after).toEqual(['BANK_TRANSFER Test Bank •••444']);
  });
});

describe('suspension and licence expiry (TST-12)', () => {
  it('hides a suspended supplier at once, and restores it with a new check', async () => {
    const { owner, id } = await approvedSupplier(api, admin);
    await decide(api, admin, id, { decision: 'SUSPEND', reason: 'Refunds not paid' });
    expect(await visibleBranches(api, id)).toBe(0);
    expect((await as(api, owner, 'get', '/supplier/profile')).body.lastReason).toBe('Refunds not paid');
    expect((await decide(api, admin, id, { decision: 'RESTORE', reason: 'Paid' })).status).toBe(400);
    const restored = await decide(api, admin, id, { decision: 'RESTORE', reason: 'Paid', checks: allChecks });
    expect(restored.body.status).toBe('APPROVED');
    expect(restored.body.lastReason).toBeUndefined();
    expect(await visibleBranches(api, id)).toBe(1);
  });

  it('reminds 30, 14 and 3 days before, once each, then suspends', async () => {
    const { owner, id, profile } = await approvedSupplier(api, admin, { licence: licence(40) });
    const reminders = async () => {
      await checkLicences(api.deps);
      await checkLicences(api.deps);
      await sendDueMessages(api.deps);
      return messagesTo(owner.phone).filter((message) => /expires in/.test(message.text)).length;
    };
    const day = 86_400;
    expect(await reminders()).toBe(0);
    api.advance(10 * day);
    expect(await reminders()).toBe(1);
    api.advance(5 * day);
    expect(await reminders()).toBe(1);
    api.advance(11 * day);
    expect(await reminders()).toBe(2);
    api.advance(11 * day);
    expect(await reminders()).toBe(3);
    api.advance(3 * day);
    expect(await visibleBranches(api, id), 'valid on its last day').toBe(1);
    api.advance(day);
    expect(await visibleBranches(api, id), 'hidden even before the job runs').toBe(0);
    await Promise.all([checkLicences(api.deps), checkLicences(api.deps)]);
    const own = (await as(api, owner, 'get', '/supplier/profile')).body;
    expect(own).toMatchObject({ status: 'SUSPENDED', lastReason: expect.stringMatching(/expired/) });
    const entries = await AuditLog.find({ targetId: id, action: 'SUPPLIER_SUSPEND' });
    expect(entries.map((entry) => entry.role)).toEqual(['system']);

    const restore = { decision: 'RESTORE', reason: 'Renewed', checks: allChecks };
    expect((await decide(api, admin, id, restore)).body.details.missing).toEqual(['LICENCE_EXPIRED']);
    const renewed = await as(api, owner, 'put', '/supplier/profile', { ...profile, licence: licence(365) });
    expect(renewed.body.status).toBe('SUSPENDED');
    expect((await decide(api, admin, id, restore)).body.status).toBe('APPROVED');
    expect(await visibleBranches(api, id)).toBe(1);
  });

  it('sends one reminder, not three, to a supplier approved shortly before expiry', async () => {
    const { owner } = await approvedSupplier(api, admin, { licence: licence(2) });
    await checkLicences(api.deps);
    await sendDueMessages(api.deps);
    expect(messagesTo(owner.phone).filter((message) => /in 2 days/.test(message.text))).toHaveLength(1);
  });
});
