import { act, screen, waitFor } from '@testing-library/react-native';
import { statusNow, useOutbox } from '../src/features/driver/outbox';
import { en, freshInstall, press } from './app-driver';
import { refuse } from './fake-api';
import { job, openAs } from './order-data';
import { page } from './price-data';
import { bodies, id, row, serve, type } from './supplier-data';

freshInstall();
const COMPLETE = `post /deliveries/${job.id}/complete`;

async function openJob(routes: Record<string, unknown>, delivery = job) {
  const calls = serve({
    'get /deliveries': page([delivery]),
    [`get /deliveries/${job.id}`]: delivery,
    ...routes,
  });
  await openAs('driver', en['tabs.jobs']);
  await press(row(job.orderNumber));
  return calls;
}
async function finish() {
  await press(en['job.finish']);
  await type(en['job.code'], '482913');
  await press(en['pay.CASH'], 'radio');
  await press(en['job.finish']);
}

it('hands over the goods with the code and the money', async () => {
  const calls = await openJob({ [COMPLETE]: {} });
  await finish();
  await waitFor(() => expect(bodies(calls, COMPLETE)).toHaveLength(1));
  expect(bodies(calls, COMPLETE)[0]).toMatchObject({
    capturedOffline: false,
    code: '482913',
    items: [{ offerId: id('d'), deliveredQty: 10_000 }],
    payments: [{ amount: 2_102_000, method: 'CASH' }],
  });
});

it('keeps a delivery without a connection and sends it once later (TST-05)', async () => {
  let online = false;
  const calls = await openJob({
    [COMPLETE]: () => (online ? { status: 200, data: {} } : 'offline'),
  });
  await finish();
  expect(await screen.findByText('Saved on this phone, not sent yet: 1')).toBeOnTheScreen();
  // The driver sees the job as done, although the server does not know it yet.
  expect(await screen.findByText(en['job.none'])).toBeOnTheScreen();
  online = true;
  await press(en['job.sendNow']);
  await waitFor(() => expect(useOutbox.getState().entries).toHaveLength(0));
  const sent = bodies(calls, COMPLETE);
  expect(new Set(sent.map((body) => body?.clientEventId)).size).toBe(1);
  expect(sent.at(-1)).toMatchObject({ capturedOffline: true, code: '482913' });
});

it('refuses a wrong code on the spot and asks for a photo after too many', async () => {
  let blocked = false;
  await openJob({ [COMPLETE]: () => refuse(422, 'CODE_INVALID', { blocked }) });
  await finish();
  expect(await screen.findByText(en['error.CODE_INVALID'])).toBeOnTheScreen();
  expect(useOutbox.getState().entries).toHaveLength(0);
  blocked = true;
  await press(en['job.finish']);
  expect(await screen.findByText(en['job.codeBlocked'])).toBeOnTheScreen();
  expect(screen.queryByLabelText(en['job.code'])).toBeNull();
});

it('shows the last list when there is no connection', async () => {
  let online = true;
  serve({ 'get /deliveries': () => (online ? { status: 200, data: page([job]) } : 'offline') });
  await openAs('driver', en['tabs.jobs']);
  await screen.findByRole('button', { name: row(job.orderNumber) });
  online = false;
  await press(/^History, tab/);
  await press(/^Jobs, tab/);
  expect(await screen.findByText(en['job.savedList'])).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: row(job.orderNumber) })).toBeOnTheScreen();
});

it('tells the driver when a saved delivery was refused later', async () => {
  let online = false;
  await openJob({ [COMPLETE]: () => (online ? refuse(422, 'INVALID_STATUS') : 'offline') });
  await finish();
  await screen.findByText('Saved on this phone, not sent yet: 1');
  online = true;
  await act(() => useOutbox.getState().flush());
  expect(await screen.findByText(/^A delivery could not be saved/)).toBeOnTheScreen();
  await press(en['job.understood']);
  await waitFor(() => expect(useOutbox.getState().entries).toHaveLength(0));
});

it('moves step by step and combines what the server and the phone know', async () => {
  const events = `post /deliveries/${job.id}/events`;
  const calls = await openJob({ [events]: {} }, { ...job, status: 'ASSIGNED' });
  expect(await screen.findByText(en['job.status.ASSIGNED'])).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: en['job.finish'] })).toBeNull();
  await press(en['job.step.LOADED']);
  await waitFor(() => expect(bodies(calls, events)[0]).toMatchObject({ status: 'LOADED' }));

  const entry = { clientEventId: 'x', deliveryId: job.id, userId: 'u', photos: [] };
  const happenedAt = new Date().toISOString();
  const left = { ...entry, kind: 'events' as const, body: { status: 'ON_THE_WAY' as const, happenedAt } };
  expect(statusNow({ id: job.id, status: 'LOADED' }, [left])).toBe('ON_THE_WAY');
  expect(statusNow({ id: job.id, status: 'ARRIVED' }, [left])).toBe('ARRIVED');
  expect(statusNow({ id: job.id, status: 'LOADED' }, [{ ...left, problem: 'INVALID_STATUS' }])).toBe(
    'LOADED',
  );
});
