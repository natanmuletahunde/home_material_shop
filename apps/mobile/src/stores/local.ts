import AsyncStorage from '@react-native-async-storage/async-storage';

/** Larger things that must be there without a connection, such as the jobs of a driver. No secrets. */
export async function readLocal<T>(key: string): Promise<T | null> {
  try {
    const text = await AsyncStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch {
    return null;
  }
}
export const writeLocal = (key: string, value: unknown): Promise<void> =>
  AsyncStorage.setItem(key, JSON.stringify(value));
export const removeLocal = (key: string): Promise<void> => AsyncStorage.removeItem(key);
