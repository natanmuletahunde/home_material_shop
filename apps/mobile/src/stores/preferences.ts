import type { CalendarKind, Language } from '@hm/shared';
import { create } from 'zustand';
import { changeLanguage } from '../i18n';
import { readStored, writeStored } from './storage';

const KEY = 'preferences';

interface Saved {
  /** null until the person has chosen, which is when the first screens are shown. */
  language: Language | null;
  calendar: CalendarKind;
  onboarded: boolean;
}
interface PreferencesState extends Saved {
  load(): Promise<void>;
  update(change: Partial<Saved>): Promise<void>;
}

export const usePreferences = create<PreferencesState>((set, get) => ({
  language: null,
  calendar: 'ETHIOPIAN',
  onboarded: false,
  load: async () => set((await readStored<Saved>(KEY)) ?? {}),
  update: async (change) => {
    set(change);
    if (change.language) await changeLanguage(change.language);
    const { language, calendar, onboarded } = get();
    await writeStored(KEY, { language, calendar, onboarded } satisfies Saved);
  },
}));
