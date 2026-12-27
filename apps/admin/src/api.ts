import type { ApiErrorBody, ErrorCode, Page, UploadTicket, UploadType } from '@hm/shared';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

const BASE = '/api/v1';
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Params = Record<string, string | number | boolean | undefined>;

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly fields: string[];
  constructor(body: Partial<ApiErrorBody>) {
    super(body.message ?? 'The server did not answer. Please try again.');
    this.code = body.code ?? 'INTERNAL';
    this.fields = body.fields?.map(({ path }) => path) ?? [];
  }
}

const csrf = () => /(?:^|; )hm_csrf=([^;]+)/.exec(document.cookie)?.[1] ?? '';

/** Called when the login has ended, so that the website shows the login page again. */
let onLoggedOut = () => {};
export function whenLoggedOut(action: () => void): void {
  onLoggedOut = action;
}

async function send(method: Method, path: string, body?: unknown, key?: string): Promise<Response> {
  return fetch(BASE + path, {
    method,
    credentials: 'same-origin',
    headers: {
      'Accept-Language': 'en',
      ...(method === 'GET' ? {} : { 'X-CSRF-Token': csrf() }),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** Renews the login. Only one tab does it at a time, because each renewal key works once. */
async function renew(): Promise<boolean> {
  const before = csrf();
  const work = async () => csrf() !== before || (await send('POST', '/auth/admin/refresh')).ok;
  return navigator.locks ? navigator.locks.request('hm-renew', work) : work();
}
let renewing: Promise<boolean> | null = null;

export async function call<T>(method: Method, path: string, body?: unknown, key?: string): Promise<T> {
  let response = await send(method, path, body, key);
  if (response.status === 401 && !path.startsWith('/auth/')) {
    renewing ??= renew().finally(() => {
      renewing = null;
    });
    if (await renewing) response = await send(method, path, body, key);
    if (response.status === 401) onLoggedOut();
  }
  const text = await response.text();
  if (response.ok) return (text ? JSON.parse(text) : undefined) as T;
  let problem: Partial<ApiErrorBody> = {};
  try {
    problem = JSON.parse(text);
  } catch {
    // Something between this page and the server answered, for example a proxy.
  }
  throw new ApiError(problem);
}

export function withParams(path: string, params: Params): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') query.set(name, String(value));
  }
  return query.size > 0 ? `${path}?${query}` : path;
}

export const useGet = <T>(path: string, params: Params = {}, enabled = true) =>
  useQuery({
    queryKey: [path, params],
    queryFn: () => call<T>('GET', withParams(path, params)),
    enabled,
  });

/** A long list that is loaded in parts. */
export const useList = <T>(path: string, params: Params = {}) =>
  useInfiniteQuery({
    queryKey: [path, params, 'list'],
    queryFn: ({ pageParam }) =>
      call<Page<T>>('GET', withParams(path, { ...params, limit: 30, cursor: pageParam })),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });

/** Changes something and then loads everything on the page again. */
export function useAction<Input = void, Output = unknown>(
  action: (input: Input) => Promise<Output>,
  onDone?: (output: Output) => void,
) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: action,
    onSuccess: async (output) => {
      onDone?.(output);
      await queries.invalidateQueries();
    },
  });
}

export async function uploadPicture(file: File): Promise<string> {
  const request = { purpose: 'PRODUCT', contentType: file.type as UploadType, sizeBytes: file.size };
  const { url, uploadId } = await call<UploadTicket>('POST', '/uploads', request);
  const sent = await fetch(url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file });
  if (!sent.ok) throw new ApiError({ message: 'The picture could not be sent.' });
  return uploadId;
}
