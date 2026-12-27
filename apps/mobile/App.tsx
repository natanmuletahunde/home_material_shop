import './global.css';
import { focusManager, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { queryClient } from './src/api/query-client';
import { useOutbox } from './src/features/driver/outbox';
import { startI18n } from './src/i18n';
import { RootNavigator } from './src/navigation/RootNavigator';
import { usePlace } from './src/stores/place';
import { usePreferences } from './src/stores/preferences';
import { useSession } from './src/stores/session';

export default function App() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    async function start() {
      await Promise.all([
        usePreferences.getState().load(),
        useSession.getState().load(),
        usePlace.getState().load(),
        useOutbox.getState().load(),
      ]);
      await startI18n(usePreferences.getState().language);
      setReady(true);
    }
    void start();
  }, []);

  // Old data is loaded again when the person comes back to the app.
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
    return () => watch.remove();
  }, []);

  if (!ready) return null;
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="dark" />
        <RootNavigator />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
