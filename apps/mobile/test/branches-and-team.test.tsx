import { screen, waitFor } from '@testing-library/react-native';
import { useSession } from '../src/stores/session';
import { en, freshInstall, openAsGuest, press, tab } from './app-driver';
import { person, tokens } from './fake-api';
import { bodies, branch, draft, id, openBusiness, row, serve, type } from './supplier-data';

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: async () => ({ granted: true }),
  getCurrentPositionAsync: async () => ({ coords: { latitude: 9.012345678, longitude: 38.7612 } }),
}));

freshInstall();

it('adds a branch with the position of the phone and delivery fees in birr', async () => {
  const calls = serve({ 'get /supplier/profile': draft, 'post /supplier/locations': branch });
  await openBusiness();
  await press(row(en['branch.title']));
  await press(en['branch.new']);
  await type(en['branch.name'], 'Main branch');
  await type(en['branch.phone'], '0911 234 567');
  await type(en['branch.city'], 'Addis Ababa');
  await type(en['branch.landmark'], 'Test square');
  await press(en['branch.here']);
  await waitFor(() => expect(screen.getByLabelText(en['branch.lat'])).toHaveProp('value', '9.012346'));
  await press(en['day.6'], 'checkbox');
  await press(`${en['branch.opens']}: ${en['branch.later']}`);
  expect(await screen.findByText('8:30 AM (2:30 morning, Ethiopian time)')).toBeOnTheScreen();

  await press(en['branch.delivers'], 'checkbox');
  await type(en['branch.maxKm'], '30');
  await press(en['common.save']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  await press(en['vehicle.LIGHT'], 'checkbox');
  await type(en['branch.base'], '1,200.50');
  await type(en['branch.perKm'], '60');
  await type(en['vehicle.capacityKg'], '3500');
  await type(en['vehicle.capacityLitres'], '9000');
  await press(en['common.save']);

  await waitFor(() => expect(bodies(calls, 'post /supplier/locations')).toHaveLength(1));
  expect(bodies(calls, 'post /supplier/locations')[0]).toEqual({
    name: 'Main branch',
    phone: '0911 234 567',
    address: { city: 'Addis Ababa', landmark: 'Test square' },
    pin: { lat: 9.012346, lng: 38.7612 },
    hours: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, from: 510, to: 1080 })),
    deliveryEnabled: true,
    maxKm: 30,
    feeClasses: [
      {
        vehicleClass: 'LIGHT',
        base: 120_050,
        perKm: 6000,
        unloading: 0,
        capacityKg: 3500,
        capacityLitres: 9000,
      },
    ],
  });
});

it('invites shop staff for chosen branches, and removes only after a second tap', async () => {
  const calls = serve({
    'get /supplier/profile': draft,
    'get /supplier/locations': [branch],
    'get /supplier/members': [
      { id: id('e'), phone: '+251 9•• ••• 111', roles: ['driver'], locationIds: [], status: 'INVITED' },
    ],
    'post /supplier/members': {},
    [`delete /supplier/members/${id('e')}`]: {},
  });
  await openBusiness();
  await press(row(en['team.title']));
  await type(en['login.phone'], '0922 333 444');
  await press(en['role.supplier_staff'], 'radio');
  await press(en['team.send']);
  expect(await screen.findByText(en['form.check'])).toBeOnTheScreen();
  await press('Main branch', 'checkbox');
  await press(en['team.send']);
  await waitFor(() =>
    expect(bodies(calls, 'post /supplier/members')).toEqual([
      { phone: '+251922333444', role: 'supplier_staff', locationIds: [branch.id] },
    ]),
  );
  const removals = () => calls.filter((call) => call.route.startsWith('delete')).length;
  await press(en['common.remove']);
  expect(removals()).toBe(0);
  await press(en['common.removeSure']);
  await waitFor(() => expect(removals()).toBe(1));
});

it('adds a payment account next to the existing ones', async () => {
  const account = {
    method: 'TELEBIRR' as const,
    provider: 'telebirr',
    accountName: 'Test',
    accountNumber: '0911000000',
  };
  const profile = { ...draft.profile, paymentAccounts: [account] };
  const calls = serve({ 'get /supplier/profile': { ...draft, profile }, 'put /supplier/profile': draft });
  await openBusiness();
  await press(row(en['payment.title']));
  await type(en['payment.provider'], 'Test Bank');
  await type(en['payment.accountName'], 'Test Trading PLC');
  await type(en['payment.accountNumber'], '1000222333444');
  await press(en['common.add']);
  const added = {
    method: 'BANK_TRANSFER',
    provider: 'Test Bank',
    accountName: 'Test Trading PLC',
    accountNumber: '1000222333444',
  };
  await waitFor(() =>
    expect(bodies(calls, 'put /supplier/profile')).toEqual([
      { ...profile, paymentAccounts: [account, added] },
    ]),
  );
});

it('lets an invited person accept, and gives them the new role', async () => {
  await useSession.getState().signIn(tokens(1));
  const invitation = {
    id: id('f'),
    supplierName: 'Test Materials',
    role: 'driver',
    expiresAt: '2027-01-10T00:00:00Z',
  };
  let open = [invitation];
  const calls = serve({
    'get /me/invitations': () => ({ status: 200, data: open }),
    [`post /me/invitations/${id('f')}`]: () => {
      open = [];
      return {
        status: 200,
        data: { ...person, roles: [{ role: 'customer' }, { role: 'driver', supplierId: id('b') }] },
      };
    },
  });
  await openAsGuest();
  await press(tab(en['tabs.profile']));
  expect(await screen.findByText('Test Materials invites you to work as: Driver')).toBeOnTheScreen();
  await press(en['invitation.accept']);
  expect(await screen.findByRole('radio', { name: en['role.driver'] })).toBeOnTheScreen();
  expect(screen.queryByText(/invites you/)).toBeNull();
  expect(bodies(calls, `post /me/invitations/${id('f')}`)).toEqual([{ accept: true }]);
});
