import type { Role, TokensView, UserView } from '@hm/shared';
import { create } from 'zustand';
import { readStored, removeStored, writeStored } from './storage';

const KEY = 'session';

interface Saved {
  refreshToken: string;
  user: UserView;
  activeRole: Role;
}
interface SessionState {
  user: UserView | null;
  refreshToken: string | null;
  /** Kept in memory only; a new one is requested after a restart. */
  accessToken: string | null;
  activeRole: Role;
  load(): Promise<void>;
  signIn(tokens: TokensView): Promise<void>;
  /** Can start using a new role at the same moment, so nothing is requested with the old one. */
  setUser(user: UserView, role?: Role): Promise<void>;
  setActiveRole(role: Role): Promise<void>;
  clear(): Promise<void>;
}

const GUEST = { user: null, refreshToken: null, accessToken: null, activeRole: 'customer' as Role };

export const useSession = create<SessionState>((set, get) => {
  async function save(): Promise<void> {
    const { refreshToken, user, activeRole } = get();
    if (refreshToken && user) await writeStored(KEY, { refreshToken, user, activeRole } satisfies Saved);
  }
  /** A role can be taken away while the app is closed. */
  const heldRole = (user: UserView, role: Role): Role =>
    user.roles.some((grant) => grant.role === role) ? role : (user.roles[0]?.role ?? 'customer');

  return {
    ...GUEST,
    load: async () => set((await readStored<Saved>(KEY)) ?? {}),
    signIn: async ({ user, accessToken, refreshToken }) => {
      // Shops and drivers mostly come to work, so a new login starts there. A renewed one changes nothing.
      const role = get().user
        ? get().activeRole
        : user.roles.findLast((grant) => grant.role !== 'customer')?.role;
      set({ user, accessToken, refreshToken, activeRole: heldRole(user, role ?? 'customer') });
      await save();
    },
    setUser: async (user, role = get().activeRole) => {
      set({ user, activeRole: heldRole(user, role) });
      await save();
    },
    setActiveRole: async (role) => {
      set({ activeRole: role });
      await save();
    },
    clear: async () => {
      set(GUEST);
      await removeStored(KEY);
    },
  };
});
