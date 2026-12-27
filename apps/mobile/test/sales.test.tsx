import { screen, waitFor } from '@testing-library/react-native';
import { en, freshInstall, press, user } from './app-driver';
import { refuse } from './fake-api';
import { openAs, part } from './order-data';
import { page } from './price-data';
import { bodies, id, row, serve, type } from './supplier-data';

freshInstall();
const PART = `/supplier-orders/${id('e')}`;

async function open(change: Parameters<typeof part>[0], routes = {}) {
  const calls = serve({
    'get /supplier-orders': page([part(change)]),
    [`get ${PART}`]: part(change),
    [`get ${PART}/payments`]: [],
    ...routes,
  });
  await openAs('supplier_staff', en['tabs.orders']);
  await press(row('HM-270101-00001-A'));
  return calls;
}

it('accepts an order with the version that was seen', async () => {
  const accept = `post ${PART}/accept`;
  const calls = await open({ respondBy: new Date(Date.now() + 1_800_000).toISOString() }, { [accept]: {} });
  // Before accepting, only the area is known.
  expect(await screen.findByText('Area: Yeka')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: en['job.call'] })).toBeNull();
  await press(en['sale.accept']);
  await waitFor(() => expect(bodies(calls, accept)).toEqual([{ version: 3 }]));
});

it('says so when somebody else was faster', async () => {
  await open({}, { [`post ${PART}/accept`]: () => refuse(409, 'VERSION_CONFLICT') });
  await press(en['sale.accept']);
  expect(await screen.findByText(en['error.VERSION_CONFLICT'])).toBeOnTheScreen();
});

it('suggests other terms and takes an item out with 0', async () => {
  const revise = `post ${PART}/revise`;
  const [cement] = part().items;
  const second = { ...cement, offerId: id('0'), name: { en: 'Test sand', am: 'አሸዋ' } };
  const items = [cement, second].flatMap((item) => (item?.offerId ? [{ ...cement, ...item }] : []));
  const calls = await open({ items: items as ReturnType<typeof part>['items'] }, { [revise]: {} });
  await press(en['sale.revise']);
  const [first, other] = await screen.findAllByLabelText('Quantity (quintal)');
  if (!first || !other) throw new Error('Two fields are needed');
  await user.clear(first);
  await user.type(first, '8');
  await user.clear(other);
  await user.type(other, '0');
  await press(en['revise.send']);
  expect(bodies(calls, revise)).toHaveLength(0);
  await type(en['revise.reason'], 'Only 8 left');
  await press(en['revise.send']);
  await waitFor(() =>
    expect(bodies(calls, revise)).toEqual([
      {
        version: 3,
        items: [{ offerId: id('d'), qty: 8000, unitPrice: 198_000 }],
        deliveryFee: 122_000,
        reason: 'Only 8 left',
      },
    ]),
  );
});

it('gives a delivery to a driver and a vehicle', async () => {
  const assign = `post ${PART}/delivery`;
  const vehicle = { vehicleClass: 'LIGHT', plate: '3-A10000', capacityKg: 3500, capacityLitres: 12_000 };
  const calls = await open(
    { status: 'READY' },
    {
      'get /supplier/drivers': [{ id: id('3'), name: 'Kebede' }],
      'get /supplier/vehicles': [{ id: id('6'), vehicle }],
      [assign]: {},
    },
  );
  await press(en['sale.chooseDriver']);
  await press('Kebede', 'radio');
  await press(/^3-A10000/, 'radio');
  await press(en['assign.send']);
  await waitFor(() => expect(bodies(calls, assign)).toEqual([{ driverId: id('3'), vehicleId: id('6') }]));
});

it('hands goods over only with a code of six digits', async () => {
  const pickup = `post ${PART}/pickup`;
  const calls = await open({ status: 'READY', method: 'PICKUP' }, { [pickup]: {} });
  await press(en['sale.handOver']);
  await type(en['job.code'], '482913');
  await press('Handed over: less');
  await press(en['sale.handOver']);
  await waitFor(() =>
    expect(bodies(calls, pickup)).toEqual([
      { version: 3, code: '482913', items: [{ offerId: id('d'), deliveredQty: 9000 }] },
    ]),
  );
});

it('confirms money that arrived', async () => {
  const payment = {
    id: id('4'),
    supplierOrderId: id('e'),
    payment: { amount: 2_102_000, method: 'CASH' },
    status: 'RECORDED',
    flags: [],
    recordedAt: new Date().toISOString(),
  };
  const confirm = `post /payments/${id('4')}/confirmation`;
  const calls = await open({ status: 'DELIVERED' }, { [`get ${PART}/payments`]: [payment], [confirm]: {} });
  await press(en['payments.received']);
  await waitFor(() => expect(bodies(calls, confirm)).toEqual([{ received: true }]));
});
