import type { NavigationContainerRef } from '@react-navigation/native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { type RefObject, useEffect } from 'react';
import { Platform } from 'react-native';
import { http } from '../../api/client';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useSession } from '../../stores/session';
import { openLink } from './links';

/** Set when the app is built with an Expo account. Without it there are no push messages, only SMS. */
const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;

async function register(channelName: string): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: channelName,
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  if (!(await Notifications.requestPermissionsAsync()).granted) return;
  const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
  await http.put('/me/push-token', { token, platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID' });
}

/** Lets the server reach this phone, and opens the right screen when a message is tapped. */
export function usePush(navigation: RefObject<NavigationContainerRef<RootStackParams> | null>): void {
  const text = useText();
  const channelName = text('tabs.orders');
  const userId = useSession((state) => state.user?.id);
  useEffect(() => {
    if (!userId || !projectId || Platform.OS === 'web') return;
    // The app works without push messages, so a failure is not shown.
    register(channelName).catch(() => undefined);
  }, [userId, channelName]);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const tapped = Notifications.addNotificationResponseReceivedListener(({ notification }) => {
      const link = notification.request.content.data?.link;
      if (typeof link === 'string' && navigation.current) void openLink(link, navigation.current);
    });
    return () => tapped.remove();
  }, [navigation]);
}
