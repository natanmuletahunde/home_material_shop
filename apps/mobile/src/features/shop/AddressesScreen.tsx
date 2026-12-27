import { type AddressInput, type AddressView, ROAD_TYPES, VEHICLE_CLASSES } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormCheckbox, FormChoice, FormProblems, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { usePlace } from '../../stores/place';
import { useSession } from '../../stores/session';
import { PinFields } from '../supplier/BranchScreen';
import { addressForm, addressValues } from './addressForm';
import { removeAddress, saveAddress, useAddresses } from './api';

/** Delivery places of the customer. The chosen one is used for prices and orders (C-12). */
export function AddressesScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Addresses'>) {
  const text = useText();
  const addresses = useAddresses();
  const { place, choose } = usePlace();
  async function use({ id, address }: AddressView) {
    await choose({ label: address.label, pin: address.pin, addressId: id });
    navigation.goBack();
  }
  return (
    <Screen
      hasHeader
      action={<Button label={text('address.new')} onPress={() => navigation.navigate('Address', {})} />}
    >
      <Title>{text('address.title')}</Title>
      <Loaded query={addresses}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('address.none')}</Hint>
          ) : (
            list.map((view) => (
              <Card key={view.id}>
                <Heading>{view.address.label}</Heading>
                <Hint>{`${view.address.landmark}, ${view.address.subCity ?? view.address.city}`}</Hint>
                {place?.addressId === view.id ? (
                  <Hint>{text('address.chosen')}</Hint>
                ) : (
                  <Button label={text('address.use')} onPress={() => void use(view)} />
                )}
                <Button
                  kind="plain"
                  label={text('address.change')}
                  onPress={() => navigation.navigate('Address', { addressId: view.id })}
                />
              </Card>
            ))
          )
        }
      </Loaded>
    </Screen>
  );
}

type Props = NativeStackScreenProps<RootStackParams, 'Address'>;
export function AddressScreen({ navigation, route }: Props) {
  const addresses = useAddresses();
  const { addressId } = route.params;
  const view = addresses.data?.find(({ id }) => id === addressId);
  if (!addressId || view) return <AddressForm view={view} onDone={navigation.goBack} />;
  return (
    <Screen hasHeader>
      <Loaded query={addresses}>{() => null}</Loaded>
    </Screen>
  );
}

function AddressForm({ view, onDone }: { view: AddressView | undefined; onDone(): void }) {
  const text = useText();
  const phone = useSession((state) => state.user?.phone);
  const { place, choose } = usePlace();
  const form = useForm({
    resolver: zodResolver(addressForm),
    defaultValues: addressValues(view?.address, phone),
  });
  const knowsRoad = useWatch({ control: form.control, name: 'knowsRoad' });
  const save = useChange(async (input: AddressInput) => {
    const { id, address } = await saveAddress(view?.id, input);
    await choose({ label: address.label, pin: address.pin, addressId: id });
  }, onDone);
  const remove = useChange(async (id: string) => {
    await removeAddress(id);
    if (place?.addressId === id) await choose(null);
  }, onDone);
  const failure = save.error ?? remove.error;
  return (
    <FormProvider {...form}>
      <Screen
        hasHeader
        action={
          <>
            <FormProblems />
            {failure ? <Notice text={errorText(failure, text)} /> : null}
            <Button
              label={text('common.save')}
              onPress={() => void form.handleSubmit((input) => save.mutate(input))()}
              busy={save.isPending}
            />
          </>
        }
      >
        <Title>{text(view ? 'address.change' : 'address.new')}</Title>
        <FormText name="label" label="address.label" hint="address.labelHint" maxLength={40} />
        <PinFields hint="address.pinHint" />
        <FormText name="landmark" label="branch.landmark" hint="branch.landmarkHint" maxLength={200} />
        <FormText name="city" label="branch.city" maxLength={80} />
        <FormText name="subCity" label="branch.subCity" optional maxLength={80} />
        <FormText name="woreda" label="branch.woreda" optional maxLength={40} />
        <FormText name="houseNo" label="address.houseNo" optional maxLength={40} />
        <FormText name="directions" label="branch.directions" optional multiline maxLength={500} />
        <FormText name="phone" label="address.phone" keyboardType="phone-pad" maxLength={19} />
        <FormCheckbox name="knowsRoad" label="address.road" />
        {knowsRoad ? (
          <Card>
            <FormChoice
              name="access.maxVehicleClass"
              label="address.largest"
              options={VEHICLE_CLASSES.map((value) => ({ value, label: text(`vehicle.${value}`) }))}
            />
            <FormChoice
              name="access.roadType"
              label="address.roadType"
              options={ROAD_TYPES.map((value) => ({ value, label: text(`road.${value}`) }))}
            />
            <FormCheckbox name="access.unloadingHelp" label="address.help" />
          </Card>
        ) : null}
        {view ? <RemoveButton onPress={() => remove.mutate(view.id)} busy={remove.isPending} /> : null}
      </Screen>
    </FormProvider>
  );
}
