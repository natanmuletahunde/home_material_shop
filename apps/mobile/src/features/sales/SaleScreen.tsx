import { formatMoney, type SupplierOrderView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Badge } from '../../components/Info';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { call } from '../../components/outside';
import { ReasonButton } from '../../components/ReasonButton';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { answerCancel, takeStep, useDelivery, usePart } from '../orders/api';
import { History, ItemLines, Payments, Totals } from '../orders/PartInfo';
import { canPay, PART_TONE } from '../orders/status';

/** One order as the shop sees it, with the next step on top (S-10). */
export function SaleScreen({ route }: NativeStackScreenProps<RootStackParams, 'Sale'>) {
  const part = usePart(route.params.partId);
  useRefetchOnFocus(part.refetch);
  return (
    <Screen hasHeader>
      <Loaded query={part}>{(view) => <Sale part={view} />}</Loaded>
    </Screen>
  );
}

function Sale({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const when = useWhen();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const { customerPhone } = part;
  return (
    <>
      <Title>{part.number}</Title>
      <Badge tone={PART_TONE[part.status]} text={text(`order.status.${part.status}`)} />
      {part.respondBy ? <Notice text={text('order.answerBy', { when: when.full(part.respondBy) })} /> : null}
      {part.disputed ? <Notice text={text('order.disputed')} /> : null}
      <NextStep part={part} />
      <Card>
        <Heading>{text(`method.${part.method}`)}</Heading>
        <Text className="text-body text-ink">{when.window(part.windowStart, part.windowEnd)}</Text>
        {part.dropOff ? (
          <>
            <Text className="text-body text-ink">
              {[part.dropOff.landmark, part.dropOff.subCity, part.dropOff.city].filter(Boolean).join(', ')}
            </Text>
            {part.dropOff.directions ? <Hint>{part.dropOff.directions}</Hint> : null}
          </>
        ) : (
          <Hint>{text('sale.area', { area: part.dropArea })}</Hint>
        )}
        {part.distanceKm !== undefined ? <Hint>{text('shop.km', { km: part.distanceKm })}</Hint> : null}
        {part.vehicleClass ? (
          <Hint>
            {text('sale.truck', { vehicle: text(`vehicle.${part.vehicleClass}`), trips: part.trips })}
          </Hint>
        ) : null}
        {part.customerName ? <Text className="text-body text-ink">{part.customerName}</Text> : null}
        {customerPhone ? (
          <Button kind="plain" label={text('job.call')} onPress={() => call(customerPhone)} />
        ) : (
          <Hint>{text('sale.contactLater')}</Hint>
        )}
      </Card>
      <Card>
        <ItemLines items={part.items} />
        <Totals part={part} />
        <Hint>{text('sale.payment', { method: text(`pay.${part.paymentMethod}`) })}</Hint>
        {part.paymentMethod !== 'CASH' && part.plannedCash > 0 ? (
          <Hint>
            {text('checkout.parts', {
              cash: formatMoney(part.plannedCash, currentLanguage()),
              rest: formatMoney(Math.max(0, part.total - part.plannedCash), currentLanguage()),
            })}
          </Hint>
        ) : null}
      </Card>
      {canPay(part) ? (
        <Button
          kind={part.status === 'DELIVERED' ? 'main' : 'plain'}
          label={text('payments.recordShop')}
          onPress={() => navigation.navigate('Pay', { partId: part.id })}
        />
      ) : null}
      <Payments partId={part.id} asShop />
      <History part={part} />
    </>
  );
}

function NextStep({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const step = useChange((input: Parameters<typeof takeStep>[1]) => takeStep(part, input));
  const answer = useChange(answerCancel);
  const failure = step.error ?? answer.error;
  const partId = part.id;
  const go = (action: 'accept' | 'prepare' | 'ready') => (
    <Button label={text(`sale.${action}`)} busy={step.isPending} onPress={() => step.mutate({ action })} />
  );
  return (
    <View className="gap-2">
      {part.cancelRequested ? (
        <Card>
          <Heading>{text('sale.wantsCancel')}</Heading>
          <Button
            label={text('sale.allowCancel')}
            busy={answer.isPending}
            onPress={() => answer.mutate({ id: partId, approve: true, reason: text('sale.allowCancel') })}
          />
          <ReasonButton
            label={text('sale.refuseCancel')}
            question={text('order.why')}
            busy={answer.isPending}
            onSend={(reason) => answer.mutate({ id: partId, approve: false, reason })}
          />
        </Card>
      ) : null}
      {part.status === 'PENDING_SUPPLIER' ? (
        <>
          {go('accept')}
          <Button
            kind="plain"
            label={text('sale.revise')}
            onPress={() => navigation.navigate('Revise', { partId })}
          />
          <ReasonButton
            label={text('sale.reject')}
            question={text('order.why')}
            busy={step.isPending}
            onSend={(reason) => step.mutate({ action: 'reject', reason })}
          />
        </>
      ) : null}
      {part.status === 'REVISED' ? <Hint>{text('sale.waitCustomer')}</Hint> : null}
      {part.status === 'ACCEPTED' ? go('prepare') : null}
      {part.status === 'PREPARING' ? go('ready') : null}
      {part.status === 'READY' && part.method === 'PICKUP' ? (
        <Button label={text('sale.handOver')} onPress={() => navigation.navigate('HandOver', { partId })} />
      ) : null}
      {part.status === 'DELIVERY_FAILED' ? (
        <Button label={text('sale.return')} onPress={() => navigation.navigate('Return', { partId })} />
      ) : null}
      {part.method === 'DELIVERY' ? <Driver part={part} /> : null}
      {failure ? <Notice text={errorText(failure, text)} /> : null}
    </View>
  );
}

/** Who drives. A driver can be changed until the goods have left. */
function Driver({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const delivery = useDelivery(part.deliveryId);
  const canAssign = ['ACCEPTED', 'PREPARING', 'READY'].includes(part.status) && !part.cancelRequested;
  const view = delivery.data;
  const current = view && view.status !== 'FAILED' ? view : null;
  return (
    <>
      {view ? (
        <Card>
          <Text className="text-body font-semibold text-ink">
            {`${view.driverName} · ${view.vehiclePlate}`}
          </Text>
          <Hint>{text(`job.status.${view.status}`)}</Hint>
          {view.failureReason ? <Notice text={failText(view.failureReason, text)} /> : null}
          {view.note ? <Hint>{view.note}</Hint> : null}
        </Card>
      ) : null}
      {canAssign ? (
        <Button
          kind={part.status === 'READY' && !current ? 'main' : 'plain'}
          label={text(current ? 'sale.changeDriver' : 'sale.chooseDriver')}
          onPress={() => navigation.navigate('Assign', { partId: part.id })}
        />
      ) : null}
    </>
  );
}

function failText(reason: string, text: ReturnType<typeof useText>): string {
  return text(`fail.${reason as 'REFUSED'}`);
}
