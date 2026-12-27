import { type Role, type SessionView, STAFF_ROLES } from '@hm/shared';
import type { Request } from 'express';
import { jwtVerify, SignJWT } from 'jose';
import { isValidObjectId } from 'mongoose';
import { keyedHash, randomToken, sameText } from '../../platform/crypto';
import { AppError } from '../../platform/errors';
import type { Actor, Authenticate, Deps } from '../../platform/http';
import { User, type UserDocument, userView } from '../users/user.model';
import { Session } from './auth.models';

export const ACCESS_SECONDS = 15 * 60;
const USER_SESSION_SECONDS = 30 * 24 * 60 * 60;
const STAFF_SESSION_SECONDS = 12 * 60 * 60;
/** On a weak network the new token can get lost on its way. The old one keeps working this long. */
const ROTATION_GRACE_MS = 30_000;

export type SessionKind = 'USER' | 'STAFF';
export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

function signingKey(deps: Deps): Uint8Array {
  return new TextEncoder().encode(deps.config.JWT_SECRET);
}

async function signAccess(deps: Deps, userId: string, sessionId: string): Promise<string> {
  const issued = Math.floor(deps.now().getTime() / 1000);
  return new SignJWT({ sid: sessionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt(issued)
    .setExpirationTime(issued + ACCESS_SECONDS)
    .sign(signingKey(deps));
}

const hashToken = (deps: Deps, token: string) => keyedHash(deps.config.OTP_PEPPER, 'refresh', token);

export async function startSession(
  deps: Deps,
  user: UserDocument,
  kind: SessionKind,
  device = '',
): Promise<IssuedTokens> {
  const now = deps.now();
  const lifetime = kind === 'STAFF' ? STAFF_SESSION_SECONDS : USER_SESSION_SECONDS;
  const secret = randomToken();
  const session = await Session.create({
    userId: user._id,
    kind,
    device,
    tokenHash: hashToken(deps, secret),
    rotatedAt: now,
    expiresAt: new Date(now.getTime() + lifetime * 1000),
  });
  return {
    accessToken: await signAccess(deps, user.id, session.id),
    refreshToken: `${session.id}.${secret}`,
    expiresIn: ACCESS_SECONDS,
  };
}

/** Swaps a refresh token for a new pair. Using an outdated token ends the session for everyone. */
export async function refreshSession(
  deps: Deps,
  token: string,
  kind: SessionKind,
): Promise<IssuedTokens & { user: UserDocument }> {
  const now = deps.now();
  const [sessionId = '', secret = ''] = token.split('.');
  if (!isValidObjectId(sessionId) || !secret) throw new AppError('UNAUTHENTICATED');
  const active = { _id: sessionId, kind, revokedAt: null, expiresAt: { $gt: now } };
  const presented = hashToken(deps, secret);
  const next = randomToken();
  const tokenHash = hashToken(deps, next);

  const rotated =
    (await Session.findOneAndUpdate(
      { ...active, tokenHash: presented },
      { $set: { tokenHash, previousTokenHash: presented, rotatedAt: now } },
    )) ??
    (await Session.findOneAndUpdate(
      {
        ...active,
        previousTokenHash: presented,
        rotatedAt: { $gt: new Date(now.getTime() - ROTATION_GRACE_MS) },
      },
      { $set: { tokenHash } },
    ));
  if (!rotated) {
    const revoked = await Session.updateOne(active, { $set: { revokedAt: now } });
    throw new AppError(revoked.modifiedCount ? 'SESSION_REUSED' : 'UNAUTHENTICATED');
  }
  const user = await User.findById(rotated.userId);
  if (user?.status !== 'ACTIVE') throw new AppError('ACCOUNT_BLOCKED');
  return {
    user,
    accessToken: await signAccess(deps, user.id, rotated.id),
    refreshToken: `${rotated.id}.${next}`,
    expiresIn: ACCESS_SECONDS,
  };
}

export async function endSession(deps: Deps, sessionId: string): Promise<void> {
  await Session.updateOne({ _id: sessionId, revokedAt: null }, { $set: { revokedAt: deps.now() } });
}

export async function endAllSessions(deps: Deps, userId: string): Promise<void> {
  await Session.updateMany({ userId, revokedAt: null }, { $set: { revokedAt: deps.now() } });
}

export async function listSessions(deps: Deps, actor: Actor): Promise<SessionView[]> {
  const sessions = await Session.find({
    userId: actor.userId,
    revokedAt: null,
    expiresAt: { $gt: deps.now() },
  }).sort({ rotatedAt: -1 });
  return sessions.map((session) => ({
    id: session.id,
    device: session.device,
    lastUsedAt: session.rotatedAt.toISOString(),
    current: session.id === actor.sessionId,
  }));
}

export const STAFF_ACCESS_COOKIE = 'hm_staff_access';
export const STAFF_REFRESH_COOKIE = 'hm_staff_refresh';
export const CSRF_COOKIE = 'hm_csrf';

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return value.join('=');
  }
  return undefined;
}

/** The website must repeat the CSRF cookie in a header, which another website cannot do. */
export function checkCsrf(req: Request): void {
  const cookie = readCookie(req, CSRF_COOKIE);
  const header = req.get('X-CSRF-Token');
  if (!cookie || !header || !sameText(cookie, header)) throw new AppError('FORBIDDEN');
}

export function createAuthenticate(deps: Deps): Authenticate {
  return async (req, access) => {
    const bearer = /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/.exec(req.get('Authorization') ?? '')?.[1];
    const token = bearer ?? readCookie(req, STAFF_ACCESS_COOKIE);
    if (!token) throw new AppError('UNAUTHENTICATED');

    const verified = await jwtVerify(token, signingKey(deps), {
      algorithms: ['HS256'],
      currentDate: deps.now(),
    }).catch(() => null);
    const userId = verified?.payload.sub;
    const sessionId = verified?.payload.sid;
    if (!userId || typeof sessionId !== 'string') throw new AppError('UNAUTHENTICATED');

    // Read on every request, so logging out, blocking and role changes work immediately.
    const [session, user] = await Promise.all([
      Session.findOne({ _id: sessionId, userId, revokedAt: null, expiresAt: { $gt: deps.now() } }),
      User.findById(userId),
    ]);
    if (!session || !user) throw new AppError('UNAUTHENTICATED');
    if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_BLOCKED');
    if (!bearer) {
      if (session.kind !== 'STAFF') throw new AppError('UNAUTHENTICATED');
      if (!['GET', 'HEAD'].includes(req.method)) checkCsrf(req);
    }

    const view = userView(user);
    // Staff powers need a staff login, even if a customer's account is promoted while signed in.
    const usable = view.roles.filter(
      (grant) => session.kind === 'STAFF' || !STAFF_ROLES.includes(grant.role),
    );
    const asked = req.get('X-Active-Role') as Role | undefined;
    const allowed = usable.filter((grant) => access === 'any' || access.includes(grant.role));
    const role = asked ? allowed.find((grant) => grant.role === asked) : allowed[0];
    if (!role) throw new AppError('FORBIDDEN');
    return { userId, sessionId, user: view, role, ...(req.id ? { requestId: String(req.id) } : {}) };
  };
}
