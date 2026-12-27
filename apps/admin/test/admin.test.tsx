import { addisDay } from '@hm/shared';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { axisTop, placeCircles } from '../src/pages/dashboard-charts';
import { toCsv } from '../src/pages/ReportsPage';
import { type Call, id, open, refuse, serve, staff } from './fake-server';

const user = userEvent.setup();
const press = async (name: string | RegExp) => user.click(await screen.findByRole('button', { name }));
const type = async (label: string | RegExp, text: string) => {
  const field = await screen.findByLabelText(label);
  await user.clear(field);
  await user.type(field, text);
};
const bodies = (calls: Call[], route: string) =>
  calls.filter((call) => call.route === route).map((call) => call.body);
const setCookie = (value: string) => {
  // biome-ignore lint/suspicious/noDocumentCookie: the server sets it in the same way
  document.cookie = `hm_csrf=${value}`;
};
const nothing = {
  waitingApprovals: 0,
  openComplaints: 0,
  unconfirmedPayments: 0,
  overdueRefunds: 0,
  failedDeliveries: 0,
  lateResponses: 0,
  stalePrices: 0,
};

it('logs in with password and code, and explains a refusal', async () => {
  let right = false;
  const calls = serve({
    'GET /me': () => (right ? { status: 200, data: staff() } : refuse(401, 'UNAUTHENTICATED', '')()),
    'POST /auth/admin/refresh': refuse(401, 'UNAUTHENTICATED', 'Please log in.'),
    'POST /auth/admin/login': () =>
      right ? { status: 200, data: staff() } : refuse(401, 'OTP_INVALID', 'Not correct.')(),
    'GET /admin/dashboard': { ...nothing, openComplaints: 3 },
  });
  open('/');
  await type('Mobile number', '0900000009');
  await type('Password', 'a long test password');
  await type('Code of the authenticator app', '123456');
  await press('Log in');
  expect((await screen.findByRole('alert')).textContent).toContain('Not correct.');
  right = true;
  await press('Log in');
  expect(await screen.findByText('Open complaints')).toBeTruthy();
  expect(bodies(calls, 'POST /auth/admin/login')[0]).toEqual({
    phone: '+251900000009',
    password: 'a long test password',
    totp: '123456',
  });
});

it('renews an expired login once, and repeats the request with the new key', async () => {
  setCookie('old');
  let fresh = false;
  const calls = serve({
    'GET /me': () => (fresh ? { status: 200, data: staff() } : refuse(401, 'UNAUTHENTICATED', '')()),
    'POST /auth/admin/refresh': (call: Call) => {
      expect(call.headers.get('X-CSRF-Token')).toBe('old');
      fresh = true;
      setCookie('new');
      return { status: 200, data: staff() };
    },
    'GET /admin/dashboard': nothing,
    'POST /auth/logout': () => ({ status: 204 }),
  });
  open('/');
  await press('Log out');
  expect(await screen.findByRole('heading', { name: 'Administration' })).toBeTruthy();
  expect(calls.filter((call) => call.route === 'POST /auth/admin/refresh')).toHaveLength(1);
  const logout = calls.find((call) => call.route === 'POST /auth/logout');
  expect(logout?.headers.get('X-CSRF-Token')).toBe('new');
});

it('shows support staff only what they may use', async () => {
  serve({ 'GET /me': staff('support'), 'GET /admin/dashboard': nothing });
  open('/');
  const menu = await screen.findByRole('navigation');
  expect(within(menu).getByRole('link', { name: 'Phone order' })).toBeTruthy();
  expect(within(menu).queryByRole('link', { name: 'Settings' })).toBeNull();
  expect(within(menu).queryByRole('link', { name: 'Audit log' })).toBeNull();
});

const shop = {
  supplier: {
    id: id('b'),
    status: 'UNDER_REVIEW',
    documents: [{ id: id('d'), type: 'TRADE_LICENCE', uploadedAt: '2026-12-01T08:00:00.000Z' }],
    profile: {
      legalName: 'Test Trading PLC',
      tradeName: 'Test Shop',
      tin: '0000000001',
      vatRegistered: true,
      licence: { number: 'TL-1', categories: ['Building materials'], expiresAt: '2030-01-01' },
    },
  },
  ownerName: 'Test Owner',
  ownerPhone: '+251900000002',
  locations: [],
  reviews: [],
};

it('approves a shop only after every check (VER-02)', async () => {
  const route = `POST /admin/suppliers/${id('b')}/decision`;
  const calls = serve({ 'GET /me': staff(), [`GET /admin/suppliers/${id('b')}`]: shop, [route]: {} });
  open(`/suppliers/${id('b')}`);
  const approve = await screen.findByRole<HTMLButtonElement>('button', { name: 'Approve' });
  expect(approve.disabled).toBe(true);
  for (const box of screen.getAllByRole('checkbox')) await user.click(box);
  expect(approve.disabled).toBe(true);
  await type('How was it checked?', 'Visited the shop');
  await user.click(approve);
  await waitFor(() => expect(bodies(calls, route)).toHaveLength(1));
  expect(bodies(calls, route)[0]).toEqual({
    decision: 'APPROVE',
    checks: {
      licenceValid: true,
      tinValid: true,
      categoryMatches: true,
      phoneConfirmed: true,
      locationConfirmed: true,
      evidence: 'Visited the shop',
    },
  });
});

it('needs a reason to reject a shop', async () => {
  const route = `POST /admin/suppliers/${id('b')}/decision`;
  const calls = serve({ 'GET /me': staff(), [`GET /admin/suppliers/${id('b')}`]: shop, [route]: {} });
  open(`/suppliers/${id('b')}`);
  await press('Reject');
  expect((await screen.findByRole<HTMLButtonElement>('button', { name: 'Reject' })).disabled).toBe(true);
  await type('Reason, visible to the supplier', 'The licence belongs to another business');
  await press('Reject');
  await waitFor(() =>
    expect(bodies(calls, route)).toEqual([
      { decision: 'REJECT', reason: 'The licence belongs to another business' },
    ]),
  );
});

const payment = (status: string) => ({
  id: id('4'),
  supplierOrderId: id('e'),
  payment: { amount: 2_102_000, method: 'CASH' },
  status,
  flags: [],
  recordedAt: '2026-12-01T08:00:00.000Z',
});

it('decides a payment in doubt', async () => {
  const route = `POST /admin/payments/${id('4')}/decision`;
  const calls = serve({
    'GET /me': staff(),
    'GET /admin/payments': { items: [payment('DISPUTED')] },
    [route]: {},
  });
  open('/payments');
  expect(await screen.findByText('ETB 21,020.00')).toBeTruthy();
  await press('It was not paid');
  await type('How do you know?', 'The bank has no such transfer');
  await press('It was not paid');
  await waitFor(() =>
    expect(bodies(calls, route)).toEqual([{ decision: 'VOID', reason: 'The bank has no such transfer' }]),
  );
});

it('ends a complaint with a partial refund of a confirmed payment', async () => {
  const route = `POST /complaints/${id('c')}/decision`;
  const calls = serve({
    'GET /me': staff('support'),
    [`GET /complaints/${id('c')}`]: {
      id: id('c'),
      complaint: { supplierOrderId: id('e'), type: 'SHORTAGE', text: 'Two bags are missing' },
      status: 'UNDER_REVIEW',
      messages: [{ role: 'customer', text: 'Two bags are missing', at: '2026-12-01T08:00:00.000Z' }],
      orderNumber: 'HM-1',
      supplierName: 'Test Shop',
      createdAt: '2026-12-01T08:00:00.000Z',
    },
    [`GET /supplier-orders/${id('e')}/payments`]: [payment('CONFIRMED')],
    [route]: {},
  });
  open(`/complaints/${id('c')}`);
  await user.selectOptions(await screen.findByLabelText('What happens'), 'PARTIAL_REFUND');
  await screen.findByRole('option', { name: /21,020/ });
  await user.selectOptions(screen.getByLabelText('Which payment is paid back'), id('4'));
  await type('Amount to pay back (birr)', '1,980.50');
  await type('Reason, visible to both sides', 'The photo shows it');
  await press('Decide');
  await waitFor(() =>
    expect(bodies(calls, route)).toEqual([
      {
        outcome: 'PARTIAL_REFUND',
        reason: 'The photo shows it',
        refundPaymentId: id('4'),
        refundAmount: 198_050,
      },
    ]),
  );
});

it('writes a report for Excel without letting a text run as a formula', () => {
  const rows = [
    { supplier: '=1+1', orders: 2, valueSantim: 150_050 },
    { supplier: 'A, "B"', orders: -1 },
  ];
  expect(toCsv(rows as never, ['supplier', 'orders', 'valueSantim'])).toBe(
    'Supplier,Orders,Value (birr)\r\n\'=1+1,2,1500.5\r\n"A, ""B""",-1,',
  );
});

it('shows real totals on the dashboard and compares them with the time before', async () => {
  const totals = (orders: number, completed: number, cancelled: number, valueSantim: number) => ({
    from: '',
    to: '',
    rows: orders ? [{ day: '2026-12-27', orders, completed, cancelled, assisted: 1, valueSantim }] : [],
  });
  const today = addisDay(new Date());
  serve({
    'GET /me': staff(),
    'GET /admin/dashboard': { ...nothing, openComplaints: 2, failedDeliveries: 1 },
    'GET /admin/reports/orders': ({ url }: Call) => ({
      status: 200,
      data: url.searchParams.get('to') === today ? totals(8, 4, 1, 800_000) : totals(4, 1, 0, 1_600_000),
    }),
    'GET /admin/reports/acceptance': {
      rows: [
        { supplier: 'Test Shop A', orders: 2 },
        { supplier: 'Test Shop B', orders: 6 },
      ],
    },
    'GET /admin/orders': { items: [] },
    'GET /admin/audit-logs': { items: [] },
  });
  open('/');
  const stat = async (name: string) => (await screen.findByRole('region', { name })).textContent;
  expect(await stat('Orders')).toContain('8↗ +100%');
  expect(await stat('Value of orders')).toContain('ETB 8,000.00↘ -50%');
  expect(await stat('Completed')).toContain('50%↗ +25 points');
  expect(await stat('Needs attention')).toContain('3');
  expect(await screen.findByText('Test Shop B received the most orders: 6 of 8.')).toBeTruthy();
  expect(await screen.findByRole('img', { name: 'Completed: 4, Still open: 3, Cancelled: 1' })).toBeTruthy();
});

it('draws circles that touch without overlapping, with areas that follow the numbers', () => {
  const circles = placeCircles([
    { name: 'a', value: 9, color: '' },
    { name: 'b', value: 0, color: '' },
    { name: 'c', value: 4, color: '' },
    { name: 'd', value: 1, color: '' },
  ]);
  expect(circles.map(({ r }) => Math.round((r / (circles[0]?.r ?? 1)) * 6))).toEqual([6, 4, 2]);
  for (const one of circles) {
    for (const other of circles) {
      if (one === other) continue;
      expect(Math.hypot(one.x - other.x, one.y - other.y)).toBeCloseTo(one.r + other.r, 5);
    }
  }
  expect([axisTop(0), axisTop(3), axisTop(6), axisTop(21), axisTop(900)]).toEqual([4, 4, 8, 40, 2000]);
});

it('asks for the price of a phone order in the unit that is shown', async () => {
  const product = { id: id('b'), name: { en: 'Test cement', am: 'Test' }, unit: 'QUINTAL' };
  const calls = serve({
    'GET /me': staff('support'),
    'GET /products': { items: [product] },
    [`GET /products/${product.id}/offers`]: { items: [] },
  });
  open('/phone-order');
  await type('Search an item', 'cement');
  await press('Test cement');
  await screen.findByLabelText(/^Quantity \(.+\)$/);
  await waitFor(() => {
    const asked = calls.filter(({ route }) => route.endsWith('/offers')).at(-1);
    expect(asked?.url.searchParams.get('unit')).toBe('QUINTAL');
    expect(asked?.url.searchParams.get('qty')).toBe('10000');
  });
});
