import { CONSENT_VERSION } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { Text } from 'react-native';
import { z } from 'zod';
import { errorText } from '../../api/errors';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { verifyCode } from './api';
import { deviceName } from './device';

const formSchema = z.object({
  name: z.string().trim().min(2).max(80),
  consent: z.boolean().refine((agreed) => agreed),
});

export function RegisterScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Register'>) {
  const text = useText();
  const { control, handleSubmit, formState } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { name: '', consent: false },
  });
  const register = useMutation({
    mutationFn: (name: string) =>
      verifyCode({ ...route.params, name, consentVersion: CONSENT_VERSION, device: deviceName() }),
    onSuccess: () => navigation.popToTop(),
  });
  const submit = handleSubmit(({ name }) => register.mutate(name));

  return (
    <Screen
      hasHeader
      action={<Button label={text('login.create')} onPress={() => void submit()} busy={register.isPending} />}
    >
      <Text accessibilityRole="header" className="text-title font-bold text-ink">
        {text('login.registerTitle')}
      </Text>
      <Controller
        control={control}
        name="name"
        render={({ field }) => (
          <TextField
            label={text('login.name')}
            error={formState.errors.name ? text('login.nameInvalid') : undefined}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            autoComplete="name"
            maxLength={80}
            autoFocus
          />
        )}
      />
      <Controller
        control={control}
        name="consent"
        render={({ field }) => (
          <Checkbox label={text('login.consent')} checked={field.value} onChange={field.onChange} />
        )}
      />
      {formState.errors.consent ? <Notice text={text('login.consentNeeded')} /> : null}
      {register.error ? <Notice text={errorText(register.error, text)} /> : null}
    </Screen>
  );
}
