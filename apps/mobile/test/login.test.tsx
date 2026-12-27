import { screen } from '@testing-library/react-native';
import { en, freshInstall, openLogin, press, user } from './app-driver';
import { type Call, empty, fakeApi, person, refuse, tokens } from './fake-api';

freshInstall();

it('explains a wrong phone number and sends nothing', async () => {
  const calls = fakeApi(empty);
  await openLogin();
  await user.type(await screen.findByLabelText(en['login.phone']), '0111234567');
  await press(en['login.sendCode']);
  expect(await screen.findByText(en['login.phoneInvalid'])).toBeOnTheScreen();
  expect(calls.filter((call) => call.route.startsWith('post'))).toHaveLength(0);
});

it('registers a new customer', async () => {
  const calls = fakeApi(({ route, body }: Call) => {
    if (route === 'post /auth/otp') return { status: 202 };
    if (route === 'post /auth/otp/verify') {
      return body?.name ? { status: 200, data: tokens(1) } : refuse(422, 'REGISTRATION_REQUIRED');
    }
    return route === 'patch /me' ? { status: 200, data: person } : empty({ route });
  });
  await openLogin();
  await user.type(await screen.findByLabelText(en['login.phone']), '0911 234 567');
  await press(en['login.sendCode']);
  await user.type(await screen.findByLabelText(en['login.code']), '123456');

  await user.type(await screen.findByLabelText(en['login.name']), 'Abebe');
  await press(en['login.create']);
  expect(await screen.findByText(en['login.consentNeeded'])).toBeOnTheScreen();
  await press(en['login.consent'], 'checkbox');
  await press(en['login.create']);

  expect(await screen.findByText('Abebe')).toBeOnTheScreen();
  const verified = calls.filter((call) => call.route === 'post /auth/otp/verify');
  expect(verified).toHaveLength(2);
  expect(verified[1]?.body).toMatchObject({ phone: '+251911234567', code: '123456', name: 'Abebe' });
});

it('shows a wrong code and a lost connection in plain words', async () => {
  let online = true;
  fakeApi(({ route }) => {
    if (route === 'post /auth/otp') return { status: 202 };
    if (route.startsWith('get')) return empty({ route });
    return online ? refuse(401, 'OTP_INVALID') : 'offline';
  });
  await openLogin();
  await user.type(await screen.findByLabelText(en['login.phone']), '0911234567');
  await press(en['login.sendCode']);
  await user.type(await screen.findByLabelText(en['login.code']), '123456');
  expect(await screen.findByText(en['error.OTP_INVALID'])).toBeOnTheScreen();
  online = false;
  await press(en['common.continue']);
  expect(await screen.findByText(en['common.offline'])).toBeOnTheScreen();
});
