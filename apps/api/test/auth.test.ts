import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLog } from '../src/modules/audit/audit.model';
import { totpFor } from '../src/modules/auth/auth.service';
import { createStaffAccount } from '../src/modules/auth/staff.service';
import { User } from '../src/modules/users/user.model';
import { newPhone, startApi, stopApi, type TestApi } from './helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(stopApi);

const requestCode = (phone: string) => api.call('post', '/auth/otp', { body: { phone } });
const verify = (phone: string, code: string, extra: object = { name: 'Abebe', consentVersion: '1' }) =>
  api.call('post', '/auth/otp/verify', { body: { phone, code, ...extra } });
const refresh = (refreshToken: string) => api.call('post', '/auth/refresh', { body: { refreshToken } });
const me = (token: string, headers = {}) => api.call('get', '/me', { token, headers });
const wrong = (code: string) => (code === '000000' ? '111111' : '000000');

describe('SMS code login', () => {
  it('registers a new customer, who can then log in without a name', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const code = api.sms.lastCode(phone);
    const unnamed = await verify(phone, code, {});
    expect([unnamed.status, unnamed.body.code]).toEqual([422, 'REGISTRATION_REQUIRED']);
    const created = await verify(phone, code);
    expect(created.status).toBe(200);
    expect(created.body.user).toMatchObject({ phone, name: 'Abebe', roles: [{ role: 'customer' }] });
    await requestCode(phone);
    const again = await verify(phone, api.sms.lastCode(phone), {});
    expect(again.body.user.id).toBe(created.body.user.id);
  });

  it('refuses invalid input and unknown fields', async () => {
    for (const body of [
      { phone: '0911234567' },
      { phone: '+251111234567' },
      {},
      { phone: newPhone(), x: 1 },
    ]) {
      const response = await api.call('post', '/auth/otp', { body });
      expect([response.status, response.body.code]).toEqual([400, 'VALIDATION']);
      expect(response.body.fields.length).toBeGreaterThan(0);
    }
  });

  it('allows five attempts, then even the right code fails', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const code = api.sms.lastCode(phone);
    for (let i = 0; i < 5; i++) expect((await verify(phone, wrong(code))).body.code).toBe('OTP_INVALID');
    expect((await verify(phone, code)).body.code).toBe('OTP_TOO_MANY');
  });

  it('counts parallel guesses, so the limit cannot be bypassed', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const code = api.sms.lastCode(phone);
    const answers = await Promise.all(Array.from({ length: 20 }, () => verify(phone, wrong(code))));
    const compared = answers.filter((answer) => answer.body.code === 'OTP_INVALID').length;
    expect(compared).toBe(5);
  });

  it('accepts a code only once, even when sent twice at the same moment', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const code = api.sms.lastCode(phone);
    const answers = await Promise.all([verify(phone, code), verify(phone, code), verify(phone, code)]);
    expect(answers.filter((answer) => answer.status === 200)).toHaveLength(1);
    expect(await User.countDocuments({ phone })).toBe(1);
  });

  it('refuses expired and replaced codes', async () => {
    const phone = newPhone();
    await requestCode(phone);
    const first = api.sms.lastCode(phone);
    api.advance(301);
    expect((await verify(phone, first)).body.code).toBe('OTP_INVALID');
    await requestCode(phone);
    const second = api.sms.lastCode(phone);
    if (first !== second) expect((await verify(phone, first)).body.code).toBe('OTP_INVALID');
    expect((await verify(phone, second)).status).toBe(200);
  });

  it('limits how many codes one number can request', async () => {
    const phone = newPhone();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) statuses.push((await requestCode(phone)).status);
    // The time window can turn over in the middle, so allow the limit to be reached one round later.
    if (!statuses.includes(429)) for (let i = 0; i < 3; i++) statuses.push((await requestCode(phone)).status);
    expect(statuses).toContain(429);
    const blocked = await requestCode(phone);
    expect(blocked.body.code).toBe('OTP_TOO_MANY');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('sends the SMS and errors in Amharic when asked', async () => {
    const phone = newPhone();
    const headers = { 'Accept-Language': 'am' };
    await api.call('post', '/auth/otp', { body: { phone }, headers });
    expect(api.sms.messages.at(-1)?.text).toMatch(/የመግቢያ ኮድ/);
    const failed = await api.call('post', '/auth/otp', { body: {}, headers });
    expect(failed.body.message).toMatch(/መረጃ/);
  });
});

describe('sessions', () => {
  it('replaces the refresh token, and ends the session when an old one is used', async () => {
    const first = await api.login(newPhone());
    const second = (await refresh(first.refreshToken)).body;
    expect(second.refreshToken).not.toBe(first.refreshToken);
    api.advance(31);
    const reused = await refresh(first.refreshToken);
    expect([reused.status, reused.body.code]).toEqual([401, 'SESSION_REUSED']);
    expect((await refresh(second.refreshToken)).status).toBe(401);
    expect((await me(second.accessToken)).status).toBe(401);
  });

  it('survives a reply that got lost on a weak network', async () => {
    const first = await api.login(newPhone());
    await refresh(first.refreshToken); // The phone never receives this answer.
    api.advance(5);
    const retry = await refresh(first.refreshToken);
    expect(retry.status).toBe(200);
    api.advance(60);
    expect((await refresh(retry.body.refreshToken)).status).toBe(200);
  });

  it('refuses expired, changed and unsigned access tokens', async () => {
    const { accessToken } = await api.login(newPhone());
    expect((await me(accessToken)).status).toBe(200);
    const [header, payload, signature] = accessToken.split('.') as [string, string, string];
    const none = Buffer.from('{"alg":"none"}').toString('base64url');
    const flipped = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1);
    for (const bad of [`${header}.${payload}.${flipped}`, `${none}.${payload}.${signature}`, 'a.b.c']) {
      expect((await me(bad)).status).toBe(401);
    }
    api.advance(15 * 60 + 1);
    expect((await me(accessToken)).status).toBe(401);
  });

  it('refuses nonsense refresh tokens', async () => {
    for (const token of ['x'.repeat(40), `${'a'.repeat(24)}.${'b'.repeat(43)}`]) {
      expect((await refresh(token)).body.code).toBe('UNAUTHENTICATED');
    }
  });

  it('lists devices, logs out one, then all', async () => {
    const phone = newPhone();
    const [a, b, c] = [await api.login(phone), await api.login(phone), await api.login(phone)];
    const list = (await api.call('get', '/me/sessions', { token: a.accessToken })).body;
    expect(list).toHaveLength(3);
    expect(list.filter((session: { current: boolean }) => session.current)).toHaveLength(1);
    expect((await api.call('post', '/auth/logout', { token: a.accessToken })).status).toBe(204);
    expect((await me(a.accessToken)).status).toBe(401);
    expect((await me(b.accessToken)).status).toBe(200);
    expect((await api.call('delete', '/me/sessions', { token: b.accessToken })).status).toBe(204);
    expect((await me(c.accessToken)).status).toBe(401);
    expect((await refresh(c.refreshToken)).status).toBe(401);
  });

  it('blocks an account immediately', async () => {
    const { accessToken, refreshToken, user } = await api.login(newPhone());
    await User.updateOne({ _id: user.id }, { status: 'BLOCKED' });
    expect((await me(accessToken)).body.code).toBe('ACCOUNT_BLOCKED');
    expect((await refresh(refreshToken)).body.code).toBe('ACCOUNT_BLOCKED');
    await requestCode(user.phone);
    expect((await verify(user.phone, api.sms.lastCode(user.phone))).body.code).toBe('ACCOUNT_BLOCKED');
  });
});

describe('own account', () => {
  it('changes only the allowed fields', async () => {
    const { accessToken: token } = await api.login(newPhone());
    const changed = await api.call('patch', '/me', {
      token,
      body: { language: 'am', calendar: 'GREGORIAN' },
    });
    expect(changed.body).toMatchObject({ language: 'am', calendar: 'GREGORIAN' });
    const forbidden = await api.call('patch', '/me', { token, body: { roles: [{ role: 'admin' }] } });
    expect(forbidden.status).toBe(400);
  });

  it('removes personal data on deletion, ends sessions and frees the number', async () => {
    const phone = newPhone();
    const { accessToken: token, user } = await api.login(phone, 'Real Name');
    expect((await api.call('delete', '/me', { token })).status).toBe(202);
    const stored = JSON.stringify(await User.findById(user.id).lean());
    expect(stored).not.toContain('Real Name');
    expect(stored).not.toContain(phone);
    expect((await me(token)).status).toBe(401);
    expect(await AuditLog.countDocuments({ targetId: user.id })).toBe(1);
    expect((await api.login(phone)).user.id).not.toBe(user.id);
  });

  it('keeps an account that still runs a business', async () => {
    const { accessToken: token, user } = await api.login(newPhone());
    await User.updateOne({ _id: user.id }, { $push: { roles: { role: 'supplier_owner' } } });
    expect((await api.call('delete', '/me', { token })).body.code).toBe('IN_USE');
  });
});

describe('administrator login', () => {
  const password = 'correct horse battery';
  async function staff() {
    const phone = newPhone();
    const account = await createStaffAccount(api.deps.config, {
      phone,
      name: 'Admin',
      password,
      role: 'admin',
    });
    const totp = () => totpFor(account.secret).generate({ timestamp: api.deps.now().getTime() });
    const login = (body: object) =>
      api.call('post', '/auth/admin/login', { body: { phone, password, ...body } });
    return { phone, totp, login, ...account };
  }
  const cookies = (response: { headers: Record<string, unknown> }) => {
    const pairs = ((response.headers['set-cookie'] as string[]) ?? []).map(
      (text) => text.split(';')[0] ?? '',
    );
    const csrf = pairs.find((pair) => pair.startsWith('hm_csrf='))?.slice('hm_csrf='.length) ?? '';
    return { Cookie: pairs.join('; '), csrf };
  };

  it('needs the right password and authenticator code', async () => {
    const account = await staff();
    expect((await account.login({ totp: account.totp(), password: 'wrong password 1' })).status).toBe(401);
    expect((await account.login({ totp: wrong(account.totp()) })).status).toBe(401);
    const response = await account.login({ totp: account.totp() });
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie']?.[0]).toMatch(/HttpOnly.*SameSite=Strict/);
    expect(JSON.stringify(response.body)).not.toMatch(/token|hash|secret/i);
  });

  it('accepts each authenticator code once', async () => {
    const account = await staff();
    const totp = account.totp();
    const answers = await Promise.all([account.login({ totp }), account.login({ totp })]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 401]);
  });

  it('cannot be skipped with an SMS code', async () => {
    const account = await staff();
    await requestCode(account.phone);
    const response = await verify(account.phone, api.sms.lastCode(account.phone));
    expect([response.status, response.body.code]).toEqual([403, 'ADMIN_LOGIN_REQUIRED']);
  });

  it('requires the CSRF header for changes, and refreshes with cookies', async () => {
    const account = await staff();
    const { Cookie, csrf } = cookies(await account.login({ totp: account.totp() }));
    expect((await api.call('get', '/me', { headers: { Cookie } })).status).toBe(200);
    const change = (headers: Record<string, string>) =>
      api.call('patch', '/me', { body: { name: 'Changed' }, headers: { Cookie, ...headers } });
    expect((await change({})).status).toBe(403);
    expect((await change({ 'X-CSRF-Token': 'guess' })).status).toBe(403);
    expect((await change({ 'X-CSRF-Token': csrf })).status).toBe(200);
    expect((await api.call('post', '/auth/admin/refresh', { headers: { Cookie } })).status).toBe(403);
    const renewed = await api.call('post', '/auth/admin/refresh', {
      headers: { Cookie, 'X-CSRF-Token': csrf },
    });
    expect(renewed.status).toBe(200);
  });

  it('ends with its own logout, but not when somebody leaves the app in the same browser', async () => {
    const account = await staff();
    const { Cookie, csrf } = cookies(await account.login({ totp: account.totp() }));
    const app = await api.login(newPhone());
    const fromApp = await api.call('post', '/auth/logout', {
      token: app.accessToken,
      headers: { Cookie },
    });
    expect([fromApp.status, fromApp.headers['set-cookie']]).toEqual([204, undefined]);
    expect((await me(app.accessToken)).status).toBe(401);
    const stillThere = () => api.call('get', '/me', { headers: { Cookie } });
    expect((await stillThere()).status).toBe(200);
    const own = await api.call('post', '/auth/logout', { headers: { Cookie, 'X-CSRF-Token': csrf } });
    expect(own.headers['set-cookie']).toHaveLength(3);
    expect((await stillThere()).status).toBe(401);
  });
});

it('never writes codes, tokens or phone numbers to the logs', async () => {
  const phone = newPhone();
  await requestCode(phone);
  const code = api.sms.lastCode(phone);
  const { body } = await verify(phone, code);
  await me(body.accessToken);
  await refresh(body.refreshToken);
  const logs = api.logs.join('\n');
  expect(logs).toContain('/api/v1/auth/refresh');
  for (const hidden of [`"${code}"`, phone, body.accessToken, body.refreshToken])
    expect(logs).not.toContain(hidden);
});
