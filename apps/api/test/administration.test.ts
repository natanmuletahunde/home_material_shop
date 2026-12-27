import { addisDay } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { claimJob, runDueJobs } from '../src/jobs/runner';
import { Notification } from '../src/modules/notifications/notification.model';
import { sendDueMessages } from '../src/modules/notifications/notification.service';
import { createLogger } from '../src/platform/logger';
import { startApi, stopApi, type TestApi } from './helpers';
import { approvedSupplier, as, completeSupplier, type Person, person } from './supplier-helpers';

let api: TestApi;
let admin: Person;
beforeAll(async () => {
  api = await startApi();
  admin = await person(api, 'admin');
});
afterAll(stopApi);

const messagesTo = (phone: string) => api.sms.messages.filter((message) => message.phone === phone);

describe('administration', () => {
  it('records every opened document, and hides documents from support staff', async () => {
    const { id, documentId } = await completeSupplier(api);
    const support = await person(api, 'support');
    const path = `/admin/suppliers/${id}/documents/${documentId}`;
    expect((await as(api, support, 'get', path)).status).toBe(403);
    const file = (await as(api, support, 'get', `/admin/suppliers/${id}`)).body;
    expect(file.supplier.documents).toEqual([]);
    expect(file.ownerPhone).toMatch(/••/);
    expect(
      (await as(api, support, 'post', `/admin/suppliers/${id}/decision`, { decision: 'START_REVIEW' }))
        .status,
    ).toBe(403);
    expect((await as(api, admin, 'get', path)).body.url).toMatch(/^http/);
    const log = await as(api, admin, 'get', `/admin/audit-logs?targetType=supplier&targetId=${id}`);
    expect(log.body.items[0]).toMatchObject({
      action: 'DOCUMENT_OPENED',
      actorId: admin.id,
      after: { documentId },
    });
    expect(log.body.items[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('searches and pages through suppliers without gaps or repeats', async () => {
    const made: string[] = [];
    for (let i = 0; i < 5; i++) made.push((await completeSupplier(api, { tradeName: `Paging (${i})` })).id);
    const seen: string[] = [];
    let cursor = '';
    do {
      const { body } = await as(
        api,
        admin,
        'get',
        `/admin/suppliers?q=paging%20(&limit=2${cursor && `&cursor=${cursor}`}`,
      );
      seen.push(...body.items.map((item: { id: string }) => item.id));
      cursor = body.nextCursor ?? '';
    } while (cursor);
    expect(seen).toEqual(made.reverse());
    expect((await as(api, admin, 'get', '/admin/suppliers?cursor=x')).status).toBe(400);
  });

  it('filters the audit log by day in Addis Ababa time', async () => {
    const today = addisDay(api.deps.now());
    await completeSupplier(api);
    const on = async (from: string, to: string) =>
      (
        await as(
          api,
          admin,
          'get',
          `/admin/audit-logs?actorId=&from=${from}&to=${to}`.replace('actorId=&', ''),
        )
      ).body.items.length;
    expect(await on(today, today)).toBeGreaterThan(0);
    expect(await on('2020-01-01', '2020-01-02')).toBe(0);
  });
});

describe('messages and jobs', () => {
  it('sends each message once with two workers, and tries again after a failure', async () => {
    await sendDueMessages(api.deps);
    const { owner } = await approvedSupplier(api, admin);
    const broken = { ...api.deps, sms: { send: () => Promise.reject(new Error('provider down')) } };
    expect(await sendDueMessages(broken)).toEqual({ sent: 0, failed: 1 });
    expect(await sendDueMessages(api.deps)).toEqual({ sent: 0, failed: 0 });
    api.advance(121);
    await Promise.all([sendDueMessages(api.deps), sendDueMessages(api.deps)]);
    expect(messagesTo(owner.phone)).toHaveLength(1);
  });

  it('gives up after five failures and keeps the record', async () => {
    const { owner } = await approvedSupplier(api, admin);
    const broken = { ...api.deps, sms: { send: () => Promise.reject(new Error('provider down')) } };
    for (let i = 0; i < 6; i++) {
      await sendDueMessages(broken);
      api.advance(3600);
    }
    expect(await Notification.findOne({ userId: owner.id })).toMatchObject({ status: 'FAILED', attempts: 5 });
  });

  it('runs a job in one worker per interval, and continues after a failing job', async () => {
    const now = new Date();
    const claims = await Promise.all(
      Array.from({ length: 8 }, () => claimJob({ name: 'race', everySeconds: 60 }, now)),
    );
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await claimJob({ name: 'race', everySeconds: 60 }, new Date(now.getTime() + 60_000))).toBe(true);
    let ran = false;
    const jobs = [
      { name: 'fails', everySeconds: 60, run: () => Promise.reject(new Error('broken')) },
      {
        name: 'works',
        everySeconds: 60,
        run: async () => {
          ran = true;
        },
      },
    ];
    await runDueJobs(jobs, api.deps, createLogger('silent'));
    expect(ran).toBe(true);
  });
});
