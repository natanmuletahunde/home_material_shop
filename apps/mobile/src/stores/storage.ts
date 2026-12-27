import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

interface Values {
  get(key: string): string | null | undefined;
  set(key: string, value: string): unknown;
  delete(key: string): unknown;
}

/**
 * Phones keep these values in the encrypted device store (SEC-02).
 * The browser has no such store, so values stay in memory there. Only a demonstration, which holds no
 * real data, keeps the login in the browser.
 */
const browser: Values = {
  get: (key) => localStorage.getItem(key),
  set: (key, value) => localStorage.setItem(key, value),
  delete: (key) => localStorage.removeItem(key),
};
const memory: Values = process.env.EXPO_PUBLIC_DEMO === 'true' ? browser : new Map<string, string>();
const isWeb = Platform.OS === 'web';

export async function readStored<T>(key: string): Promise<T | null> {
  try {
    const text = isWeb ? memory.get(key) : await SecureStore.getItemAsync(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    // An unreadable value, for example after restoring a phone backup, counts as missing.
    return null;
  }
}

export async function writeStored(key: string, value: unknown): Promise<void> {
  if (isWeb) memory.set(key, JSON.stringify(value));
  else await SecureStore.setItemAsync(key, JSON.stringify(value));
}

export async function removeStored(key: string): Promise<void> {
  if (isWeb) memory.delete(key);
  else await SecureStore.deleteItemAsync(key);
}
