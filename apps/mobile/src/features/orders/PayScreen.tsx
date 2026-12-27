import { formatMoney, PAYMENT_METHODS, type PaymentMethod, parseBirr } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { errorText } from '../../api/errors';
import { newKey, useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { Line } from '../../components/Info';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { recordPayment, useIsShop, usePart } from './api';

const birr = (santim: number) => (santim / 100).toFixed(2).replace(/\.00$/, '');

/** The app never moves money. It shows where to pay and records what was paid (C-18). */
export function PayScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Pay'>) {
  const text = useText();
  const asShop = useIsShop();
  const { partId } = route.params;
  const part = usePart(partId);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [checked, setChecked] = useState(false);
  const [key] = useState(newKey);
  const send = useChange(recordPayment, navigation.goBack);

  const open = part.data ? Math.max(0, part.data.amountDue - part.data.paid) : 0;
  const amount = parseBirr(typed ?? birr(open));
  const chosen = method ?? part.data?.paymentMethod ?? null;
  const needsReference = chosen !== null && chosen !== 'CASH';
  const badAmount = !amount || amount > open;
  const badReference = needsReference && reference.trim().length < 3;

  function save() {
    setChecked(true);
    if (!amount || badAmount || badReference || !chosen) return;
    const input = { amount, method: chosen, ...(needsReference ? { reference } : {}) };
    send.mutate({ partId, key, input });
  }
  const accounts = part.data?.paymentAccounts?.filter((account) => account.method === chosen) ?? [];
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button label={text('payments.save')} onPress={save} busy={send.isPending} disabled={!part.data} />
        </>
      }
    >
      <Title>{text(asShop ? 'payments.recordShop' : 'order.pay')}</Title>
      <Loaded query={part}>
        {(view) => (
          <>
            <Hint>{view.number}</Hint>
            <Line strong label={text('payments.open')} value={formatMoney(open, currentLanguage())} />
            <Hint>{text(asShop ? 'payments.aboutShop' : 'payments.about')}</Hint>
            <Choice
              label={text('payments.how')}
              value={chosen}
              options={PAYMENT_METHODS.map((value) => ({ value, label: text(`pay.${value}`) }))}
              onChange={setMethod}
            />
            {accounts.map((account) => (
              <Card key={account.accountNumber}>
                <Heading>{account.provider}</Heading>
                <Line label={text('payment.accountName')} value={account.accountName} />
                <Line strong label={text('payment.accountNumber')} value={account.accountNumber} />
              </Card>
            ))}
            {!asShop && needsReference && accounts.length === 0 ? (
              <Notice text={text('payments.noAccount')} />
            ) : null}
            <TextField
              label={text('payments.amount')}
              value={typed ?? birr(open)}
              onChangeText={setTyped}
              keyboardType="decimal-pad"
              maxLength={13}
              error={checked && badAmount ? text('form.check') : undefined}
            />
            {needsReference ? (
              <TextField
                label={text('payments.reference')}
                hint={text('payments.referenceHint')}
                value={reference}
                onChangeText={setReference}
                autoCapitalize="characters"
                maxLength={80}
                error={checked && badReference ? text('error.REFERENCE_REQUIRED') : undefined}
              />
            ) : null}
          </>
        )}
      </Loaded>
    </Screen>
  );
}
