import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface ScreenProps {
  children: ReactNode;
  action?: ReactNode;
  /** A navigation header already keeps clear of the camera and clock area. */
  hasHeader?: boolean;
}

/** Scrolling content, with the main action fixed at the bottom within thumb reach. */
export function Screen({ children, action, hasHeader = false }: ScreenProps) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView className="flex-1 bg-white" behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <ScrollView
        className="flex-1"
        contentContainerClassName="p-4 gap-4 w-full max-w-xl self-center"
        contentContainerStyle={{ paddingTop: (hasHeader ? 0 : insets.top) + 16 }}
        keyboardShouldPersistTaps="handled"
      >
        {children}
      </ScrollView>
      {action ? (
        <View className="p-4 gap-2 w-full max-w-xl self-center" style={{ paddingBottom: insets.bottom + 16 }}>
          {action}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}
