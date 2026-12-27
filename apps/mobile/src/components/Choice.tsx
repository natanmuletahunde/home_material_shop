import { Pressable, Text, View } from 'react-native';

interface ChoiceProps<T extends string> {
  label: string;
  value: T | null;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange(value: NoInfer<T>): void;
}

/** One choice from a short list. The chosen one is marked with a dot as well as colour. */
export function Choice<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="gap-2">
      <Text className="text-small font-semibold text-ink">{label}</Text>
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: chosen }}
            onPress={() => onChange(option.value)}
            className={`min-h-12 px-4 rounded-card border flex-row items-center gap-3 ${chosen ? 'border-brand bg-panel' : 'border-stone-300'}`}
          >
            <View
              className={`w-5 h-5 rounded-full border-2 items-center justify-center ${chosen ? 'border-brand' : 'border-stone-400'}`}
            >
              {chosen ? <View className="w-2.5 h-2.5 rounded-full bg-brand" /> : null}
            </View>
            <Text className="text-body text-ink">{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export const LANGUAGE_OPTIONS = [
  { value: 'am', label: 'አማርኛ' },
  { value: 'en', label: 'English' },
] as const;
