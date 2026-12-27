import { screen, waitFor } from '@testing-library/react-native';
import { en, freshInstall, press, tab } from './app-driver';
import { type Call, refuse } from './fake-api';
import { basics, inHours, offer, openPrices, page, product, steel } from './price-data';
import { bodies, branch, draft, id, row, serve, type } from './supplier-data';

freshInstall();

const PRICE = en['offer.price'].replace('{{unit}}', en['unit.QUINTAL']);

it('shows the prices of a branch and confirms them all with one tap', async () => {
  let expired = true;
  const calls = serve({
    ...basics,
    'get /supplier/offers': () => ({
      status: 200,
      data: page([{ ...offer, validUntil: inHours(expired ? -1 : 24) }]),
    }),
    'post /supplier/offers/confirm-prices': () => {
      expired = false;
      return { status: 200, data: { confirmed: 1, validUntilEarliest: inHours(24) } };
    },
  });
  await openPrices();
  const line = await screen.findByRole('button', { name: row('Test cement 42.5') });
  expect(line).toHaveProp('accessibilityLabel', expect.stringContaining('ETB 1,980.00 per quintal'));
  expect(line).toHaveProp('accessibilityLabel', expect.stringContaining(en['offer.state.EXPIRED']));
  expect(line).toHaveProp('accessibilityLabel', expect.stringContaining('Free to sell: 80 quintal'));
  await press(en['prices.confirmAll']);
  expect(await screen.findByText('Confirmed prices: 1')).toBeOnTheScreen();
  await waitFor(() => expect(screen.queryByText(en['offer.state.EXPIRED'])).toBeNull());
  expect(bodies(calls, 'post /supplier/offers/confirm-prices')).toEqual([{ locationId: branch.id }]);
});

it('loads long lists in parts, and one branch at a time', async () => {
  const second = { ...branch, id: id('8'), location: { ...branch.location, name: 'Second branch' } };
  const named = (letter: string, name: string) => ({
    ...offer,
    id: id(letter),
    productName: { en: name, am: name },
  });
  serve({
    ...basics,
    'get /supplier/locations': [branch, second],
    'get /supplier/offers': ({ params }: Call) => {
      if (params.locationId === second.id) return { status: 200, data: page([named('5', 'Item three')]) };
      const items = params.cursor ? [named('4', 'Item two')] : [named('3', 'Item one')];
      return { status: 200, data: page(items, params.cursor ? undefined : 'next') };
    },
  });
  await openPrices();
  expect(await screen.findByText('Item one')).toBeOnTheScreen();
  await press(en['common.more']);
  expect(await screen.findByText('Item two')).toBeOnTheScreen();
  expect(screen.getByText('Item one')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: en['common.more'] })).toBeNull();
  await press('Second branch', 'radio');
  expect(await screen.findByText('Item three')).toBeOnTheScreen();
  expect(screen.queryByText('Item one')).toBeNull();
});

it('puts an item up for sale, asking only what the unit does not say', async () => {
  const bar = product('7', 'Test bar 12 mm', steel.id);
  const calls = serve({
    ...basics,
    'get /supplier/products': ({ params }: Call) => ({
      status: 200,
      data: page(params.q === 'bar 12' ? [bar] : []),
    }),
    [`get /products/${bar.id}`]: bar,
    'post /supplier/offers': { ...offer, id: id('6') },
  });
  await openPrices();
  await press(en['prices.add']);
  await type(en['catalogue.search'], 'bar 12');
  await press(row('Test bar 12 mm'));
  // One unit only and no VAT registration: nothing to choose.
  await type(en['offer.price'].replace('{{unit}}', 'bar'), '1,450.50');
  expect(screen.queryByText(en['offer.unit'])).toBeNull();
  expect(screen.queryByText(en['offer.vat'])).toBeNull();
  await press(en['offer.save']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  expect(bodies(calls, 'post /supplier/offers')).toEqual([]);
  await type(en['offer.weight'].replace('{{unit}}', 'bar'), '10.667');
  await type(en['offer.openingStock'].replace('{{unit}}', 'bar'), '200');
  await press(en['offer.save']);
  await waitFor(() => expect(bodies(calls, 'post /supplier/offers')).toHaveLength(1));
  expect(bodies(calls, 'post /supplier/offers')[0]).toEqual({
    productId: bar.id,
    locationId: branch.id,
    unit: 'BAR',
    price: 145_050,
    vatRateBp: 0,
    minQty: 1000,
    stepQty: 1000,
    weightGramsPerUnit: 10_667,
    volumeLitresPerUnit: 0,
    comparisonFactor: 10_667,
    stockMode: 'COUNTED',
    openingStock: 200_000,
    lowStock: 0,
  });
  expect(await screen.findByRole('button', { name: en['prices.confirmAll'] })).toBeOnTheScreen();
});

it('sends a new price with only what changed, and explains a refusal', async () => {
  const path = `patch /supplier/offers/${offer.id}`;
  let answers = [refuse(400, 'VALIDATION')];
  const calls = serve({
    ...basics,
    [path]: () => answers.pop() ?? { status: 200, data: offer },
  });
  await openPrices();
  await press(row('Test cement 42.5'));
  expect(await screen.findByLabelText(PRICE)).toHaveProp('value', '1980');
  await type(PRICE, '2050');
  await press(en['offer.save']);
  expect(await screen.findByText(en['error.VALIDATION'])).toBeOnTheScreen();
  answers = [];
  await press(en['offer.save']);
  await waitFor(() => expect(bodies(calls, path)).toHaveLength(2));
  expect(bodies(calls, path)[1]).toEqual({ price: 205_000, vatRateBp: 0 });
});

it('stops selling an item, and shows why an offer was hidden', async () => {
  const path = `patch /supplier/offers/${offer.id}`;
  const calls = serve({
    ...basics,
    [`get /supplier/offers/${offer.id}`]: { ...offer, hidden: true, hiddenReason: 'Wrong picture' },
    [path]: offer,
  });
  await openPrices();
  await press(row('Test cement 42.5'));
  expect(await screen.findByText('Hidden by our staff: Wrong picture')).toBeOnTheScreen();
  await press(en['offer.stop']);
  await waitFor(() => expect(bodies(calls, path)).toEqual([{ active: false }]));
});

it('lets staff work without the business record, but makes them choose the VAT', async () => {
  const item = product('7', 'Test cement 32.5');
  const calls = serve({
    ...basics,
    'get /supplier/profile': () => refuse(403, 'FORBIDDEN'),
    'get /supplier/products': ({ params }: Call) => ({ status: 200, data: page(params.mine ? [] : [item]) }),
    [`get /products/${item.id}`]: item,
    'post /supplier/offers': offer,
  });
  await openPrices('supplier_staff');
  await press(en['prices.add']);
  await press(row('Test cement 32.5'));
  await press(en['unit.BAG_50KG'], 'radio');
  await type(en['offer.price'].replace('{{unit}}', en['unit.BAG_50KG']), '990');
  await press(en['offer.save']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  await press(en['offer.vat.1500'], 'radio');
  await press(en['offer.CONFIRM_ON_ORDER'], 'radio');
  await press(en['offer.save']);
  await waitFor(() => expect(bodies(calls, 'post /supplier/offers')).toHaveLength(1));
  const sent = bodies(calls, 'post /supplier/offers')[0];
  expect(sent).toMatchObject({
    unit: 'BAG_50KG',
    vatRateBp: 1500,
    weightGramsPerUnit: 50_000,
    comparisonFactor: 500,
    stockMode: 'CONFIRM_ON_ORDER',
  });
  expect(sent).not.toHaveProperty('openingStock');
});

it('suggests a missing item and shows what became of earlier suggestions', async () => {
  const merged = { ...product('5', 'My cement'), status: 'RETIRED' as const, mergedIntoId: id('7') };
  const refused = { ...product('6', 'My soap'), status: 'RETIRED' as const, reason: 'Not a material' };
  const calls = serve({
    ...basics,
    'get /supplier/products': ({ params }: Call) => ({
      status: 200,
      data: page(params.mine ? [merged, refused] : []),
    }),
    [`get /products/${id('7')}`]: product('7', 'Standard cement'),
    'post /supplier/products/proposals': product('4', 'New'),
  });
  await openPrices();
  await press(en['prices.add']);
  expect(await screen.findByText('Not accepted – Not a material')).toBeOnTheScreen();
  await press(en['catalogue.propose']);
  await type(en['propose.nameAm'], 'አዲስ ሲሚንቶ');
  await type(`${en['propose.words']} (${en['common.optional']})`, 'one, two፣ three,');
  await press(en['propose.send']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  await press('Test cement', 'radio');
  await press(en['propose.send']);
  await waitFor(() =>
    expect(bodies(calls, 'post /supplier/products/proposals')).toEqual([
      {
        categoryId: id('1'),
        name: { en: 'አዲስ ሲሚንቶ', am: 'አዲስ ሲሚንቶ' },
        attributes: {},
        searchWords: ['one', 'two', 'three'],
      },
    ]),
  );
  await press(row('My cement'));
  expect(await screen.findByText('Standard cement')).toBeOnTheScreen();
});

it('sends an owner without a branch to add one first', async () => {
  serve({ ...basics, 'get /supplier/profile': draft, 'get /supplier/locations': [] });
  await openPrices();
  expect(await screen.findByText(en['prices.noBranch'])).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: en['prices.add'] })).toBeNull();
  await press(tab(en['tabs.today']));
});
