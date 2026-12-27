import { VEHICLE_CLASSES } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';
import { Text } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { FormChoice, FormText } from '../../components/Fields';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import { addVehicle, removeVehicle, useVehicles } from './api';
import { vehicleForm, vehicleValues } from './forms';

export function VehiclesScreen() {
  const text = useText();
  const vehicles = useVehicles();
  const form = useForm({ resolver: zodResolver(vehicleForm), defaultValues: vehicleValues });
  const add = useChange(addVehicle, () => form.reset());
  const remove = useChange(removeVehicle);
  const submit = form.handleSubmit((input) => add.mutate(input));
  const failure = add.error ?? remove.error;

  return (
    <Screen hasHeader>
      <Title>{text('vehicle.title')}</Title>
      <Loaded query={vehicles}>
        {(data) =>
          data.length === 0 ? (
            <Hint>{text('vehicle.none')}</Hint>
          ) : (
            data.map(({ id, vehicle }) => (
              <Card key={id}>
                <Heading>{vehicle.plate}</Heading>
                <Text className="text-body text-ink">{text(`vehicle.${vehicle.vehicleClass}`)}</Text>
                <RemoveButton
                  onPress={() => remove.mutate(id)}
                  busy={remove.isPending && remove.variables === id}
                />
              </Card>
            ))
          )
        }
      </Loaded>
      <FormProvider {...form}>
        <Heading>{text('vehicle.new')}</Heading>
        <FormText name="plate" label="vehicle.plate" autoCapitalize="characters" maxLength={20} />
        <FormChoice
          name="vehicleClass"
          label="vehicle.class"
          options={VEHICLE_CLASSES.map((value) => ({ value, label: text(`vehicle.${value}`) }))}
        />
        <FormText name="capacityKg" label="vehicle.capacityKg" keyboardType="number-pad" maxLength={5} />
        <FormText
          name="capacityLitres"
          label="vehicle.capacityLitres"
          hint="vehicle.litresHint"
          keyboardType="number-pad"
          maxLength={5}
        />
        {failure ? <Notice text={errorText(failure, text)} /> : null}
        <Button label={text('common.add')} onPress={() => void submit()} busy={add.isPending} />
      </FormProvider>
    </Screen>
  );
}
