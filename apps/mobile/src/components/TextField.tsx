import { Text, TextInput, type TextInputProps, View } from 'react-native';

interface TextFieldProps extends TextInputProps {
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
}

export function TextField({ label, hint, error, ...input }: TextFieldProps) {
  return (
    <View className="gap-1">
      <Text className="text-small font-semibold text-ink">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        className={`min-h-12 px-3 rounded-card border bg-white text-heading text-ink ${error ? 'border-danger' : 'border-stone-400'}`}
        {...input}
      />
      {error ? (
        <Notice text={error} />
      ) : hint ? (
        <Text className="text-small text-stone-600">{hint}</Text>
      ) : null}
    </View>
  );
}

/** A problem in plain words. Screen readers announce it at once. */
export function Notice({ text }: { text: string }) {
  return (
    <Text accessibilityRole="alert" accessibilityLiveRegion="polite" className="text-small text-danger">
      {text}
    </Text>
  );
}
