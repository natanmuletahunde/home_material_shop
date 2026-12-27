import { normaliseMobile, type UserView } from '@hm/shared';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { ApiError, call } from '../api';
import { Button, Field, Problem } from '../ui';

export function LoginPage({ onLogin }: { onLogin(user: UserView): void }) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const login = useMutation({
    mutationFn: () => {
      const mobile = normaliseMobile(phone);
      if (!mobile) throw new ApiError({ message: 'This is not an Ethiopian mobile number.' });
      return call<UserView>('POST', '/auth/admin/login', { phone: mobile, password, totp });
    },
    onSuccess: onLogin,
  });
  return (
    <main className="min-h-screen grid place-items-center p-6">
      <form
        className="grid gap-4 w-full max-w-sm"
        onSubmit={(event) => {
          event.preventDefault();
          login.mutate();
        }}
      >
        <h1 className="text-2xl font-bold">Administration</h1>
        <Field
          label="Mobile number"
          type="tel"
          autoComplete="username"
          value={phone}
          onChange={setPhone}
          required
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          required
          minLength={12}
        />
        <Field
          label="Code of the authenticator app"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={totp}
          onChange={(value) => setTotp(value.replace(/\D/g, ''))}
          required
        />
        <Problem error={login.error} />
        <Button type="submit" busy={login.isPending}>
          Log in
        </Button>
      </form>
    </main>
  );
}
