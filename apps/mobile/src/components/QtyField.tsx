import { fitsUnit, formatQty, parseQty, type Unit } from '@hm/shared';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useText } from '../i18n';
import { TextField } from './TextField';

interface QtyFieldProps {
  label: string;
  unit: Unit;
  qty: number;
  min?: number;
  max?: number;
  step?: number;
  onChange(qty: number): void;
}

/** A quantity that can be typed or changed in steps. Only quantities that make sense are passed on. */
export function QtyField({
  label,
  unit,
  qty,
  min = 0,
  max = 1_000_000_000,
  step = 1000,
  onChange,
}: QtyFieldProps) {
  const text = useText();
  const [typed, setTyped] = useState(formatQty(qty));
  useEffect(() => setTyped(formatQty(qty)), [qty]);
  const read = parseQty(typed);
  const good = read !== null && read >= min && read <= max && fitsUnit(unit, read);

  function type(value: string) {
    setTyped(value);
    const next = parseQty(value);
    if (next !== null && next !== qty && next >= min && next <= max && fitsUnit(unit, next)) onChange(next);
  }
  const move = (by: number) => onChange(Math.min(max, Math.max(min, qty + by)));
  const button = (by: number) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${text(by < 0 ? 'qty.less' : 'qty.more')}`}
      onPress={() => move(by)}
      className="w-12 h-12 rounded-card border border-brand items-center justify-center active:opacity-80"
    >
      <Text className="text-title font-bold text-brand">{by < 0 ? '−' : '+'}</Text>
    </Pressable>
  );
  return (
    <View className="flex-row items-end gap-2">
      <View className="flex-1">
        <TextField
          label={`${label} (${text(`unit.${unit}`)})`}
          value={typed}
          onChangeText={type}
          keyboardType="decimal-pad"
          maxLength={10}
          error={good ? undefined : text('form.check')}
        />
      </View>
      {button(-step)}
      {button(step)}
    </View>
  );
}
