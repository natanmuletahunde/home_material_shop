import type { DeliveryView, Page } from '@hm/shared';
import { useQuery } from '@tanstack/react-query';
import { isOffline } from '../../api/errors';
import { get, newKey, useKey, usePages } from '../../api/queries';
import { readLocal, writeLocal } from '../../stores/local';
import { useSession } from '../../stores/session';
import type { Entry } from './outbox';

export const JOBS = 'jobs';
interface Jobs {
  items: DeliveryView[];
  /** True when they come from the phone, because the server could not be reached. */
  saved: boolean;
}

async function loadJobs(): Promise<Jobs> {
  try {
    const { items } = await get<Page<DeliveryView>>('/deliveries', { state: 'OPEN', limit: 50 });
    await writeLocal(JOBS, items);
    return { items, saved: false };
  } catch (error) {
    const items = isOffline(error) ? await readLocal<DeliveryView[]>(JOBS) : null;
    if (!items) throw error;
    return { items, saved: true };
  }
}
/** The open deliveries, also without a connection. */
export const useJobs = () =>
  useQuery({
    queryKey: useKey('jobs'),
    queryFn: loadJobs,
    staleTime: 0,
    retry: false,
    // Asking also when the phone says it is offline, because then the saved list is shown.
    networkMode: 'always',
  });

export const useJob = (id: string) =>
  useQuery({
    queryKey: useKey('job', id),
    queryFn: async () => {
      try {
        return await get<DeliveryView>(`/deliveries/${id}`);
      } catch (error) {
        const saved = isOffline(error) ? await readLocal<DeliveryView[]>(JOBS) : null;
        const job = saved?.find((item) => item.id === id);
        if (!job) throw error;
        return job;
      }
    },
    staleTime: 0,
    retry: false,
    networkMode: 'always',
  });
export const useDoneJobs = () => usePages<DeliveryView>('/deliveries', { state: 'DONE' });

export const newEntry = (deliveryId: string): Pick<Entry, 'clientEventId' | 'deliveryId' | 'userId'> => ({
  clientEventId: newKey(),
  deliveryId,
  userId: useSession.getState().user?.id ?? '',
});
