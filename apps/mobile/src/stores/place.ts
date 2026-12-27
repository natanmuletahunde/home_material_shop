import type { Pin } from '@hm/shared';
import { create } from 'zustand';
import { readStored, removeStored, writeStored } from './storage';

const KEY = 'place';

/** Where goods should go. Prices with delivery are calculated for it. */
export interface Place {
  label: string;
  pin: Pin;
  /** Missing when a guest only used the location of the phone. */
  addressId?: string;
}
interface PlaceState {
  place: Place | null;
  load(): Promise<void>;
  choose(place: Place | null): Promise<void>;
}

export const usePlace = create<PlaceState>((set) => ({
  place: null,
  load: async () => set({ place: await readStored<Place>(KEY) }),
  choose: async (place) => {
    set({ place });
    if (place) await writeStored(KEY, place);
    else await removeStored(KEY);
  },
}));
