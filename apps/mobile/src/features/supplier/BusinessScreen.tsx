import type { SupplierInput, SupplierView } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { FormProvider, useForm } from 'react-hook-form';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormCheckbox, FormDate, FormProblems, FormText } from '../../components/Fields';
import { Hint, Loaded, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useSession } from '../../stores/session';
import { canEdit, registerSupplier, saveSupplier, useSupplier } from './api';
import { businessForm, businessValues } from './forms';

/** Registers a new business, or changes the details of an existing one. */
export function BusinessScreen() {
  const registered = useSession((state) =>
    state.user?.roles.some((grant) => grant.role === 'supplier_owner'),
  );
  return registered ? <ExistingBusiness /> : <BusinessForm />;
}

function ExistingBusiness() {
  const query = useSupplier();
  if (query.data) return <BusinessForm supplier={query.data} />;
  return (
    <Screen hasHeader>
      <Loaded query={query}>{() => null}</Loaded>
    </Screen>
  );
}

function BusinessForm({ supplier }: { supplier?: SupplierView }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const form = useForm({
    resolver: zodResolver(businessForm),
    defaultValues: businessValues(supplier?.profile),
  });
  const send: (input: SupplierInput) => Promise<unknown> = supplier ? saveSupplier : registerSupplier;
  const save = useChange(send, () =>
    // Registering changes the tabs, so the business tab has to be opened by name.
    navigation.popTo('Tabs', { screen: 'tabs.business' }),
  );
  const submit = form.handleSubmit((input) => save.mutate(input));
  const editable = !supplier || canEdit(supplier.status);

  return (
    <FormProvider {...form}>
      <Screen
        hasHeader
        action={
          <>
            <FormProblems />
            {save.error ? <Notice text={errorText(save.error, text)} /> : null}
            {editable ? (
              <Button label={text('common.save')} onPress={() => void submit()} busy={save.isPending} />
            ) : (
              <Hint>{text('business.locked')}</Hint>
            )}
          </>
        }
      >
        <Title>{text(supplier ? 'business.details' : 'business.register')}</Title>
        {supplier?.status === 'APPROVED' ? <Hint>{text('business.recheck')}</Hint> : null}
        <FormText name="tradeName" label="business.tradeName" maxLength={150} />
        <FormText name="legalName" label="business.legalName" maxLength={150} />
        <FormText
          name="tin"
          label="business.tin"
          hint="business.tinHint"
          keyboardType="number-pad"
          maxLength={10}
        />
        <FormCheckbox name="vatRegistered" label="business.vat" />
        <FormText name="licence.number" label="business.licenceNumber" maxLength={60} />
        <FormText
          name="licence.categories"
          label="business.categories"
          hint="business.categoriesHint"
          maxLength={500}
        />
        <FormDate name="licence.expiresAt" label="business.expiresAt" />
      </Screen>
    </FormProvider>
  );
}
