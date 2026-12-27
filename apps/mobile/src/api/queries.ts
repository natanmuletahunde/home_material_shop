import type { Page } from '@hm/shared';
import { useFocusEffect } from '@react-navigation/native';
import { useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useSession } from '../stores/session';
import { http } from './client';
import { queryClient } from './query-client';

type Params = Record<string, string | number | undefined>;

export const get = async <T>(url: string, params?: Params) =>
  (await http.get<T>(url, params ? { params } : undefined)).data;

/** One person can buy, own a shop and drive, so data is kept apart for each role. */
export const useKey = (...parts: string[]) => ['own', useSession((state) => state.activeRole), ...parts];
export const refreshAll = () => queryClient.invalidateQueries({ queryKey: ['own'] });

export function useGet<T>(
  url: string,
  params?: Params,
  options: { enabled?: boolean; staleTime?: number } = {},
) {
  return useQuery({
    queryKey: useKey(url, JSON.stringify(params ?? {})),
    queryFn: () => get<T>(url, params),
    ...options,
  });
}

/** Loads a long list page by page. All parameters become part of the key. */
export function usePages<T>(url: string, params: Params = {}, enabled = true) {
  return useInfiniteQuery({
    queryKey: useKey(url, JSON.stringify(params), 'pages'),
    queryFn: ({ pageParam }) => get<Page<T>>(url, { ...params, ...(pageParam ? { cursor: pageParam } : {}) }),
    initialPageParam: '',
    getNextPageParam: (page) => page.nextCursor,
    select: (data) => data.pages.flatMap((page) => page.items),
    enabled,
  });
}

/** Tabs stay loaded in the background, so data is asked for again each time a tab is opened. */
export function useRefetchOnFocus(refetch: (options: { cancelRefetch: boolean }) => Promise<unknown>) {
  useFocusEffect(
    useCallback(() => {
      void refetch({ cancelRefetch: false });
    }, [refetch]),
  );
}

/** Sends a change. Afterwards everything shown is loaded again. */
export function useChange<Input = void, Output = void>(
  send: (input: Input) => Promise<Output>,
  onDone?: (output: Output) => void,
) {
  return useMutation({
    mutationFn: send,
    onSuccess: onDone,
    // Also after a refusal, because something may have changed since the page was opened.
    onSettled: refreshAll,
  });
}

/** A UUID. It only has to be different each time, not secret. */
export const newKey = (): string =>
  'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
