import { maskMobile } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { errorCode, errorText } from '../../api/errors';
import { Button } from '../../components/Button';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { requestCode, verifyCode } from './api';
import { deviceName } from './device';

const RESEND_SECONDS = 60;

export function CodeScreen({ navigation, route }: NativeStackScreenProps<RootStackParams, 'Code'>) {
  const { phone } = route.params;
  const text = useText();
  const [code, setCode] = useState('');
  const [incomplete, setIncomplete] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait === 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const verify = useMutation({
    mutationFn: (value: string) => verifyCode({ phone, code: value, device: deviceName() }),
    onSuccess: () => navigation.popToTop(),
    onError: (error, value) => {
      if (errorCode(error) === 'REGISTRATION_REQUIRED')
        navigation.replace('Register', { phone, code: value });
    },
  });
  const resend = useMutation({
    mutationFn: () => requestCode(phone),
    onSuccess: () => {
      setCode('');
      verify.reset();
      setWait(RESEND_SECONDS);
    },
  });

  function submit(value: string) {
    if (value.length === 6) verify.mutate(value);
    else setIncomplete(true);
  }
  function change(value: string) {
    const digits = value.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setIncomplete(false);
    if (digits.length === 6 && digits !== code && !verify.isPending) verify.mutate(digits);
  }

  const failure = verify.error ?? resend.error;
  return (
    <Screen
      hasHeader
      action={
        <>
          <Button label={text('common.continue')} onPress={() => submit(code)} busy={verify.isPending} />
          <Button
            kind="plain"
            label={wait > 0 ? text('login.resendIn', { seconds: wait }) : text('login.resend')}
            onPress={() => resend.mutate()}
            disabled={wait > 0}
            busy={resend.isPending}
          />
        </>
      }
    >
      <Text accessibilityRole="header" className="text-title font-bold text-ink">
        {text('login.codeTitle')}
      </Text>
      <Text className="text-body text-ink">{text('login.codeSent', { phone: maskMobile(phone) })}</Text>
      <TextField
        label={text('login.code')}
        error={incomplete ? text('login.codeInvalid') : undefined}
        value={code}
        onChangeText={change}
        onSubmitEditing={() => submit(code)}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        autoFocus
      />
      {failure ? <Notice text={errorText(failure, text)} /> : null}
    </Screen>
  );
}
