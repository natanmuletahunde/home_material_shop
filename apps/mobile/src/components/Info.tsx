import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import type { ComponentProps } from 'react';
import { Text, View } from 'react-native';
import { useText } from '../i18n';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];
/** Only decorates. What it means is always written next to it. */
export function Icon({
  name,
  size = 24,
  color = '#0F6B4F',
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return <MaterialCommunityIcons name={name} size={size} color={color} accessible={false} />;
}

/** A name on the left and its value on the right, such as one amount of a bill. */
export function Line({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  const weight = strong ? 'font-bold' : '';
  return (
    <View accessible accessibilityLabel={`${label}: ${value}`} className="flex-row justify-between gap-4">
      <Text className={`flex-1 text-body text-ink ${weight}`}>{label}</Text>
      <Text className={`text-body text-right text-ink ${weight}`}>{value}</Text>
    </View>
  );
}

const TONES = {
  good: 'bg-green-100 text-green-900',
  busy: 'bg-blue-100 text-blue-900',
  wait: 'bg-amber-100 text-amber-900',
  bad: 'bg-red-100 text-red-900',
  calm: 'bg-stone-200 text-stone-800',
} as const;
export type Tone = keyof typeof TONES;
export function Badge({ text, tone }: { text: string; tone: Tone }) {
  return (
    <Text className={`self-start px-3 py-1 rounded-full text-small font-semibold ${TONES[tone]}`}>
      {text}
    </Text>
  );
}

export function Stars({ averageBp, count }: { averageBp: number; count: number }) {
  const text = useText();
  const words = count > 0 ? text('review.average', { stars: (averageBp / 10_000).toFixed(1), count }) : null;
  return <Text className="text-small text-stone-600">{words ? `★ ${words}` : text('review.noneYet')}</Text>;
}

/** Large and spaced, to be read out or shown at the door. */
export function BigCode({ label, code }: { label: string; code: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${code.split('').join(' ')}`}
      className="p-4 gap-1 items-center rounded-card border-2 border-brand bg-white"
    >
      <Text className="text-small text-center text-ink">{label}</Text>
      <Text className="text-[36px] leading-[44px] font-bold tracking-[8px] text-brand">{code}</Text>
    </View>
  );
}
