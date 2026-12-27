import {
  type CartGroup,
  type CartView,
  DELIVERY_METHODS,
  formatMoney,
  type GroupChoice,
  PAYMENT_METHODS,
  type QuoteGroup,
  type QuoteRequest,
  type TimeWindow,
  windowChoices,
} from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { errorCode, errorDetails, errorText } from '../../api/errors';
import { newKey, useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { Line } from '../../components/Info';
import { Card, Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, type Text, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePlace } from '../../stores/place';
import { placeOrder, useAddresses, useCart, useQuote } from './api';
import { hasProblem } from './CartScreen';

type Navigation = NativeStackScreenProps<RootStackParams, 'Checkout'>['navigation'];

/** Delivery, time and payment for each shop, then the full total (C-13 to C-15). */
export function CheckoutScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Checkout'>) {
  const cart = useCart();
  return cart.data ? (
    <Checkout cart={cart.data} navigation={navigation} />
  ) : (
    <Screen hasHeader>
      <Loaded query={cart}>{() => null}</Loaded>
    </Screen>
  );
}

type Chosen = Pick<GroupChoice, 'method' | 'paymentMethod' | 'plannedCash'> & { window: number };
const choicesOf = (group: CartGroup): TimeWindow[] => windowChoices(group.hours, new Date());
const start = (group: CartGroup): Chosen => ({
  method: group.deliveryOffered ? 'DELIVERY' : 'PICKUP',
  paymentMethod: 'CASH',
  window: 0,
});

function toChoice(group: CartGroup, chosen: Chosen): GroupChoice | null {
  const { window, ...rest } = chosen;
  const time = choicesOf(group)[window];
  if (!time) return null;
  return {
    ...rest,
    locationId: group.locationId,
    windowStart: time.start.toISOString(),
    windowEnd: time.end.toISOString(),
  };
}

/** Why there is no total yet, in words that say what to do. */
function problemText(error: unknown, text: Text): string {
  const { reason, cashAllowed } = errorDetails(error);
  if (errorCode(error) === 'CASH_LIMIT' && typeof cashAllowed === 'number') {
    return text('checkout.cashLimit', { cash: formatMoney(cashAllowed, currentLanguage()) });
  }
  if (reason === 'TOO_FAR' || reason === 'BLOCKED' || reason === 'TRUCK_HOURS' || reason === 'NO_TRUCK') {
    return text(`checkout.${reason}`);
  }
  return errorText(error, text);
}

function Checkout({ cart, navigation }: { cart: CartView; navigation: Navigation }) {
  const text = useText();
  const groups = cart.groups.filter((group) => !hasProblem(group));
  const [choices, setChoices] = useState<Record<string, Chosen>>({});
  const [key, setKey] = useState(newKey);
  const addresses = useAddresses();
  const place = usePlace((state) => state.place);
  const address = addresses.data?.find(({ id }) => id === place?.addressId);

  const chosenOf = (group: CartGroup) => choices[group.locationId] ?? start(group);
  const wanted = groups.map((group) => toChoice(group, chosenOf(group)));
  const complete = wanted.filter((choice) => choice !== null);
  const needsAddress = complete.some((choice) => choice.method === 'DELIVERY');
  const possible = complete.length > 0 && complete.length === wanted.length && (address || !needsAddress);
  const request: QuoteRequest | null = possible
    ? { groups: complete, ...(needsAddress && address ? { addressId: address.id } : {}) }
    : null;
  const quote = useQuote(request);

  const order = useChange(placeOrder, ({ id }) =>
    navigation.reset({ index: 1, routes: [{ name: 'Tabs' }, { name: 'Order', params: { orderId: id } }] }),
  );
  function change(group: CartGroup, part: Partial<Chosen>) {
    setChoices({ ...choices, [group.locationId]: { ...chosenOf(group), ...part } });
    order.reset();
    // Another request must not count as a repetition of the last one.
    setKey(newKey());
  }
  const changed = errorCode(order.error) === 'QUOTE_CHANGED';
  const failedAt = errorDetails(quote.error).locationId;

  return (
    <Screen
      hasHeader
      action={
        <>
          {quote.error ? <Notice text={problemText(quote.error, text)} /> : null}
          {order.error ? <Notice text={problemText(order.error, text)} /> : null}
          {quote.data ? (
            <Line
              strong
              label={text('checkout.total')}
              value={formatMoney(quote.data.total, currentLanguage())}
            />
          ) : null}
          <Button
            label={text(changed ? 'checkout.agree' : 'checkout.order')}
            disabled={!quote.data || quote.isFetching}
            busy={order.isPending}
            onPress={() => {
              if (request && quote.data) order.mutate({ request, quoteHash: quote.data.quoteHash, key });
            }}
          />
        </>
      }
    >
      <Title>{text('checkout.title')}</Title>
      {groups.length === 0 ? <Hint>{text('cart.empty')}</Hint> : null}
      {needsAddress ? (
        <LinkRow
          title={address ? address.address.label : text('place.choose')}
          detail={address ? `${address.address.landmark}, ${address.address.city}` : text('checkout.address')}
          onPress={() => navigation.navigate('Addresses')}
        />
      ) : null}
      {groups.map((group) => (
        <GroupCard
          key={group.locationId}
          group={group}
          chosen={chosenOf(group)}
          quote={quote.data?.groups.find((item) => item.locationId === group.locationId)}
          error={failedAt === group.locationId ? quote.error : null}
          onChange={(part) => change(group, part)}
        />
      ))}
      {quote.data?.warnings.map((warning) =>
        warning === 'DISTANCE_ESTIMATED' || warning === 'STOCK_NOT_COUNTED' ? (
          <Hint key={warning}>{text(`checkout.${warning}`)}</Hint>
        ) : null,
      )}
      <Hint>{text('checkout.payAbout')}</Hint>
    </Screen>
  );
}

interface GroupCardProps {
  group: CartGroup;
  chosen: Chosen;
  quote: QuoteGroup | undefined;
  error: unknown;
  onChange(part: Partial<Chosen>): void;
}
function GroupCard({ group, chosen, quote, error, onChange }: GroupCardProps) {
  const text = useText();
  const when = useWhen();
  const money = (amount: number) => formatMoney(amount, currentLanguage());
  const windows = choicesOf(group);
  const cashAllowed = errorDetails(error).cashAllowed;
  const methods = DELIVERY_METHODS.filter((method) => method === 'PICKUP' || group.deliveryOffered);
  return (
    <Card>
      <Heading>{group.supplierName}</Heading>
      <Hint>{group.locationName}</Hint>
      <Choice
        label={text('checkout.method')}
        value={chosen.method}
        options={methods.map((value) => ({ value, label: text(`method.${value}`) }))}
        onChange={(method) => onChange({ method })}
      />
      {windows.length === 0 ? (
        <Notice text={text('checkout.noTime')} />
      ) : (
        <Choice
          label={text('checkout.time')}
          value={String(chosen.window)}
          options={windows.slice(0, 6).map(({ start, end }, index) => ({
            value: String(index),
            label: when.window(start.toISOString(), end.toISOString()),
          }))}
          onChange={(value) => onChange({ window: Number(value) })}
        />
      )}
      <Choice
        label={text('checkout.payment')}
        value={chosen.paymentMethod}
        options={PAYMENT_METHODS.map((value) => ({ value, label: text(`pay.${value}`) }))}
        onChange={(paymentMethod) => onChange({ paymentMethod, plannedCash: undefined })}
      />
      {errorCode(error) === 'CASH_LIMIT' && typeof cashAllowed === 'number' && cashAllowed > 0 ? (
        <Button
          kind="plain"
          label={text('checkout.split', { cash: money(cashAllowed) })}
          onPress={() => onChange({ paymentMethod: 'BANK_TRANSFER', plannedCash: cashAllowed })}
        />
      ) : null}
      {quote ? (
        <>
          <Line label={text('order.goods')} value={money(quote.items)} />
          {quote.method === 'DELIVERY' ? (
            <Line
              label={
                quote.vehicleClass
                  ? text('checkout.truck', {
                      vehicle: text(`vehicle.${quote.vehicleClass}`),
                      trips: quote.trips,
                      km: quote.distanceKm ?? 0,
                    })
                  : text('order.delivery')
              }
              value={money(quote.deliveryFee)}
            />
          ) : null}
          <Line strong label={text('order.total')} value={money(quote.total)} />
          {quote.vat > 0 ? <Hint>{text('order.vat', { vat: money(quote.vat) })}</Hint> : null}
          {chosen.plannedCash !== undefined ? (
            <Hint>
              {text('checkout.parts', {
                cash: money(chosen.plannedCash),
                rest: money(Math.max(0, quote.total - chosen.plannedCash)),
              })}
            </Hint>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
