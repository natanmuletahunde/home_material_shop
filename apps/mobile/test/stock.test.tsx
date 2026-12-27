import type { StockChangeView } from '@hm/shared';
import { screen, waitFor } from '@testing-library/react-native';
import { newKey } from '../src/api/queries';
import { en, freshInstall, press, tab } from './app-driver';
import type { Call } from './fake-api';
import { basics, inHours, offer, openPrices, page } from './price-data';
import { bodies, id, row, serve, type } from './supplier-data';

freshInstall();

const ADJUST = `post /supplier/inventory/${offer.id}/adjustments`;
const HISTORY = `get /supplier/inventory/${offer.id}/history`;
const QTY = en['stock.qty'].replace('{{unit}}', en['unit.QUINTAL']);
const change = (letter: string, more: Partial<StockChangeView>): StockChangeView => ({
  id: id(letter),
  type: 'ADJUST',
  onHandDelta: 0,
  reservedDelta: 0,
  at: '2026-12-27T08:00:00Z',
  ...more,
});

async function openStock() {
  await openPrices();
  await press(row('Test cement 42.5'));
  await press(row(en['stock.title']));
}

it('shows the counts and the history with who and why', async () => {
  serve({
    ...basics,
    [HISTORY]: page([
      change('3', { onHandDelta: -2500, reason: 'Two broken bags', byName: 'Test Worker' }),
      change('2', { type: 'RESERVE', reservedDelta: 20_000 }),
      change('1', { type: 'OPENING', onHandDelta: 102_500 }),
    ]),
  });
  await openStock();
  for (const text of ['100 quintal', '20 quintal', '80 quintal', '−2.5', '+20', '+102.5']) {
    expect(await screen.findByText(text)).toBeOnTheScreen();
  }
  expect(screen.getByText('Two broken bags')).toBeOnTheScreen();
  expect(screen.getByText(/^Test Worker · /)).toBeOnTheScreen();
  expect(screen.getByText(en['stock.type.RESERVE'])).toBeOnTheScreen();
});

it('sends a change again with the same key after a lost answer, and a new key after success', async () => {
  let offline = true;
  const calls = serve({
    ...basics,
    [HISTORY]: page([]),
    [ADJUST]: () => (offline ? 'offline' : { status: 200, data: {} }),
  });
  await openStock();
  await press(en['stock.OUT'], 'radio');
  await type(QTY, '2.5');
  await press(en['stock.save']);
  // The reason is missing.
  expect(await screen.findByText(en['form.check'])).toBeOnTheScreen();
  expect(bodies(calls, ADJUST)).toEqual([]);
  await press(en['stock.reason.damaged'], 'radio');
  await press(en['stock.save']);
  await waitFor(() => expect(bodies(calls, ADJUST)).toHaveLength(1));
  offline = false;
  await press(en['stock.save']);
  await waitFor(() => expect(screen.getByLabelText(QTY)).toHaveProp('value', ''));
  await type(QTY, '40');
  await press(en['stock.reason.delivery'], 'radio');
  await press(en['stock.save']);
  await waitFor(() => expect(bodies(calls, ADJUST)).toHaveLength(3));

  const out = { onHandDelta: -2500, reason: en['stock.reason.damaged'] };
  expect(bodies(calls, ADJUST)).toEqual([
    out,
    out,
    { onHandDelta: 40_000, reason: en['stock.reason.delivery'] },
  ]);
  const keys = calls.filter(({ route }) => route === ADJUST).map((call) => call.header('Idempotency-Key'));
  expect(keys[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(keys[1]).toBe(keys[0]);
  expect(keys[2]).not.toBe(keys[0]);
});

it('drops a reason that does not fit the other direction', async () => {
  const calls = serve({ ...basics, [HISTORY]: page([]), [ADJUST]: {} });
  await openStock();
  await type(QTY, '5');
  await press(en['stock.reason.delivery'], 'radio');
  await press(en['stock.OUT'], 'radio');
  await press(en['stock.save']);
  expect(await screen.findByText(en['form.check'])).toBeOnTheScreen();
  expect(bodies(calls, ADJUST)).toEqual([]);
});

it('does not accept half a bar', async () => {
  const bars = { ...offer, offer: { ...offer.offer, unit: 'BAR' as const } };
  const calls = serve({
    ...basics,
    'get /supplier/offers': page([bars]),
    [`get /supplier/offers/${offer.id}`]: bars,
    [HISTORY]: page([]),
    [ADJUST]: {},
  });
  await openStock();
  const qty = en['stock.qty'].replace('{{unit}}', en['unit.BAR']);
  await type(qty, '2.5');
  await press(en['stock.reason.delivery'], 'radio');
  await press(en['stock.save']);
  expect(await screen.findByText(en['form.check'])).toBeOnTheScreen();
  expect(bodies(calls, ADJUST)).toEqual([]);
  await type(qty, '2');
  await press(en['stock.save']);
  await waitFor(() => expect(bodies(calls, ADJUST)).toHaveLength(1));
});

it('makes a different key each time', () => {
  expect(new Set(Array.from({ length: 1000 }, newKey)).size).toBe(1000);
});

it('gathers on the first tab what needs attention today', async () => {
  let done = false;
  serve({
    ...basics,
    [HISTORY]: page([]),
    'get /supplier/offers': ({ params }: Call) => {
      const old = { ...offer, validUntil: inHours(-1) };
      return { status: 200, data: page(params.state === 'EXPIRED' && !done ? [old] : []) };
    },
    'get /supplier/inventory': ({ params }: Call) => {
      const count = { onHand: 8000, reserved: 0, available: 8000, lowStock: 10_000 };
      const item = {
        offerId: offer.id,
        productName: { en: 'Test block', am: 'x' },
        unit: 'PIECE' as const,
        count,
      };
      return { status: 200, data: page(params.lowOnly === 'true' && !done ? [item] : []) };
    },
  });
  await openPrices();
  await press(tab(en['tabs.today']));
  expect(await screen.findByText(en['today.prices'])).toBeOnTheScreen();
  expect(screen.getByText(en['offer.state.EXPIRED'])).toBeOnTheScreen();
  expect(screen.getByText('Running low: 8 piece left')).toBeOnTheScreen();
  // Coming back to the tab asks again.
  await press(tab(en['tabs.prices']));
  done = true;
  await press(tab(en['tabs.today']));
  expect(await screen.findByText(en['today.good'])).toBeOnTheScreen();
});
