import { screen } from '@testing-library/react-native';
import { useSession } from '../src/stores/session';
import { am, en, freshInstall, openApp, openAsGuest, press, tab } from './app-driver';
import { fakeApi, person, tokens } from './fake-api';

freshInstall();

it('asks for the language first, and changes at once', async () => {
  await openApp();
  await press('አማርኛ', 'radio');
  expect(await screen.findByText(am['onboarding.title'])).toBeOnTheScreen();
  await press(am['onboarding.start']);
  expect(await screen.findByRole('button', { name: tab(am['tabs.cart']) })).toBeOnTheScreen();
});

it('shows other tabs after switching role, and logs out even when offline', async () => {
  const both = { ...person, roles: [{ role: 'customer' as const }, { role: 'supplier_owner' as const }] };
  await useSession.getState().signIn(tokens(1, both));
  fakeApi(() => 'offline');
  await openAsGuest();
  // A new login starts with the work, not with shopping.
  await press(tab(en['tabs.business']));
  await press(en['role.customer'], 'radio');
  expect(await screen.findByRole('button', { name: tab(en['tabs.cart']) })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: tab(en['tabs.prices']) })).toBeNull();
  await press(tab(en['tabs.profile']));
  await press(en['profile.logout']);
  expect(await screen.findByRole('button', { name: tab(en['tabs.cart']) })).toBeOnTheScreen();
  expect(useSession.getState().refreshToken).toBeNull();
});

it('switches the calendar', async () => {
  await openAsGuest();
  await press(tab(en['tabs.profile']));
  await press(en['profile.gregorian'], 'radio');
  expect(await screen.findByText(new RegExp(String(new Date().getFullYear())))).toBeOnTheScreen();
});
