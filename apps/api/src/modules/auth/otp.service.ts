import { type Language, translate } from '@hm/shared';
import { keyedHash, randomSixDigits, sameText } from '../../platform/crypto';
import { AppError, invalidField } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { countUse, type Limit } from '../../platform/rate-limit';
import { OtpChallenge } from './auth.models';

export type Purpose = 'LOGIN' | 'ASSISTED_ORDER';

const LIFETIME_MS = 5 * 60_000;
const MAX_ATTEMPTS = 5;
const PER_PHONE: Limit = { name: 'otp-phone', max: 3, windowSeconds: 15 * 60, error: 'OTP_TOO_MANY' };
const PER_DAY: Limit = { name: 'otp-phone-day', max: 10, windowSeconds: 86_400, error: 'OTP_TOO_MANY' };

const TEXTS = { LOGIN: 'sms.otp', ASSISTED_ORDER: 'sms.orderCode' } as const;
const codeHash = (deps: Deps, purpose: Purpose, phone: string, code: string) =>
  keyedHash(deps.config.OTP_PEPPER, purpose, phone, code);

/** A hundred numbers for demonstrations. The demo server sends no SMS and accepts no other number. */
const DEMO_PHONE = /^\+2519000000\d\d$/;

export async function sendCode(
  deps: Deps,
  phone: string,
  purpose: Purpose,
  language: Language,
): Promise<void> {
  const now = deps.now().getTime();
  const { DEMO_CODE } = deps.config;
  if (DEMO_CODE && !DEMO_PHONE.test(phone)) throw invalidField('phone', 'is not a demonstration number');
  if (!DEMO_CODE) {
    await countUse(PER_PHONE, phone, now);
    await countUse(PER_DAY, phone, now);
  }
  const code = DEMO_CODE ?? randomSixDigits();
  await OtpChallenge.updateOne(
    { phone, purpose },
    {
      $set: {
        codeHash: codeHash(deps, purpose, phone, code),
        attempts: 0,
        expiresAt: new Date(now + LIFETIME_MS),
      },
    },
    { upsert: true },
  );
  await deps.sms.send(phone, translate(language, TEXTS[purpose], { code }));
}

/**
 * Checks a code and returns the function that uses it up. Until then it can be sent again, for example
 * after the person has typed a missing name.
 */
export async function checkCode(
  deps: Deps,
  phone: string,
  purpose: Purpose,
  code: string,
): Promise<() => Promise<void>> {
  // The attempt is counted before the code is compared, so parallel guesses cannot exceed the limit.
  const open = { phone, purpose, expiresAt: { $gt: deps.now() } };
  const challenge = await OtpChallenge.findOneAndUpdate(
    { ...open, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
  );
  if (!challenge) throw new AppError((await OtpChallenge.exists(open)) ? 'OTP_TOO_MANY' : 'OTP_INVALID');
  const presented = codeHash(deps, purpose, phone, code);
  if (!sameText(challenge.codeHash, presented)) throw new AppError('OTP_INVALID');
  return async () => {
    // Deleting the exact code makes it usable once, even when two requests arrive together.
    const used = await OtpChallenge.deleteOne({ _id: challenge._id, codeHash: presented });
    if (used.deletedCount !== 1) throw new AppError('OTP_INVALID');
  };
}
