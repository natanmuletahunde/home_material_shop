jest.mock('expo-secure-store', () => {
  const values = new Map<string, string>();
  return {
    getItemAsync: async (key: string) => values.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => void values.set(key, value),
    deleteItemAsync: async (key: string) => void values.delete(key),
  };
});

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

/** Icons only decorate, and their font is loaded after the first drawing. */
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => () => null);

jest.mock('expo-notifications', () => ({
  addNotificationResponseReceivedListener: () => ({ remove: () => undefined }),
}));

/** Photos keep their name when they are copied to a safe place. */
jest.mock('expo-file-system', () => ({
  Paths: { document: 'file:///kept' },
  File: class {
    uri: string;
    exists = false;
    constructor(...parts: string[]) {
      this.uri = parts.join('/');
    }
    async copy() {}
    delete() {}
  },
}));

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
