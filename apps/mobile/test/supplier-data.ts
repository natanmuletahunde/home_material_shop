import type { LocationView, SupplierView, UserView } from '@hm/shared';
import { screen } from '@testing-library/react-native';
import { useSession } from '../src/stores/session';
import { en, openAsGuest, press, tab, user } from './app-driver';
import { type Call, empty, fakeApi, person, refuse, tokens } from './fake-api';

/** Made-up test data. No real business is described here. */
export const id = (letter: string) => letter.repeat(24);
export const owner: UserView = {
  ...person,
  roles: [{ role: 'customer' }, { role: 'supplier_owner', supplierId: id('b') }],
};
export const draft: SupplierView = {
  id: id('b'),
  status: 'DRAFT',
  documents: [],
  profile: {
    legalName: 'Test Trading PLC',
    tradeName: 'Test Materials',
    tin: '1000000001',
    vatRegistered: false,
    licence: { number: 'TL-1', categories: ['Cement'], expiresAt: '2030-01-07' },
    paymentAccounts: [],
  },
};
export const documents: SupplierView['documents'] = [
  { id: id('1'), type: 'TRADE_LICENCE', uploadedAt: '2026-12-27T08:00:00Z' },
  { id: id('2'), type: 'TIN_CERTIFICATE', uploadedAt: '2026-12-27T08:00:00Z' },
];
export const branch: LocationView = {
  id: id('c'),
  active: true,
  pinVerified: false,
  location: {
    name: 'Main branch',
    phone: '0911234567',
    address: { city: 'Addis Ababa', landmark: 'Test square' },
    pin: { lat: 9.01, lng: 38.76 },
    hours: [{ weekday: 1, from: 480, to: 1080 }],
    deliveryEnabled: false,
    maxKm: 0,
    feeClasses: [],
  },
};

type Routes = Record<string, unknown>;
/** Answers from a table. A function gets the call, so that a test can change what comes next. */
export function serve(routes: Routes): Call[] {
  const lists = {
    'get /supplier/locations': [],
    'get /supplier/vehicles': [],
    'get /supplier/members': [],
    'get /me/invitations': [],
    'get /supplier/offers': { items: [] },
    'get /supplier/inventory': { items: [] },
  };
  return fakeApi((call) => {
    const answer = { ...lists, ...routes }[call.route as keyof typeof lists] as unknown;
    if (answer === undefined) return empty(call);
    // Like the server: only a supplier may ask for supplier data.
    const asSupplier = call.header('X-Active-Role')?.startsWith('supplier_');
    if (call.route.startsWith('get /supplier/') && !asSupplier) return refuse(403, 'FORBIDDEN');
    if (typeof answer === 'function') return answer(call);
    return { status: 200, data: answer };
  });
}
export const type = async (label: string, value: string) =>
  user.paste(await screen.findByLabelText(label), value);
export const row = (title: string) => new RegExp(`^${title}`);
export const bodies = (calls: Call[], route: string) =>
  calls.filter((call) => call.route === route).map((call) => call.body);

export async function openBusiness() {
  await useSession.getState().signIn(tokens(1, owner));
  await useSession.getState().setActiveRole('supplier_owner');
  await openAsGuest();
  await press(tab(en['tabs.business']));
}
