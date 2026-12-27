import {
  type adminLoginSchema,
  type Language,
  type otpVerifySchema,
  STAFF_ROLES,
  type TokensView,
} from '@hm/shared';
import { hash, verify } from '@node-rs/argon2';
import { Secret, TOTP } from 'otpauth';
import type { z } from 'zod';
import { decryptField, sameText } from '../../platform/crypto';
import { AppError } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { countUse, type Limit } from '../../platform/rate-limit';
import { User, type UserDocument, userView } from '../users/user.model';
import { checkCode, sendCode } from './otp.service';
import { type IssuedTokens, startSession } from './session.service';

const QUARTER_HOUR = 15 * 60;
/** Many customers can share one mobile-network address, so this limit is generous. */
const CODES_PER_ADDRESS: Limit = { name: 'otp-ip', max: 60, windowSeconds: 3600 };
const CHECKS_PER_ADDRESS: Limit = { name: 'verify-ip', max: 120, windowSeconds: QUARTER_HOUR };
const STAFF_PER_PHONE: Limit = { name: 'staff-phone', max: 5, windowSeconds: QUARTER_HOUR };
const STAFF_PER_ADDRESS: Limit = { name: 'staff-ip', max: 30, windowSeconds: QUARTER_HOUR };

const isStaff = (user: UserDocument) => user.roles.some((grant) => STAFF_ROLES.includes(grant.role));

/** Always behaves the same, so nobody can find out which numbers have an account. */
export async function requestOtp(deps: Deps, phone: string, ip: string, language: Language): Promise<void> {
  await countUse(CODES_PER_ADDRESS, ip, deps.now().getTime());
  await sendCode(deps, phone, 'LOGIN', language);
}

export async function verifyOtp(
  deps: Deps,
  input: z.output<typeof otpVerifySchema>,
  ip: string,
  language: Language,
): Promise<TokensView> {
  const { phone } = input;
  const now = deps.now();
  await countUse(CHECKS_PER_ADDRESS, ip, now.getTime());

  const useUp = await checkCode(deps, phone, 'LOGIN', input.code);
  let user = await User.findOne({ phone });
  if (user?.status === 'BLOCKED') throw new AppError('ACCOUNT_BLOCKED');
  if (user && isStaff(user)) throw new AppError('ADMIN_LOGIN_REQUIRED');
  if (!user && !(input.name && input.consentVersion)) throw new AppError('REGISTRATION_REQUIRED');

  await useUp();
  user ??= await User.create({
    phone,
    name: input.name,
    language,
    roles: [{ role: 'customer' }],
    consentVersion: input.consentVersion,
    consentAt: now,
  });
  return { ...(await startSession(deps, user, 'USER', input.device)), user: userView(user) };
}

export const hashPassword = (password: string) => hash(password);

/** Compared against when no account exists, so the answer takes equally long either way. */
let unknownUserHash: Promise<string> | undefined;

export function totpFor(secret: string): TOTP {
  return new TOTP({ issuer: 'Home Materials', secret: Secret.fromBase32(secret), digits: 6, period: 30 });
}

export async function adminLogin(
  deps: Deps,
  input: z.output<typeof adminLoginSchema>,
  ip: string,
): Promise<IssuedTokens & { user: UserDocument }> {
  const now = deps.now();
  await countUse(STAFF_PER_ADDRESS, ip, now.getTime());
  await countUse(STAFF_PER_PHONE, input.phone, now.getTime());

  const user = await User.findOne({ phone: input.phone }).select('+passwordHash +totpSecretEnc');
  unknownUserHash ??= hashPassword('not a real password');
  const passwordOk = await verify(user?.passwordHash ?? (await unknownUserHash), input.password);
  if (!user?.passwordHash || !user.totpSecretEnc || !passwordOk || !isStaff(user)) {
    throw new AppError('OTP_INVALID');
  }

  const { DEMO_CODE } = deps.config;
  if (DEMO_CODE) {
    // Demonstrations hold made-up data only, and the configuration refuses this code in production.
    if (!sameText(input.totp, DEMO_CODE)) throw new AppError('OTP_INVALID');
  } else {
    await useAuthenticator(deps, user, input.totp);
  }
  if (user.status !== 'ACTIVE') throw new AppError('ACCOUNT_BLOCKED');
  return { ...(await startSession(deps, user, 'STAFF', 'Administrator website')), user };
}

/** The second factor of staff. */
async function useAuthenticator(deps: Deps, user: UserDocument, token: string): Promise<void> {
  if (!user.totpSecretEnc) throw new AppError('OTP_INVALID');
  const now = deps.now();
  const totp = totpFor(decryptField(deps.config.FIELD_ENCRYPTION_KEY, user.totpSecretEnc));
  const drift = totp.validate({ token, timestamp: now.getTime(), window: 1 });
  if (drift === null) throw new AppError('OTP_INVALID');
  // Each authenticator code works once.
  const step = Math.floor(now.getTime() / 30_000) + drift;
  const fresh = await User.updateOne(
    { _id: user._id, $or: [{ totpLastStep: null }, { totpLastStep: { $lt: step } }] },
    { $set: { totpLastStep: step } },
  );
  if (fresh.modifiedCount !== 1) throw new AppError('OTP_INVALID');
}
