import type { ApiErrorBody, TokensView } from '@hm/shared';
import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { Platform } from 'react-native';
import { currentLanguage } from '../i18n';
import { useSession } from '../stores/session';

/** A published web app is served by the API itself, so it needs no address. */
const ownServer = Platform.OS === 'web' ? '' : undefined;
const address = process.env.EXPO_PUBLIC_API_URL || (__DEV__ ? 'http://localhost:4000' : ownServer);
if (address === undefined) throw new Error('EXPO_PUBLIC_API_URL must be set when building the app');

export const http = axios.create({ baseURL: `${address}/api/v1`, timeout: 20_000 });

type RetriedConfig = InternalAxiosRequestConfig & { retried?: boolean };

/** Login and refresh calls work without an access token. */
const isPublic = (url = '') => url.startsWith('/auth/') && url !== '/auth/logout';
const bearer = (token: string) => `Bearer ${token}`;

let refreshing: Promise<string | null> | null = null;

/** Many requests can need a new token at once, but a refresh token works once, so they share one call. */
function refreshAccess(): Promise<string | null> {
  refreshing ??= requestNewTokens().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function requestNewTokens(): Promise<string | null> {
  const used = useSession.getState().refreshToken;
  if (!used) return null;
  const stillCurrent = () => useSession.getState().refreshToken === used;
  try {
    const { data } = await http.post<TokensView>('/auth/refresh', { refreshToken: used });
    // The person may have logged out while this was on its way.
    if (!stillCurrent()) return null;
    await useSession.getState().signIn(data);
    return data.accessToken;
  } catch (error) {
    const status = axios.isAxiosError(error) ? error.response?.status : undefined;
    // Only a clear refusal ends the login. A lost connection must not log anyone out.
    if ((status === 401 || status === 403) && stillCurrent()) await useSession.getState().clear();
    throw error;
  }
}

http.interceptors.request.use(async (config) => {
  config.headers.set('Accept-Language', currentLanguage());
  if (isPublic(config.url)) return config;
  const token = useSession.getState().accessToken ?? (await refreshAccess());
  if (token) config.headers.set('Authorization', bearer(token));
  // The person's own account does not depend on the role they are using.
  if (token && !/^\/(me|auth)\b/.test(config.url ?? '')) {
    config.headers.set('X-Active-Role', useSession.getState().activeRole);
  }
  return config;
});

http.interceptors.response.use(undefined, async (error: AxiosError<ApiErrorBody>) => {
  const config = error.config as RetriedConfig | undefined;
  const expired = error.response?.status === 401 && config && !isPublic(config.url) && !config.retried;
  if (!expired || !useSession.getState().refreshToken) throw error;
  config.retried = true;
  const current = useSession.getState().accessToken;
  const alreadyRenewed = current && config.headers.get('Authorization') !== bearer(current);
  const token = alreadyRenewed ? current : await refreshAccess();
  if (!token) throw error;
  config.headers.set('Authorization', bearer(token));
  return http(config);
});
