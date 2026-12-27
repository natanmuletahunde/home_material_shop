import type { TranslationKey } from '@hm/shared';
import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { errorText } from '../api/errors';
import { useText } from '../i18n';
import { Button } from './Button';
import { Notice } from './TextField';

export function Title({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="text-title font-bold text-ink">
      {children}
    </Text>
  );
}

export function Heading({ children }: { children: string }) {
  return (
    <Text accessibilityRole="header" className="text-heading font-semibold text-ink">
      {children}
    </Text>
  );
}

export function Hint({ children }: { children: string }) {
  return <Text className="text-small text-stone-600">{children}</Text>;
}

export function Card({ children }: { children: ReactNode }) {
  return <View className="p-4 gap-3 rounded-card bg-panel">{children}</View>;
}

interface LinkRowProps {
  title: string;
  detail?: string | undefined;
  /** Without it, the line only informs. */
  onPress?(): void;
}

/** A line that opens another screen. */
export function LinkRow({ title, detail, onPress }: LinkRowProps) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={detail ? `${title}, ${detail}` : title}
      disabled={!onPress}
      onPress={onPress}
      className="min-h-12 px-4 py-3 rounded-card border border-stone-300 flex-row items-center gap-3 active:opacity-80"
    >
      <View className="flex-1">
        <Text className="text-body font-semibold text-ink">{title}</Text>
        {detail ? <Hint>{detail}</Hint> : null}
      </View>
      {onPress ? <Text className="text-heading text-stone-500">›</Text> : null}
    </Pressable>
  );
}

/** Needs a second tap within a few seconds, so nothing is removed by accident. */
export function RemoveButton({
  onPress,
  busy,
  label = 'common.remove',
  sure = 'common.removeSure',
}: {
  onPress(): void;
  busy: boolean;
  label?: TranslationKey;
  sure?: TranslationKey;
}) {
  const text = useText();
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const timer = setTimeout(() => setAsked(false), 5000);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <Button
      kind="plain"
      label={text(asked ? sure : label)}
      busy={busy}
      onPress={() => (asked ? onPress() : setAsked(true))}
    />
  );
}

/** Shows loaded data, or says plainly that it is loading or could not be loaded. */
export function Loaded<T>({
  query,
  children,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
}) {
  const text = useText();
  if (query.data !== undefined) return children(query.data);
  if (!query.isError) return <Hint>{text('common.loading')}</Hint>;
  return (
    <View className="gap-2">
      <Notice text={errorText(query.error, text)} />
      <Button kind="plain" label={text('common.tryAgain')} onPress={() => void query.refetch()} />
    </View>
  );
}
