import { formatMoney, formatQty, localText, type SupplierOrderView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useEffect } from 'react';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Badge, BigCode, Line } from '../../components/Info';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { call, openDirections } from '../../components/outside';
import { ReasonButton } from '../../components/ReasonButton';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { answerDelivery, reorder, takeStep, useOrder } from './api';
import { History, ItemLines, Payments, Totals } from './PartInfo';
import { canPay, ORDER_TONE, PART_TONE } from './status';

const REFRESH_MS = 30_000;

/** One order with every shop in it: where it is, what to do next, what it costs (C-15, C-16). */
export function OrderScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Order'>) {
  const text = useText();
  const order = useOrder(route.params.orderId);
  useRefetchOnFocus(order.refetch);
  const { refetch } = order;
  useEffect(() => {
    const timer = setInterval(() => void refetch(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [refetch]);
  const again = useChange(reorder, () => navigation.navigate('Tabs', { screen: 'tabs.cart' }));
  return (
    <Screen hasHeader>
      <Loaded query={order}>
        {(view) => (
          <>
            <Title>{view.number}</Title>
            <Badge tone={ORDER_TONE[view.status]} text={text(`orders.status.${view.status}`)} />
            {view.supplierOrders.map((part) => (
              <PartCard key={part.id} part={part} />
            ))}
            {view.supplierOrders.length > 1 ? (
              <Line
                strong
                label={text('checkout.total')}
                value={formatMoney(view.total, currentLanguage())}
              />
            ) : null}
            {again.error ? <Notice text={errorText(again.error, text)} /> : null}
            <Button
              kind="plain"
              label={text('orders.again')}
              busy={again.isPending}
              onPress={() => again.mutate(view.id)}
            />
          </>
        )}
      </Loaded>
    </Screen>
  );
}

function PartCard({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const when = useWhen();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const partId = part.id;
  const pickup = part.method === 'PICKUP';
  const { deliveryCode, driverPhone, pickupPhone } = part;
  return (
    <Card>
      <Heading>{part.supplierName}</Heading>
      <Badge tone={PART_TONE[part.status]} text={text(`order.status.${part.status}`)} />
      <Text className="text-body text-ink">{text(`order.next.${part.status}`)}</Text>
      {part.respondBy ? <Hint>{text('order.answerBy', { when: when.full(part.respondBy) })}</Hint> : null}
      {part.disputed ? <Notice text={text('order.disputed')} /> : null}
      {part.revision && part.status === 'REVISED' ? <RevisionAnswer part={part} /> : null}
      {deliveryCode ? (
        <BigCode label={text(pickup ? 'order.pickupCode' : 'order.deliveryCode')} code={deliveryCode} />
      ) : null}
      {part.needsCustomerConfirmation && part.deliveryId ? <DeliveryAnswer id={part.deliveryId} /> : null}
      <Hint>{`${text(`method.${part.method}`)}: ${when.window(part.windowStart, part.windowEnd)}`}</Hint>
      {driverPhone ? (
        <Button kind="plain" label={text('order.callDriver')} onPress={() => call(driverPhone)} />
      ) : null}
      {pickupPhone ? (
        <Button kind="plain" label={text('order.callShop')} onPress={() => call(pickupPhone)} />
      ) : null}
      {pickup ? (
        <Button
          kind="plain"
          label={text('order.directions')}
          onPress={() => openDirections(part.pickup.pin)}
        />
      ) : null}
      <ItemLines items={part.items} />
      <Totals part={part} />
      {canPay(part) ? (
        <Button
          kind={part.status === 'DELIVERED' ? 'main' : 'plain'}
          label={text('order.pay')}
          onPress={() => navigation.navigate('Pay', { partId })}
        />
      ) : null}
      <Payments partId={partId} asShop={false} />
      {part.status === 'COMPLETED' && !part.reviewed ? (
        <Button
          label={text('review.write')}
          onPress={() => navigation.navigate('Review', { partId, supplierName: part.supplierName })}
        />
      ) : null}
      <CancelButton part={part} />
      {part.status !== 'PENDING_SUPPLIER' && !part.disputed ? (
        <Button
          kind="plain"
          label={text('complaint.new')}
          onPress={() => navigation.navigate('NewComplaint', { partId })}
        />
      ) : null}
      <History part={part} />
    </Card>
  );
}

function CancelButton({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const cancel = useChange((reason: string) => takeStep(part, { action: 'cancel', reason }));
  if (part.cancelRequested) return <Hint>{text('order.cancelAsked')}</Hint>;
  const prepared = part.status === 'PREPARING' || part.status === 'READY';
  const free = ['PENDING_SUPPLIER', 'REVISED', 'ACCEPTED'].includes(part.status);
  if (!free && !prepared) return null;
  return (
    <>
      <ReasonButton
        label={text(prepared ? 'order.askCancel' : 'order.cancel')}
        question={text('order.why')}
        busy={cancel.isPending}
        onSend={cancel.mutate}
      />
      {cancel.error ? <Notice text={errorText(cancel.error, text)} /> : null}
    </>
  );
}

/** The changed terms next to the old ones, so that the difference is seen before answering. */
function RevisionAnswer({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const when = useWhen();
  const language = currentLanguage();
  const money = (amount: number) => formatMoney(amount, language);
  const answer = useChange((accept: boolean) => takeStep(part, { action: 'revision-answer', accept }));
  const { revision } = part;
  if (!revision) return null;
  const goods = revision.items.reduce((sum, item) => sum + Math.round((item.qty * item.unitPrice) / 1000), 0);
  return (
    <View className="gap-2 p-3 rounded-card border-2 border-warn bg-white">
      <Heading>{text('revision.title')}</Heading>
      <Text className="text-body text-ink">{revision.reason}</Text>
      {part.items.map((item) => {
        const next = revision.items.find(({ offerId }) => offerId === item.offerId);
        const unit = text(`unit.${item.unit}`);
        const words = (qty: number, price: number) => `${formatQty(qty)} ${unit} × ${money(price)}`;
        return (
          <View key={item.offerId}>
            <Text className="text-body font-semibold text-ink">{localText(item.name, language)}</Text>
            <Hint>{text('revision.before', { terms: words(item.qty, item.unitPrice) })}</Hint>
            <Text className="text-body text-ink">
              {next
                ? text('revision.now', { terms: words(next.qty, next.unitPrice) })
                : text('revision.removed')}
            </Text>
          </View>
        );
      })}
      {part.method === 'DELIVERY' ? (
        <Line label={text('order.delivery')} value={money(revision.deliveryFee)} />
      ) : null}
      <Line strong label={text('revision.total')} value={money(goods + revision.deliveryFee)} />
      <Hint>{text('order.answerBy', { when: when.full(revision.answerBy) })}</Hint>
      <Button label={text('revision.accept')} busy={answer.isPending} onPress={() => answer.mutate(true)} />
      <Button
        kind="plain"
        label={text('revision.decline')}
        busy={answer.isPending}
        onPress={() => answer.mutate(false)}
      />
      {answer.error ? <Notice text={errorText(answer.error, text)} /> : null}
    </View>
  );
}

/** The driver finished without the right code, so the customer is asked what really happened. */
function DeliveryAnswer({ id }: { id: string }) {
  const text = useText();
  const answer = useChange(answerDelivery);
  return (
    <View className="gap-2 p-3 rounded-card border-2 border-warn bg-white">
      <Text className="text-body text-ink">{text('order.didItArrive')}</Text>
      <Button
        label={text('order.itArrived')}
        busy={answer.isPending}
        onPress={() => answer.mutate({ id, agree: true })}
      />
      <ReasonButton
        label={text('order.notArrived')}
        question={text('payments.whatHappened')}
        busy={answer.isPending}
        onSend={(note) => answer.mutate({ id, agree: false, note })}
      />
      {answer.error ? <Notice text={errorText(answer.error, text)} /> : null}
    </View>
  );
}
