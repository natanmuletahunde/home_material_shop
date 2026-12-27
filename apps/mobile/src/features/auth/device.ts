import { Platform } from 'react-native';

/** Shown in the list of logged-in devices. It is a general description, not a device identifier. */
export function deviceName(): string {
  if (Platform.OS === 'web') return 'Browser';
  return `${Platform.OS === 'ios' ? 'iPhone, iOS' : 'Android'} ${Platform.Version}`;
}
