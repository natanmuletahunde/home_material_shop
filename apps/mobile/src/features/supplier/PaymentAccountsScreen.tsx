import type { PaymentAccount, SupplierView } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { Text } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChoice, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import { canEdit, saveSupplier, useSupplier } from './api';
import { accountForm, accountValues } from './forms';

export function PaymentAccountsScreen() {
  const text = useText();
  const supplier = useSupplier();
  return (
    <Screen hasHeader>
      <Title>{text('payment.title')}</Title>
      <Hint>{text('payment.about')}</Hint>
      <Loaded query={supplier}>{(data) => <Accounts supplier={data} />}</Loaded>
    </Screen>
  );
}

function Accounts({ supplier }: { supplier: SupplierView }) {
  const text = useText();
  const accounts = supplier.profile.paymentAccounts ?? [];
  const form = useForm({ resolver: zodResolver(accountForm), defaultValues: accountValues });
  const method = useWatch({ control: form.control, name: 'method' });
  const save = useChange((paymentAccounts: PaymentAccount[]) =>
    saveSupplier({ ...supplier.profile, paymentAccounts }),
  );
  const add = form.handleSubmit((account) =>
    save.mutate([...accounts, account], { onSuccess: () => form.reset() }),
  );

  const failure = save.error ? <Notice text={errorText(save.error, text)} /> : null;
  const editable = canEdit(supplier.status);
  return (
    <>
      {accounts.length === 0 ? <Hint>{text('payment.none')}</Hint> : null}
      {accounts.map((account) => (
        <Card key={`${account.method} ${account.provider} ${account.accountNumber}`}>
          <Heading>{account.provider}</Heading>
          <Text className="text-body text-ink">{account.accountNumber}</Text>
          <Hint>{account.accountName}</Hint>
          {editable ? (
            <RemoveButton
              busy={save.isPending}
              onPress={() => save.mutate(accounts.filter((other) => other !== account))}
            />
          ) : null}
        </Card>
      ))}
      {editable ? (
        <FormProvider {...form}>
          <Heading>{text('common.add')}</Heading>
          <FormChoice
            name="method"
            label="payment.method"
            options={[
              { value: 'BANK_TRANSFER', label: text('payment.BANK_TRANSFER') },
              { value: 'TELEBIRR', label: text('payment.TELEBIRR') },
            ]}
          />
          {method === 'BANK_TRANSFER' ? (
            <FormText name="provider" label="payment.provider" maxLength={80} />
          ) : null}
          <FormText name="accountName" label="payment.accountName" maxLength={120} />
          <FormText
            name="accountNumber"
            label="payment.accountNumber"
            keyboardType="number-pad"
            maxLength={40}
          />
          {failure}
          <Button label={text('common.add')} onPress={() => void add()} busy={save.isPending} />
        </FormProvider>
      ) : (
        <Hint>{text('business.locked')}</Hint>
      )}
    </>
  );
}
