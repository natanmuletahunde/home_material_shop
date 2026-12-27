import { http } from '../src/api/client';
import { useSession } from '../src/stores/session';
import { fakeApi, person, refuse, tokens } from './fake-api';

const session = () => useSession.getState();

beforeEach(async () => {
  await session().clear();
});

it('sends no login details as a guest', async () => {
  const calls = fakeApi(() => ({ status: 200 }));
  await http.get('/categories');
  expect(calls).toHaveLength(1);
  expect(calls[0]?.header('Authorization')).toBeUndefined();
});

it('renews the token once for many requests, then repeats them', async () => {
  await session().signIn(tokens(1));
  const calls = fakeApi(({ route, header }) => {
    if (route === 'post /auth/refresh') return { status: 200, data: tokens(2) };
    return header('Authorization') === 'Bearer access-2' ? { status: 200 } : refuse(401, 'UNAUTHENTICATED');
  });
  const answers = await Promise.all([http.get('/a'), http.get('/b'), http.get('/c')]);
  expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200]);
  expect(calls.filter((call) => call.route === 'post /auth/refresh')).toHaveLength(1);
  expect(session().refreshToken).toBe('refresh-2');
});

it('stays logged in when the connection drops during renewal', async () => {
  await session().signIn(tokens(1));
  fakeApi(({ route }) => (route === 'post /auth/refresh' ? 'offline' : refuse(401, 'UNAUTHENTICATED')));
  await expect(http.get('/a')).rejects.toThrow();
  expect(session().user).toEqual(person);
});

it('logs out when the server refuses the renewal, without looping', async () => {
  await session().signIn(tokens(1));
  const calls = fakeApi(({ route }) =>
    route === 'post /auth/refresh' ? refuse(401, 'SESSION_REUSED') : refuse(401, 'UNAUTHENTICATED'),
  );
  await expect(http.get('/a')).rejects.toThrow();
  expect(session().user).toBeNull();
  expect(calls).toHaveLength(2);
});

it('does not log back in when the person logs out during renewal', async () => {
  await session().signIn(tokens(1));
  fakeApi(async ({ route }) => {
    if (route !== 'post /auth/refresh') return refuse(401, 'UNAUTHENTICATED');
    await session().clear();
    return { status: 200, data: tokens(2) };
  });
  await expect(http.get('/a')).rejects.toThrow();
  expect(session().user).toBeNull();
});

it('remembers the login after a restart, but not the access token', async () => {
  await session().signIn(tokens(1));
  useSession.setState({ user: null, refreshToken: null, accessToken: null });
  await session().load();
  expect(session().user).toEqual(person);
  expect(session().accessToken).toBeNull();
  const calls = fakeApi(({ route }) => ({
    status: 200,
    data: route === 'post /auth/refresh' ? tokens(2) : {},
  }));
  await http.get('/a');
  expect(calls.map((call) => call.route)).toEqual(['post /auth/refresh', 'get /a']);
});

it('stops using a role that was taken away', async () => {
  const both = { ...person, roles: [{ role: 'customer' as const }, { role: 'driver' as const }] };
  await session().signIn(tokens(1, both));
  await session().setActiveRole('driver');
  const calls = fakeApi(() => ({ status: 200 }));
  await http.get('/driver/jobs');
  await http.get('/me');
  expect(calls.map((call) => call.header('X-Active-Role'))).toEqual(['driver', undefined]);
  await session().setUser(person);
  expect(session().activeRole).toBe('customer');
});
