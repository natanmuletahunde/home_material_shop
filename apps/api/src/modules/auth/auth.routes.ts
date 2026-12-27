import { adminLoginSchema, otpRequestSchema, otpVerifySchema, refreshRequestSchema } from '@hm/shared';
import type { Response } from 'express';
import { randomToken } from '../../platform/crypto';
import { AppError } from '../../platform/errors';
import { type Deps, route } from '../../platform/http';
import { userView } from '../users/user.model';
import { adminLogin, requestOtp, verifyOtp } from './auth.service';
import {
  CSRF_COOKIE,
  checkCsrf,
  endSession,
  type IssuedTokens,
  readCookie,
  refreshSession,
  STAFF_ACCESS_COOKIE,
  STAFF_REFRESH_COOKIE,
} from './session.service';

const REFRESH_PATH = '/api/v1/auth/admin';

function setStaffCookies(res: Response, deps: Deps, tokens: IssuedTokens): void {
  // The configuration makes sure that a production server always has an https address.
  const secure = deps.config.PUBLIC_URL.startsWith('https:');
  const base = { secure, sameSite: 'strict', httpOnly: true } as const;
  res.cookie(STAFF_ACCESS_COOKIE, tokens.accessToken, { ...base, path: '/api/v1' });
  res.cookie(STAFF_REFRESH_COOKIE, tokens.refreshToken, { ...base, path: REFRESH_PATH });
  res.cookie(CSRF_COOKIE, randomToken(), { ...base, httpOnly: false, path: '/' });
}

export const authRoutes = [
  route({
    id: 'requestOtp',
    method: 'post',
    path: '/auth/otp',
    access: 'public',
    status: 202,
    body: otpRequestSchema,
    handle: ({ deps, body, ip, language }) => requestOtp(deps, body.phone, ip, language),
  }),
  route({
    id: 'verifyOtp',
    method: 'post',
    path: '/auth/otp/verify',
    access: 'public',
    body: otpVerifySchema,
    handle: ({ deps, body, ip, language }) => verifyOtp(deps, body, ip, language),
  }),
  route({
    id: 'refreshTokens',
    method: 'post',
    path: '/auth/refresh',
    access: 'public',
    body: refreshRequestSchema,
    handle: async ({ deps, body }) => {
      const { user, ...tokens } = await refreshSession(deps, body.refreshToken, 'USER');
      return { ...tokens, user: userView(user) };
    },
  }),
  route({
    id: 'logout',
    method: 'post',
    path: '/auth/logout',
    access: 'any',
    handle: async ({ deps, actor, req, res }) => {
      await endSession(deps, actor.sessionId);
      // The app shares its address with the administration, whose login must survive a logout of the app.
      if (req.headers.authorization) return;
      res.clearCookie(STAFF_ACCESS_COOKIE, { path: '/api/v1' });
      res.clearCookie(STAFF_REFRESH_COOKIE, { path: REFRESH_PATH });
      res.clearCookie(CSRF_COOKIE, { path: '/' });
    },
  }),
  route({
    id: 'adminLogin',
    method: 'post',
    path: '/auth/admin/login',
    access: 'public',
    body: adminLoginSchema,
    handle: async ({ deps, body, ip, res }) => {
      const { user, ...tokens } = await adminLogin(deps, body, ip);
      setStaffCookies(res, deps, tokens);
      return userView(user);
    },
  }),
  route({
    id: 'adminRefresh',
    method: 'post',
    path: '/auth/admin/refresh',
    access: 'public',
    handle: async ({ deps, req, res }) => {
      const token = readCookie(req, STAFF_REFRESH_COOKIE);
      if (!token) throw new AppError('UNAUTHENTICATED');
      checkCsrf(req);
      const { user, ...tokens } = await refreshSession(deps, token, 'STAFF');
      setStaffCookies(res, deps, tokens);
      return userView(user);
    },
  }),
];
