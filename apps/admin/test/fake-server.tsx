import type { UserView } from '@hm/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, vi } from 'vitest';
import { App } from '../src/App';

/** Made-up test data. No real person or shop is described here. */
export const id = (letter: string) => letter.repeat(24);
export const staff = (role: 'admin' | 'support' = 'admin'): UserView => ({
  id: id('a'),
  phone: '+251900000009',
  name: 'Test Staff',
  language: 'en',
  calendar: 'ETHIOPIAN',
  roles: [{ role }],
  status: 'ACTIVE',
});

export interface Call {
  route: string;
  url: URL;
  body: Record<string, unknown> | undefined;
  headers: Headers;
}
type Answer = { status: number; data?: unknown };
type Routes = Record<string, unknown | ((call: Call) => Answer)>;

/** Answers like the API. A route is either its data, or a function that returns a full answer. */
export function serve(routes: Routes): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', async (input: string, init: RequestInit = {}) => {
    const url = new URL(input, 'http://localhost');
    const route = `${init.method ?? 'GET'} ${url.pathname.replace('/api/v1', '')}`;
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    const call = { route, url, body, headers: new Headers(init.headers) };
    calls.push(call);
    const found = routes[route];
    const answer: Answer =
      typeof found === 'function'
        ? found(call)
        : found === undefined
          ? { status: 404, data: { code: 'NOT_FOUND', message: `No answer for ${route}` } }
          : { status: 200, data: found };
    return new Response(answer.data === undefined ? null : JSON.stringify(answer.data), {
      status: answer.status,
    });
  });
  return calls;
}
export const refuse = (status: number, code: string, message: string) => () => ({
  status,
  data: { code, message, requestId: 'test' },
});

export function open(path: string) {
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queries}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  // biome-ignore lint/suspicious/noDocumentCookie: the website reads it in the same way
  document.cookie = 'hm_csrf=; max-age=0';
});
