import { formatMinutes, type LocationInput, type LocationView, type TranslationKey } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { FormProvider, useController, useForm, useFormContext, useWatch } from 'react-hook-form';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormCheckbox, FormChecks, FormProblems, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { readLocation } from '../../components/location';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { canEdit, removeBranch, saveBranch, useBranches, useSupplier } from './api';
import { branchForm, branchValues } from './forms';

type Props = NativeStackScreenProps<RootStackParams, 'Branch'>;
const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;

export function BranchScreen({ navigation, route }: Props) {
  const branches = useBranches();
  const { locationId } = route.params;
  if (!locationId) return <BranchForm onDone={navigation.goBack} />;
  const branch = branches.data?.find((item) => item.id === locationId);
  if (branch) return <BranchForm branch={branch} onDone={navigation.goBack} />;
  return (
    <Screen hasHeader>
      <Loaded query={branches}>{() => null}</Loaded>
    </Screen>
  );
}

function BranchForm({ branch, onDone }: { branch?: LocationView; onDone(): void }) {
  const text = useText();
  const status = useSupplier().data?.status;
  const form = useForm({
    resolver: zodResolver(branchForm),
    defaultValues: branchValues(branch?.location),
  });
  const delivers = useWatch({ control: form.control, name: 'deliveryEnabled' });
  const save = useChange((input: LocationInput) => saveBranch(branch?.id, input), onDone);
  const remove = useChange(removeBranch, onDone);
  const submit = form.handleSubmit((input) => save.mutate(input));
  const failure = save.error ?? remove.error;

  return (
    <FormProvider {...form}>
      <Screen
        hasHeader
        action={
          <>
            <FormProblems />
            {failure ? <Notice text={errorText(failure, text)} /> : null}
            {status && !canEdit(status) ? (
              <Hint>{text('business.locked')}</Hint>
            ) : (
              <Button label={text('common.save')} onPress={() => void submit()} busy={save.isPending} />
            )}
          </>
        }
      >
        <Title>{branch ? branch.location.name : text('branch.new')}</Title>
        <FormText name="name" label="branch.name" maxLength={120} />
        <FormText name="phone" label="branch.phone" keyboardType="phone-pad" maxLength={19} />
        <FormText name="address.city" label="branch.city" maxLength={80} />
        <FormText name="address.subCity" label="branch.subCity" optional maxLength={80} />
        <FormText name="address.woreda" label="branch.woreda" optional maxLength={40} />
        <FormText
          name="address.landmark"
          label="branch.landmark"
          hint="branch.landmarkHint"
          maxLength={200}
        />
        <FormText name="address.directions" label="branch.directions" optional multiline maxLength={500} />
        <PinFields hint={branch?.pinVerified ? 'branch.moved' : 'branch.locationHint'} />
        <FormChecks
          name="days"
          label="branch.days"
          options={WEEK.map((day) => ({ value: day, label: text(`day.${day}`) }))}
        />
        <TimeField name="opens" label="branch.opens" />
        <TimeField name="closes" label="branch.closes" />
        <FormCheckbox name="deliveryEnabled" label="branch.delivers" />
        {delivers ? <DeliveryFields /> : null}
        {branch && status && canEdit(status) ? (
          <RemoveButton onPress={() => remove.mutate(branch.id)} busy={remove.isPending} />
        ) : null}
      </Screen>
    </FormProvider>
  );
}

/** Coordinates can be typed too, for people who are not at the place. */
export function PinFields({ hint }: { hint: TranslationKey }) {
  const text = useText();
  const { setValue } = useFormContext();
  const locate = useMutation({
    mutationFn: async () => {
      const pin = await readLocation();
      setValue('pin.lat', String(pin.lat), { shouldDirty: true });
      setValue('pin.lng', String(pin.lng), { shouldDirty: true });
    },
  });
  return (
    <Card>
      <Heading>{text('branch.location')}</Heading>
      <Hint>{text(hint)}</Hint>
      <Button
        kind="plain"
        label={text('branch.here')}
        onPress={() => locate.mutate()}
        busy={locate.isPending}
      />
      {locate.isError ? <Notice text={text('branch.noLocation')} /> : null}
      <View className="flex-row gap-2">
        <View className="flex-1">
          <FormText name="pin.lat" label="branch.lat" keyboardType="numbers-and-punctuation" />
        </View>
        <View className="flex-1">
          <FormText name="pin.lng" label="branch.lng" keyboardType="numbers-and-punctuation" />
        </View>
      </View>
    </Card>
  );
}

const STEP = 30;
/** Buttons instead of typing, with both clocks shown, because "2:00" is 8 AM to many people. */
function TimeField({ name, label }: { name: string; label: TranslationKey }) {
  const text = useText();
  const { field, fieldState } = useController<Record<string, number>>({ name });
  const value = field.value ?? 0;
  const move = (minutes: number) => field.onChange(Math.min(1440, Math.max(0, value + minutes)));
  return (
    <View className="gap-1">
      <Text className="text-small font-semibold text-ink">{text(label)}</Text>
      <Text className="text-body text-ink">{formatMinutes(value, currentLanguage())}</Text>
      <View className="flex-row gap-2">
        {([-STEP, STEP] as const).map((minutes) => (
          <View key={minutes} className="flex-1">
            <Button
              kind="plain"
              label={`${text(label)}: ${text(minutes < 0 ? 'branch.earlier' : 'branch.later')}`}
              onPress={() => move(minutes)}
            />
          </View>
        ))}
      </View>
      {fieldState.error ? <Notice text={text('form.check')} /> : null}
    </View>
  );
}

function DeliveryFields() {
  const text = useText();
  const { control, formState } = useFormContext<ReturnType<typeof branchValues>>();
  const rows = useWatch({ control, name: 'feeClasses' });
  return (
    <View className="gap-4">
      <FormText name="maxKm" label="branch.maxKm" keyboardType="number-pad" maxLength={3} />
      <Heading>{text('branch.vehicles')}</Heading>
      {formState.errors.deliveryEnabled ? <Notice text={text('form.check')} /> : null}
      {rows.map((row, index) => (
        <Card key={row.vehicleClass}>
          <FormCheckbox name={`feeClasses.${index}.offered`} label={`vehicle.${row.vehicleClass}`} />
          {row.offered
            ? (
                [
                  ['base', 'branch.base'],
                  ['perKm', 'branch.perKm'],
                  ['unloading', 'branch.unloading'],
                  ['capacityKg', 'vehicle.capacityKg'],
                  ['capacityLitres', 'vehicle.capacityLitres'],
                ] as const
              ).map(([field, label]) => (
                <FormText
                  key={field}
                  name={`feeClasses.${index}.${field}`}
                  label={label}
                  keyboardType="decimal-pad"
                  maxLength={12}
                />
              ))
            : null}
        </Card>
      ))}
    </View>
  );
}
