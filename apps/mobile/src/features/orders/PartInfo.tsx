import { formatMoney, formatQty, localText, type OrderItemView, type SupplierOrderView } from '@hm/shared';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Badge, Line } from '../../components/Info';
import { Heading, Hint, Loaded } from '../../components/Layout';
import { ReasonButton } from '../../components/ReasonButton';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import { answerPayment, usePayments } from './api';
import { PAYMENT_TONE } from './status';

/** The goods with quantity and price, and what was delivered when that differs. */
export function ItemLines({ items }: { items: readonly OrderItemView[] }) {
  const text = useText();
  const language = currentLanguage();
  return items.map((item) => {
    const unit = text(`unit.${item.unit}`);
    const less = item.deliveredQty !== undefined && item.deliveredQty !== item.qty;
    return (
      <View key={item.offerId}>
        <Line
          label={`${formatQty(item.qty)} ${unit} ${localText(item.name, language)}`}
          value={formatMoney(item.lineTotal, language)}
        />
        <Hint>{text('offer.per', { price: formatMoney(item.unitPrice, language), unit })}</Hint>
        {less ? (
          <Notice text={text('order.delivered', { qty: formatQty(item.deliveredQty ?? 0), unit })} />
        ) : null}
      </View>
    );
  });
}

export function Totals({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const money = (amount: number) => formatMoney(amount, currentLanguage());
  return (
    <View className="gap-1 pt-3 border-t border-stone-300">
      <Line label={text('order.goods')} value={money(part.itemsTotal)} />
      {part.method === 'DELIVERY' ? (
        <Line label={text('order.delivery')} value={money(part.deliveryFee)} />
      ) : null}
      <Line strong label={text('order.total')} value={money(part.total)} />
      {part.vat > 0 ? <Hint>{text('order.vat', { vat: money(part.vat) })}</Hint> : null}
      {part.amountDue !== part.total && part.amountDue > 0 ? (
        <Line strong label={text('order.due')} value={money(part.amountDue)} />
      ) : null}
      {part.paid > 0 ? <Line label={text('order.paid')} value={money(part.paid)} /> : null}
    </View>
  );
}

/** What happened and when. The reason is shown when somebody gave one. */
export function History({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const when = useWhen();
  return (
    <View className="gap-2">
      <Heading>{text('order.history')}</Heading>
      {part.history.map((entry) => (
        <View key={`${entry.at}${entry.to}`} className="pl-3 border-l-2 border-brand">
          <Text className="text-body text-ink">{text(`order.status.${entry.to}`)}</Text>
          <Hint>{when.full(entry.at)}</Hint>
          {entry.reason ? <Hint>{entry.reason}</Hint> : null}
        </View>
      ))}
    </View>
  );
}

/** Everything that was paid for this part. The shop says whether the money arrived. */
export function Payments({ partId, asShop }: { partId: string; asShop: boolean }) {
  const text = useText();
  const when = useWhen();
  const payments = usePayments(partId);
  const answer = useChange(answerPayment);
  return (
    <Loaded query={payments}>
      {(list) =>
        list.length === 0 ? null : (
          <View className="gap-3">
            <Heading>{text('payments.title')}</Heading>
            {list.map(({ id, payment, status, recordedAt, flags }) => (
              <View key={id} className="gap-2 pt-2 border-t border-stone-300">
                <Line
                  label={text(`pay.${payment.method}`)}
                  value={formatMoney(payment.amount, currentLanguage())}
                />
                {payment.reference ? <Hint>{payment.reference}</Hint> : null}
                <Hint>{when.full(recordedAt)}</Hint>
                <Badge tone={PAYMENT_TONE[status]} text={text(`payments.${status}`)} />
                {flags.length > 0 ? <Hint>{text('payments.overCash')}</Hint> : null}
                {asShop && status === 'RECORDED' ? (
                  <>
                    <Button
                      label={text('payments.received')}
                      busy={answer.isPending}
                      onPress={() => answer.mutate({ id, received: true })}
                    />
                    <ReasonButton
                      label={text('payments.notReceived')}
                      question={text('payments.whatHappened')}
                      busy={answer.isPending}
                      onSend={(note) => answer.mutate({ id, received: false, note })}
                    />
                  </>
                ) : null}
              </View>
            ))}
            {answer.error ? <Notice text={errorText(answer.error, text)} /> : null}
          </View>
        )
      }
    </Loaded>
  );
}
