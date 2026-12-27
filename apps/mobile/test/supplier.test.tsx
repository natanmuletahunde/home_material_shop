import type { SupplierView } from '@hm/shared';
import { screen, waitFor } from '@testing-library/react-native';
import { useSession } from '../src/stores/session';
import { en, freshInstall, openAsGuest, press, tab, user } from './app-driver';
import { tokens } from './fake-api';
import { bodies, branch, documents, draft, id, openBusiness, owner, row, serve, type } from './supplier-data';

jest.mock('expo-image-picker', () => ({
  ...jest.requireActual('expo-image-picker'),
  launchImageLibraryAsync: async () => ({
    canceled: false,
    assets: [{ uri: 'file:///licence.jpg', mimeType: 'image/jpeg' }],
  }),
  requestCameraPermissionsAsync: async () => ({ granted: false }),
}));
freshInstall();

it('registers a business with a date from the Ethiopian calendar, then opens it', async () => {
  await useSession.getState().signIn(tokens(1));
  const calls = serve({
    'post /supplier/profile': { ...draft },
    'get /me': owner,
    'get /supplier/profile': draft,
  });
  await openAsGuest();
  await press(tab(en['tabs.profile']));
  await press(row(en['profile.sell']));
  await press(en['common.save']);
  expect(await screen.findByText(en['form.checkAll'])).toBeOnTheScreen();
  expect(bodies(calls, 'post /supplier/profile')).toHaveLength(0);

  await type(en['business.tradeName'], 'Test Materials');
  await type(en['business.legalName'], 'Test Trading PLC');
  await type(en['business.tin'], '1000000001');
  await type(en['business.licenceNumber'], 'TL-1');
  await type(en['business.categories'], 'Cement, Steel');
  await type(en['date.day'], '29');
  await type(en['date.month'], '4');
  await type(en['date.year'], '2022');
  expect(await screen.findByText('29 Tahsas 2022 = 7 January 2030')).toBeOnTheScreen();
  await press(en['common.save']);

  expect(await screen.findByText(en['business.status.DRAFT'])).toBeOnTheScreen();
  expect(bodies(calls, 'post /supplier/profile')).toEqual([
    {
      tradeName: 'Test Materials',
      legalName: 'Test Trading PLC',
      tin: '1000000001',
      vatRegistered: false,
      licence: { number: 'TL-1', categories: ['Cement', 'Steel'], expiresAt: '2030-01-07' },
    },
  ]);
  expect(useSession.getState().activeRole).toBe('supplier_owner');
});

it('lists what is missing, and sends the registration only when it is complete', async () => {
  serve({ 'get /supplier/profile': draft });
  await openBusiness();
  expect(await screen.findByText(`• ${en['business.missing.TRADE_LICENCE']}`)).toBeOnTheScreen();
  expect(screen.getByText(`• ${en['business.missing.BRANCH']}`)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: en['business.submit'] })).toBeDisabled();
});

it('sends a complete registration and shows the new status', async () => {
  let current: SupplierView = { ...draft, documents };
  const calls = serve({
    'get /supplier/profile': () => ({ status: 200, data: current }),
    'get /supplier/locations': [branch],
    'post /supplier/submit': () => {
      current = { ...current, status: 'SUBMITTED' };
      return { status: 200, data: current };
    },
  });
  await openBusiness();
  await waitFor(() => expect(screen.getByRole('button', { name: en['business.submit'] })).toBeEnabled());
  await press(en['business.submit']);
  expect(await screen.findByText(en['business.status.SUBMITTED'])).toBeOnTheScreen();
  expect(bodies(calls, 'post /supplier/submit')).toHaveLength(1);
});

it('shows the reason for a refusal, and offers no change during a review', async () => {
  let current: SupplierView = { ...draft, status: 'CHANGES_NEEDED', lastReason: 'Photo is blurred' };
  serve({ 'get /supplier/profile': () => ({ status: 200, data: current }) });
  await openBusiness();
  expect(await screen.findByText('Reason: Photo is blurred')).toBeOnTheScreen();
  current = { ...draft, status: 'UNDER_REVIEW' };
  await press(row(en['document.title']));
  expect(await screen.findByText(en['document.about'])).toBeOnTheScreen();
  await waitFor(() =>
    expect(screen.queryAllByRole('button', { name: en['document.library'] })).toHaveLength(0),
  );
});

it('sends a photo straight to storage and then attaches it', async () => {
  const photo = { size: 1234, type: 'image/jpeg' };
  const sent: Array<[string, RequestInit | undefined]> = [];
  const realFetch = global.fetch;
  global.fetch = (async (url: string, init?: RequestInit) => {
    sent.push([url, init]);
    return { ok: true, status: 200, blob: async () => photo };
  }) as unknown as typeof fetch;
  try {
    const calls = serve({
      'get /supplier/profile': draft,
      'post /uploads': { uploadId: id('d'), url: 'http://files.test/link', expiresAt: '' },
      'post /supplier/documents': documents[0],
    });
    await openBusiness();
    await press(row(en['document.title']));
    const buttons = await screen.findAllByRole('button', { name: en['document.library'] });
    if (buttons[0]) await user.press(buttons[0]);
    await waitFor(() =>
      expect(bodies(calls, 'post /supplier/documents')).toEqual([
        { type: 'TRADE_LICENCE', uploadId: id('d') },
      ]),
    );
    expect(bodies(calls, 'post /uploads')).toEqual([
      { purpose: 'DOCUMENT', contentType: 'image/jpeg', sizeBytes: 1234 },
    ]);
    expect(sent.at(-1)).toEqual([
      'http://files.test/link',
      { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: photo },
    ]);
    const cameras = await screen.findAllByRole('button', { name: en['document.camera'] });
    if (cameras[0]) await user.press(cameras[0]);
    expect(await screen.findByText(en['document.permission'])).toBeOnTheScreen();
  } finally {
    global.fetch = realFetch;
  }
});
