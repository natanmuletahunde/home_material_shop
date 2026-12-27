import type { Pin } from '@hm/shared';
import { Linking } from 'react-native';

/** Official links of Google Maps. They open the map app, need no key and store nothing. */
export const openDirections = ({ lat, lng }: Pin) =>
  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`).catch(
    () => undefined,
  );
export const openMap = ({ lat, lng }: Pin) =>
  void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${lat},${lng}`).catch(
    () => undefined,
  );
export const call = (phone: string) => void Linking.openURL(`tel:${phone}`).catch(() => undefined);
