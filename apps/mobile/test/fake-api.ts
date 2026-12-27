import type { ErrorCode, TokensView, UserView } from '@hm/shared';
import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { http } from '../src/api/client';

export const person: UserView = {
  id: 'a'.repeat(24),
  phone: '+251911234567',
  name: 'Abebe',
  language: 'en',
  calendar: 'ETHIOPIAN',
  roles: [{ role: 'customer' }],
  status: 'ACTIVE',
};
export const tokens = (number: number, user = person): TokensView => ({
  accessToken: `access-${number}`,
  refreshToken: `refresh-${number}`,
  expiresIn: 900,
  user,
});

export interface Call {
  route: string;
  body: Record<string, unknown> | undefined;
  params: Record<string, string>;
  header(name: string): string | undefined;
}
type Answer = { status: number; data?: unknown } | 'offline';

/** Replaces the network. Everything above it, including token handling, is the real code. */
export function fakeApi(answer: (call: Call) => Answer | Promise<Answer>): Call[] {
  const calls: Call[] = [];
  http.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const call: Call = {
      route: `${config.method} ${config.url}`,
      body: typeof config.data === 'string' ? JSON.parse(config.data) : config.data,
      params: config.params ?? {},
      header: (name) => config.headers.get(name)?.toString(),
    };
    calls.push(call);
    const result = await answer(call);
    if (result === 'offline') throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = { data: result.data, status: result.status, statusText: '', headers: {}, config };
    if (result.status >= 400) throw new AxiosError('Refused', 'ERR_BAD_REQUEST', config, null, response);
    return response;
  };
  return calls;
}

export const refuse = (status: number, code: ErrorCode, details?: Record<string, unknown>): Answer => ({
  status,
  data: { code, message: code, requestId: 'test', ...(details ? { details } : {}) },
});

/** A marketplace without shops: every list is empty. */
export function empty({ route }: Pick<Call, 'route'>): Answer {
  if (/^get \/(categories|me\/addresses|me\/invitations)$/.test(route)) return { status: 200, data: [] };
  if (route === 'get /cart') return { status: 200, data: { groups: [], total: 0 } };
  if (/^get \/(products|suppliers|orders|notifications|supplier-orders|deliveries)$/.test(route))
    return { status: 200, data: { items: [] } };
  return refuse(404, 'NOT_FOUND');
}
