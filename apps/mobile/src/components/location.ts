import type { Pin } from '@hm/shared';
import { Accuracy, getCurrentPositionAsync, requestForegroundPermissionsAsync } from 'expo-location';

/** Where the phone is now. Fails when the person does not allow it. */
export async function readLocation(): Promise<Pin> {
  if (!(await requestForegroundPermissionsAsync()).granted) throw new Error('Location is not allowed');
  const { coords } = await getCurrentPositionAsync({ accuracy: Accuracy.High });
  // Six decimals are about 10 cm.
  return { lat: Number(coords.latitude.toFixed(6)), lng: Number(coords.longitude.toFixed(6)) };
}
