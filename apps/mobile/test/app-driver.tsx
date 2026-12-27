import { translations } from '@hm/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { cleanup, render, screen, userEvent } from '@testing-library/react-native';
import App from '../App';
import { queryClient } from '../src/api/query-client';
import { useOutbox } from '../src/features/driver/outbox';
import { usePlace } from '../src/stores/place';
import { usePreferences } from '../src/stores/preferences';
import { useSession } from '../src/stores/session';
import { empty, fakeApi } from './fake-api';

export const { en, am } = translations;
export const user = userEvent.setup();
export const press = async (name: string | RegExp, role = 'button') =>
  user.press(await screen.findByRole(role, { name }));
/** iOS reads a tab as a button named "Cart, tab, 3 of 5". */
export const tab = (name: string) => new RegExp(`^${name}, tab`);

export async function openApp() {
  await render(<App />);
}
export async function openAsGuest() {
  await usePreferences.getState().update({ language: 'en', calendar: 'ETHIOPIAN', onboarded: true });
  await openApp();
}
export async function openLogin() {
  await openAsGuest();
  await press(tab(en['tabs.profile']));
  await press(en['profile.login']);
}

/** Every test starts like a newly installed app. */
export function freshInstall() {
  beforeEach(async () => {
    fakeApi(empty);
    await usePlace.getState().choose(null);
    await AsyncStorage.clear();
    useOutbox.setState({ entries: [] });
    await useSession.getState().clear();
    usePreferences.setState({ language: null });
    await usePreferences.getState().update({ calendar: 'ETHIOPIAN', onboarded: false });
  });
  afterEach(async () => {
    await cleanup();
    queryClient.clear();
  });
}
