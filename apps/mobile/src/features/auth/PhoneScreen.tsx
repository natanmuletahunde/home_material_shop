import { normaliseMobile } from '@hm/shared';
import { zodResolver } from '@hookform/resolvers/zod';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { Controller, useForm } from 'react-hook-form';
import { Text } from 'react-native';
import { z } from 'zod';
import { errorText } from '../../api/errors';
import { Button } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { requestCode } from './api';

const formSchema = z.object({ phone: z.string().refine((value) => normaliseMobile(value) !== null) });

export function PhoneScreen({ navigation }: NativeStackScreenProps<RootStackParams, 'Phone'>) {
  const text = useText();
  const { control, handleSubmit, formState } = useForm({
    resolver: zodResolver(formSchema),
    defaultValues: { phone: '' },
  });
  const send = useMutation({
    mutationFn: async (phone: string) => {
      await requestCode(phone);
      return phone;
    },
    onSuccess: (phone) => navigation.navigate('Code', { phone }),
  });
  const submit = handleSubmit(({ phone }) => send.mutate(normaliseMobile(phone) ?? ''));

  return (
    <Screen
      hasHeader
      action={<Button label={text('login.sendCode')} onPress={() => void submit()} busy={send.isPending} />}
    >
      <Text accessibilityRole="header" className="text-title font-bold text-ink">
        {text('login.title')}
      </Text>
      <Controller
        control={control}
        name="phone"
        render={({ field }) => (
          <TextField
            label={text('login.phone')}
            hint={text('login.phoneHint')}
            error={formState.errors.phone ? text('login.phoneInvalid') : undefined}
            value={field.value}
            onChangeText={field.onChange}
            onBlur={field.onBlur}
            onSubmitEditing={() => void submit()}
            keyboardType="phone-pad"
            autoComplete="tel"
            autoFocus
          />
        )}
      />
      {send.error ? <Notice text={errorText(send.error, text)} /> : null}
    </Screen>
  );
}
