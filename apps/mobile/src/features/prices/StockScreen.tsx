import {
  formatDate,
  formatQty,
  formatTime,
  localText,
  type OfferView,
  type StockAdjust,
  type StockChangeView,
  type StockCount,
} from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect, useRef } from 'react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Text, View } from 'react-native';
import { errorCode, errorText } from '../../api/errors';
import { newKey, useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChoice, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePreferences } from '../../stores/preferences';
import { adjustStock, useOffer, useStockHistory } from './api';
import { adjustForm, adjustValues } from './forms';

const REASONS = {
  IN: ['delivery', 'counted'],
  OUT: ['sold', 'damaged', 'counted'],
} as const;

/** Stock of one offer and everything that happened to it (S-08). */
export function StockScreen({ route }: NativeStackScreenProps<RootStackParams, 'Stock'>) {
  const text = useText();
  const { offerId } = route.params;
  const offer = useOffer(offerId);
  const history = useStockHistory(offerId);
  return (
    <Screen hasHeader>
      <Loaded query={offer}>
        {(view) => (
          <>
            <Title>{localText(view.productName, currentLanguage())}</Title>
            {view.stock ? <Counts stock={view.stock} unit={text(`unit.${view.offer.unit}`)} /> : null}
            <ChangeForm view={view} />
          </>
        )}
      </Loaded>
      <Heading>{text('stock.history')}</Heading>
      <Loaded query={history}>
        {(data) =>
          data.length === 0 ? (
            <Hint>{text('stock.noHistory')}</Hint>
          ) : (
            data.map((change) => <Entry key={change.id} change={change} />)
          )
        }
      </Loaded>
      <MoreButton query={history} />
    </Screen>
  );
}

function Counts({ stock, unit }: { stock: StockCount; unit: string }) {
  const text = useText();
  return (
    <Card>
      {(['onHand', 'reserved', 'available'] as const).map((part) => (
        <View key={part} className="flex-row justify-between gap-3">
          <Text className="flex-1 text-body text-ink">{text(`stock.${part}`)}</Text>
          <Text className="text-body font-semibold text-ink">{`${formatQty(stock[part])} ${unit}`}</Text>
        </View>
      ))}
    </Card>
  );
}

function ChangeForm({ view }: { view: OfferView }) {
  const text = useText();
  const form = useForm({ resolver: zodResolver(adjustForm(view.offer.unit)), defaultValues: adjustValues });
  const direction = useWatch({ control: form.control, name: 'direction' });
  const { resetField } = form;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a reason of the other direction must go
  useEffect(() => resetField('reason'), [direction]);
  // Stays the same until the change is saved, so trying again after a lost answer is safe.
  const key = useRef(newKey());
  const change = useChange(async (input: StockAdjust) => {
    try {
      await adjustStock(view.id, input, key.current);
    } catch (error) {
      if (errorCode(error) === 'IDEMPOTENCY_MISMATCH') key.current = newKey();
      throw error;
    }
    key.current = newKey();
    form.reset();
  });
  const submit = form.handleSubmit((input) => change.mutate(input));
  return (
    <FormProvider {...form}>
      <FormChoice
        name="direction"
        label="stock.direction"
        options={(['IN', 'OUT'] as const).map((value) => ({ value, label: text(`stock.${value}`) }))}
      />
      <FormText
        name="qty"
        label="stock.qty"
        values={{ unit: text(`unit.${view.offer.unit}`) }}
        keyboardType="decimal-pad"
        maxLength={11}
      />
      <FormChoice
        name="reason"
        label="stock.reason"
        options={REASONS[direction].map((reason) => {
          const label = text(`stock.reason.${reason}`);
          return { value: label, label };
        })}
      />
      {change.error ? <Notice text={errorText(change.error, text)} /> : null}
      <Button label={text('stock.save')} onPress={() => void submit()} busy={change.isPending} />
    </FormProvider>
  );
}

const signed = (milli: number) => `${milli < 0 ? '−' : '+'}${formatQty(Math.abs(milli))}`;

function Entry({ change }: { change: StockChangeView }) {
  const text = useText();
  const calendar = usePreferences((state) => state.calendar);
  const at = new Date(change.at);
  const when = `${formatDate(at, calendar, currentLanguage())}, ${formatTime(at, currentLanguage())}`;
  // A reservation does not change what is in the shop.
  const amount = signed(change.onHandDelta === 0 ? change.reservedDelta : change.onHandDelta);
  const about = [change.byName, when].filter(Boolean).join(' · ');
  return (
    <View className="py-2 border-b border-stone-200 flex-row gap-3">
      <View className="flex-1">
        <Text className="text-body text-ink">{change.reason ?? text(`stock.type.${change.type}`)}</Text>
        <Hint>{about}</Hint>
      </View>
      <Text className="text-body font-semibold text-ink">{amount}</Text>
    </View>
  );
}
