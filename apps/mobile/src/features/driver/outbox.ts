import type {
  DeliveryCompleteInput,
  DeliveryEventInput,
  DeliveryFailInput,
  DeliveryStatus,
  ErrorCode,
} from '@hm/shared';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';
import { http } from '../../api/client';
import { errorCode, isOffline } from '../../api/errors';
import { refreshAll } from '../../api/queries';
import { forgetPhoto, keepPhoto, type Photo, uploadPhoto } from '../../api/uploads';
import { readLocal, writeLocal } from '../../stores/local';
import { useSession } from '../../stores/session';

const KEY = 'outbox';
const RETRY_MS = 30_000;

type Work =
  | { kind: 'events'; body: Omit<DeliveryEventInput, 'clientEventId'> }
  | {
      kind: 'complete';
      body: Omit<DeliveryCompleteInput, 'clientEventId' | 'capturedOffline' | 'photoUploadIds'>;
    }
  | { kind: 'fail'; body: Omit<DeliveryFailInput, 'clientEventId' | 'photoUploadIds'> };
type StoredPhoto = Photo & { uploadId?: string };
/** Something the driver did. The ID stays the same when it is sent again, so it counts once. */
export type Entry = Work & {
  clientEventId: string;
  deliveryId: string;
  userId: string;
  photos: StoredPhoto[];
  /** Set when the server refused it for good. The driver has to do it again. */
  problem?: ErrorCode;
};

interface OutboxState {
  entries: Entry[];
  load(): Promise<void>;
  /** Sends at once, or keeps the entry until there is a connection. A refusal is thrown. */
  perform(entry: Entry): Promise<'sent' | 'waiting'>;
  flush(): Promise<void>;
  remove(clientEventId: string): Promise<void>;
}

async function send(entry: Entry, capturedOffline: boolean): Promise<void> {
  for (const photo of entry.photos) photo.uploadId ??= await uploadPhoto('PROOF', photo);
  const photoUploadIds = entry.photos.flatMap(({ uploadId }) => uploadId ?? []);
  await http.post(`/deliveries/${entry.deliveryId}/${entry.kind}`, {
    ...entry.body,
    clientEventId: entry.clientEventId,
    ...(entry.kind === 'complete' ? { capturedOffline } : {}),
    ...(photoUploadIds.length > 0 ? { photoUploadIds } : {}),
  });
}

let flushing: Promise<void> | null = null;

export const useOutbox = create<OutboxState>((set, get) => {
  async function save(entries: Entry[]): Promise<void> {
    set({ entries });
    await writeLocal(KEY, entries);
  }
  const mine = (entry: Entry) => entry.userId === useSession.getState().user?.id && !entry.problem;

  /** In the order in which things happened. Stops at the first sign of a missing connection. */
  async function sendAll(): Promise<void> {
    // Uploads and updates are only accepted from a driver.
    if (useSession.getState().activeRole !== 'driver') return;
    for (let entry = get().entries.find(mine); entry; entry = get().entries.find(mine)) {
      const { clientEventId } = entry;
      try {
        await send(entry, true);
        await get().remove(clientEventId);
      } catch (error) {
        const problem = errorCode(error);
        if (isOffline(error) || !problem || problem === 'INTERNAL' || problem === 'UNAUTHENTICATED') {
          // Photos that were already uploaded are remembered.
          await save([...get().entries]);
          return;
        }
        // A step that is no longer needed is not worth a message: later steps include it.
        if (entry.kind === 'events') await get().remove(clientEventId);
        else {
          await save(
            get().entries.map((item) => (item.clientEventId === clientEventId ? { ...item, problem } : item)),
          );
        }
      }
    }
    await refreshAll();
  }

  return {
    entries: [],
    load: async () => set({ entries: (await readLocal<Entry[]>(KEY)) ?? [] }),
    perform: async (entry) => {
      await get().flush();
      if (!get().entries.some((item) => mine(item) && item.deliveryId === entry.deliveryId)) {
        try {
          await send(entry, false);
          return 'sent';
        } catch (error) {
          if (!isOffline(error)) throw error;
        }
      }
      const photos = await Promise.all(
        entry.photos.map(async (photo) => ({ ...photo, ...(await keepPhoto(photo)) })),
      );
      await save([...get().entries, { ...entry, photos }]);
      return 'waiting';
    },
    flush: () => {
      flushing ??= sendAll().finally(() => {
        flushing = null;
      });
      return flushing;
    },
    remove: async (clientEventId) => {
      const gone = get().entries.find((entry) => entry.clientEventId === clientEventId);
      await save(get().entries.filter((entry) => entry !== gone));
      gone?.photos.forEach(forgetPhoto);
    },
  };
});

const STEPS: readonly DeliveryStatus[] = [
  'ASSIGNED',
  'LOADED',
  'ON_THE_WAY',
  'ARRIVED',
  'DELIVERED',
  'FAILED',
];
const statusAfter = (entry: Entry): DeliveryStatus => {
  if (entry.kind === 'events') return entry.body.status;
  return entry.kind === 'complete' ? 'DELIVERED' : 'FAILED';
};
/** What the driver has done, also when the server does not know it yet. */
export function statusNow(delivery: { id: string; status: DeliveryStatus }, entries: readonly Entry[]) {
  const done = entries.filter((entry) => entry.deliveryId === delivery.id && !entry.problem).map(statusAfter);
  return [delivery.status, ...done].reduce((last, status) =>
    STEPS.indexOf(status) > STEPS.indexOf(last) ? status : last,
  );
}

/** Tries again regularly and whenever the app is opened, as long as something waits. */
export function useOutboxSender(): void {
  const waiting = useOutbox((state) => state.entries.some((entry) => !entry.problem));
  const role = useSession((state) => state.activeRole);
  useEffect(() => {
    if (!waiting || role !== 'driver') return;
    const flush = () => void useOutbox.getState().flush();
    flush();
    const timer = setInterval(flush, RETRY_MS);
    const opened = AppState.addEventListener('change', (state) => state === 'active' && flush());
    return () => {
      clearInterval(timer);
      opened.remove();
    };
  }, [waiting, role]);
}
