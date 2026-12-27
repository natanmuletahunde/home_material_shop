import type { otpVerifySchema, TokensView, UserView, userPatchSchema } from '@hm/shared';
import type { z } from 'zod';
import { http } from '../../api/client';
import { queryClient } from '../../api/query-client';
import { removeLocal } from '../../stores/local';
import { usePlace } from '../../stores/place';
import { usePreferences } from '../../stores/preferences';
import { useSession } from '../../stores/session';
import { JOBS } from '../driver/api';

export async function requestCode(phone: string): Promise<void> {
  await http.post('/auth/otp', { phone });
}

export async function verifyCode(input: z.input<typeof otpVerifySchema>): Promise<void> {
  const { data } = await http.post<TokensView>('/auth/otp/verify', input);
  await useSession.getState().signIn(data);
  // The language chosen on this phone wins. Failing to save it must not stop the login.
  const { language, calendar } = usePreferences.getState();
  if (language && (data.user.language !== language || data.user.calendar !== calendar)) {
    await updateMe({ language, calendar }).catch(() => undefined);
  }
}

export async function updateMe(patch: z.input<typeof userPatchSchema>): Promise<void> {
  const { data } = await http.patch<UserView>('/me', patch);
  await useSession.getState().setUser(data);
}

/** The phone forgets the login even when the server cannot be reached. */
export async function logOut(): Promise<void> {
  await http.post('/auth/logout').catch(() => undefined);
  await forgetLogin();
}

/** Other devices can only be logged out by the server, so a failure is reported. */
export async function logOutEverywhere(): Promise<void> {
  await http.delete('/me/sessions');
  await forgetLogin();
}

/** The server refuses while an order or a business is still open. */
export async function deleteAccount(): Promise<void> {
  await http.delete('/me');
  await forgetLogin();
}

async function forgetLogin(): Promise<void> {
  await useSession.getState().clear();
  await usePlace.getState().choose(null);
  // They hold addresses of customers.
  await removeLocal(JOBS);
  queryClient.clear();
}
