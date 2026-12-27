import { Pressable, Text, View } from 'react-native';

interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange(checked: boolean): void;
}

export function Checkbox({ label, checked, onChange }: CheckboxProps) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked }}
      onPress={() => onChange(!checked)}
      className="min-h-12 flex-row items-center gap-3"
    >
      <View
        className={`w-6 h-6 rounded border-2 items-center justify-center ${checked ? 'bg-brand border-brand' : 'border-stone-400'}`}
      >
        {checked ? <Text className="text-white font-bold">✓</Text> : null}
      </View>
      <Text className="flex-1 text-body text-ink">{label}</Text>
    </Pressable>
  );
}
