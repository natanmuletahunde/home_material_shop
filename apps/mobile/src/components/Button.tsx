import { ActivityIndicator, Pressable, Text } from 'react-native';

interface ButtonProps {
  label: string;
  onPress(): void;
  kind?: 'main' | 'plain';
  busy?: boolean;
  disabled?: boolean;
}

export function Button({ label, onPress, kind = 'main', busy = false, disabled = false }: ButtonProps) {
  const main = kind === 'main';
  const off = busy || disabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: off, busy }}
      disabled={off}
      onPress={onPress}
      className={`min-h-12 px-4 py-3 rounded-card items-center justify-center ${main ? 'bg-brand' : 'border border-brand bg-white'} ${off ? 'opacity-50' : 'active:opacity-80'}`}
    >
      {busy ? (
        <ActivityIndicator color={main ? '#FFFFFF' : '#0F6B4F'} />
      ) : (
        <Text className={`text-body font-semibold text-center ${main ? 'text-white' : 'text-brand'}`}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}
