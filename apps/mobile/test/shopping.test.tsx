import { screen, waitFor } from '@testing-library/react-native';
import { en, freshInstall, openAsGuest, press, tab, user } from './app-driver';
import { refuse } from './fake-api';
import { cart, comparison, openAs, order, quote, site } from './order-data';
import { cement, page, product } from './price-data';
import { bodies, id, row, serve, type } from './supplier-data';

freshInstall();

const market = {
  'get /categories': [cement],
  'get /products': page([
    {
      id: id('9'),
      name: { en: 'Test cement 42.5', am: 'የሙከራ ሲሚንቶ' },
      offerCount: 1,
      fromPrice: 198_000,
      unit: 'QUINTAL',
    },
  ]),
  [`get /products/${id('9')}`]: product('9', 'Test cement 42.5'),
  [`get /products/${id('9')}/offers`]: page([comparison]),
  'get /me/addresses': [site],
};

it('lets a guest compare prices, and asks for a login only when buying', async () => {
  const calls = serve(market);
  await openAsGuest();
  await press(tab(en['tabs.search']));
  await type(en['catalogue.search'], 'cement');
  await waitFor(() => expect(calls.at(-1)?.params.q).toBe('cement'));
  await press(row('Test cement 42.5'));
  // 19,800 birr for the goods and 1,220 for the delivery.
  expect(await screen.findByLabelText('Total with delivery: ETB 21,020.00')).toBeOnTheScreen();
  await press(en['product.add']);
  expect(await screen.findByText(en['login.title'])).toBeOnTheScreen();
  expect(calls.some((call) => call.route.startsWith('post'))).toBe(false);
});

it('puts goods in the cart and orders them with one key', async () => {
  let attempts = 0;
  const calls = serve({
    ...market,
    'get /cart': cart,
    'post /cart/items': cart,
    'post /checkout/quote': quote,
    'post /checkout': () => {
      attempts += 1;
      return attempts === 1 ? 'offline' : { status: 201, data: order() };
    },
    [`get /orders/${id('f')}`]: order(),
    [`get /supplier-orders/${id('e')}/payments`]: [],
  });
  await openAs('customer', en['tabs.search']);
  await press(row('Test cement 42.5'));
  await press(en['product.add']);
  expect(bodies(calls, 'post /cart/items')).toEqual([{ offerId: id('d'), qty: 10_000 }]);
  await press(en['product.openCart']);
  await press(en['cart.order']);
  // Once for the shop and once for the whole order.
  expect(await screen.findAllByLabelText('Total: ETB 21,020.00')).toHaveLength(2);
  await press(en['checkout.order']);
  expect(await screen.findByText(en['common.offline'])).toBeOnTheScreen();
  await press(en['checkout.order']);
  expect(await screen.findByText(en['order.next.PENDING_SUPPLIER'])).toBeOnTheScreen();
  const sent = calls.filter((call) => call.route === 'post /checkout');
  // Pressing again after a lost connection must not order twice.
  expect(new Set(sent.map((call) => call.header('Idempotency-Key'))).size).toBe(1);
  expect(sent[0]?.body).toMatchObject({
    quoteHash: quote.quoteHash,
    request: { addressId: site.id, groups: [{ method: 'DELIVERY', paymentMethod: 'CASH' }] },
  });
});

it('explains the cash limit and offers to split the payment', async () => {
  const calls = serve({
    ...market,
    'get /cart': cart,
    'post /checkout/quote': (call: { body: { groups: Array<{ paymentMethod: string }> } }) =>
      call.body.groups[0]?.paymentMethod === 'CASH'
        ? refuse(422, 'CASH_LIMIT', { locationId: id('c'), cashAllowed: 1_000_000 })
        : { status: 200, data: quote },
  });
  await openAs('customer', en['tabs.cart']);
  await press(en['cart.order']);
  await press('Pay ETB 10,000.00 in cash and the rest by transfer');
  expect(await screen.findByText('Cash: ETB 10,000.00. By transfer: ETB 11,020.00.')).toBeOnTheScreen();
  expect(bodies(calls, 'post /checkout/quote').at(-1)).toMatchObject({
    groups: [{ paymentMethod: 'BANK_TRANSFER', plannedCash: 1_000_000 }],
  });
});

it('shows a new total when a price changed, and orders only after agreeing', async () => {
  serve({
    ...market,
    'get /cart': cart,
    'post /checkout/quote': quote,
    'post /checkout': () => refuse(409, 'QUOTE_CHANGED'),
  });
  await openAs('customer', en['tabs.cart']);
  await press(en['cart.order']);
  await screen.findAllByLabelText('Total: ETB 21,020.00');
  await press(en['checkout.order']);
  expect(await screen.findByText(en['error.QUOTE_CHANGED'])).toBeOnTheScreen();
  expect(await screen.findByRole('button', { name: en['checkout.agree'] })).toBeOnTheScreen();
});

it('saves a delivery place with the typed position', async () => {
  const calls = serve({
    'get /me/addresses': [],
    'post /me/addresses': { id: id('5'), address: site.address },
  });
  await openAs('customer', en['tabs.profile']);
  await press(en['address.title']);
  await press(en['address.new']);
  await press(en['common.save']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  await type(en['address.label'], 'Test site');
  await type(en['branch.landmark'], 'Behind the test school');
  await type(en['branch.lat'], '9.03');
  await type(en['branch.lng'], '38.8');
  await press(en['common.save']);
  await waitFor(() => expect(bodies(calls, 'post /me/addresses')).toHaveLength(1));
  expect(bodies(calls, 'post /me/addresses')[0]).toEqual({
    label: 'Test site',
    city: 'Addis Ababa',
    landmark: 'Behind the test school',
    phone: '+251911234567',
    pin: { lat: 9.03, lng: 38.8 },
  });
});

describe('an order', () => {
  const open = async (change: Parameters<typeof order>[0], routes = {}) => {
    const calls = serve({
      'get /orders': page([order(change)]),
      [`get /orders/${id('f')}`]: order(change),
      [`get /supplier-orders/${id('e')}/payments`]: [],
      ...routes,
    });
    await openAs('customer', en['tabs.orders']);
    await press(row('HM-270101-00001'));
    return calls;
  };

  it('shows changed terms next to the old ones', async () => {
    const revision = {
      items: [{ offerId: id('d'), qty: 8000, unitPrice: 210_000 }],
      deliveryFee: 100_000,
      reason: 'Only 8 quintals left',
      answerBy: new Date(Date.now() + 3_600_000).toISOString(),
    };
    const answer = `post /supplier-orders/${id('e')}/revision-answer`;
    const calls = await open({ status: 'REVISED', revision }, { [answer]: {} });
    expect(await screen.findByText('Only 8 quintals left')).toBeOnTheScreen();
    expect(screen.getByText('New: 8 quintal × ETB 2,100.00')).toBeOnTheScreen();
    expect(screen.getByLabelText('New total: ETB 17,800.00')).toBeOnTheScreen();
    await press(en['revision.accept']);
    await waitFor(() => expect(bodies(calls, answer)).toEqual([{ version: 3, accept: true }]));
  });

  it('shows the code for the driver in large digits', async () => {
    await open({ status: 'IN_DELIVERY', deliveryCode: '482913', driverPhone: '+251911000111' });
    expect(await screen.findByText('482913')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: en['order.callDriver'] })).toBeOnTheScreen();
  });

  it('needs a reason to cancel', async () => {
    const cancel = `post /supplier-orders/${id('e')}/cancel`;
    const calls = await open({ status: 'ACCEPTED' }, { [cancel]: {} });
    await press(en['order.cancel']);
    await press(en['order.cancel']);
    expect(bodies(calls, cancel)).toHaveLength(0);
    await type(en['order.why'], 'Changed my plans');
    await press(en['order.cancel']);
    await waitFor(() => expect(bodies(calls, cancel)).toEqual([{ version: 3, reason: 'Changed my plans' }]));
  });

  it('records a transfer with its reference', async () => {
    const accounts = [
      {
        method: 'TELEBIRR' as const,
        provider: 'telebirr',
        accountName: 'Test PLC',
        accountNumber: '0900111',
      },
    ];
    const delivered = { status: 'DELIVERED' as const, paymentAccounts: accounts };
    const record = `post /supplier-orders/${id('e')}/payments`;
    const calls = await open(delivered, {
      [`get /supplier-orders/${id('e')}`]: order(delivered).supplierOrders[0],
      [record]: {},
    });
    await press(en['order.pay']);
    await press(en['pay.TELEBIRR'], 'radio');
    expect(await screen.findByText('0900111')).toBeOnTheScreen();
    await press(en['payments.save']);
    expect(await screen.findByText(en['error.REFERENCE_REQUIRED'])).toBeOnTheScreen();
    await type(en['payments.reference'], 'ABC123');
    await press(en['payments.save']);
    await waitFor(() =>
      expect(bodies(calls, record)).toEqual([{ amount: 2_102_000, method: 'TELEBIRR', reference: 'ABC123' }]),
    );
  });

  it('can be reviewed when it is finished', async () => {
    const send = `post /supplier-orders/${id('e')}/review`;
    const calls = await open({ status: 'COMPLETED', paid: 2_102_000 }, { [send]: {} });
    await press(en['review.write']);
    await press('Stars: 4');
    await user.type(await screen.findByLabelText(/^What was good/), 'Good');
    await press(en['review.send']);
    await waitFor(() => expect(bodies(calls, send)).toEqual([{ rating: 4, text: 'Good' }]));
  });
});
