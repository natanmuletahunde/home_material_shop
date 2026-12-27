import { Secret } from 'otpauth';
import type { Config } from '../../config';
import { encryptField } from '../../platform/crypto';
import { User } from '../users/user.model';
import { hashPassword, totpFor } from './auth.service';

export async function createStaffAccount(
  config: Config,
  input: { phone: string; name: string; password: string; role: 'admin' | 'support' },
): Promise<{ userId: string; secret: string; otpauthUrl: string }> {
  if (input.password.length < 12) throw new Error('The password needs at least 12 characters.');
  if (await User.exists({ phone: input.phone })) {
    throw new Error('This number already has an account. Staff accounts need their own number.');
  }
  const secret = new Secret({ size: 20 }).base32;
  const user = await User.create({
    phone: input.phone,
    name: input.name,
    language: 'en',
    roles: [{ role: input.role }],
    passwordHash: await hashPassword(input.password),
    totpSecretEnc: encryptField(config.FIELD_ENCRYPTION_KEY, secret),
  });
  const totp = totpFor(secret);
  totp.label = input.phone;
  return { userId: user.id, secret, otpauthUrl: totp.toString() };
}
