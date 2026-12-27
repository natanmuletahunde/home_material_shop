import { formatMoney, type RefundView } from '@hm/shared';
import { useState } from 'react';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import type { Photo } from '../../api/uploads';
import { Button } from '../../components/Button';
import { Badge, Line } from '../../components/Info';
import { Card, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { PhotoField } from '../../components/PhotoField';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import { answerRefund, proveRefund, useIsShop, useRefunds } from './api';
import { REFUND_TONE } from './status';

/** Money the shop has to give back. Shops pay and enter the reference, customers confirm (S-11). */
export function RefundsScreen() {
  const text = useText();
  const refunds = useRefunds();
  useRefetchOnFocus(refunds.refetch);
  return (
    <Screen hasHeader>
      <Title>{text('refund.title')}</Title>
      <Loaded query={refunds}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('refund.none')}</Hint>
          ) : (
            <>
              {list.map((view) => (
                <RefundCard key={view.id} view={view} />
              ))}
              <MoreButton query={refunds} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

function RefundCard({ view }: { view: RefundView }) {
  const text = useText();
  const when = useWhen();
  const asShop = useIsShop();
  const answer = useChange(answerRefund);
  return (
    <Card>
      <Line strong label={view.orderNumber} value={formatMoney(view.refund.amount, currentLanguage())} />
      <Badge tone={REFUND_TONE[view.status]} text={text(`refund.${view.status}`)} />
      <Hint>{view.refund.reason}</Hint>
      {view.dueAt ? <Hint>{text('refund.due', { date: when.date(view.dueAt) })}</Hint> : null}
      {view.reference ? <Hint>{text('refund.reference', { reference: view.reference })}</Hint> : null}
      {asShop && view.status === 'APPROVED' ? <Proof id={view.id} /> : null}
      {!asShop && view.status === 'PAID' ? (
        <>
          <Button
            label={text('payments.received')}
            busy={answer.isPending}
            onPress={() => answer.mutate({ id: view.id, received: true })}
          />
          <Button
            kind="plain"
            label={text('payments.notReceived')}
            busy={answer.isPending}
            onPress={() => answer.mutate({ id: view.id, received: false })}
          />
        </>
      ) : null}
      {answer.error ? <Notice text={errorText(answer.error, text)} /> : null}
    </Card>
  );
}

function Proof({ id }: { id: string }) {
  const text = useText();
  const [reference, setReference] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  const send = useChange(proveRefund);
  return (
    <>
      <TextField
        label={text('payments.reference')}
        value={reference}
        onChangeText={setReference}
        autoCapitalize="characters"
        maxLength={80}
      />
      <PhotoField photos={photos} onChange={setPhotos} max={1} />
      {send.error ? <Notice text={errorText(send.error, text)} /> : null}
      <Button
        label={text('refund.paid')}
        disabled={reference.trim().length < 3}
        busy={send.isPending}
        onPress={() => send.mutate({ id, reference, photos })}
      />
    </>
  );
}
