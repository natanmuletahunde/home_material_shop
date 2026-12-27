import { z } from 'zod';
import { ETHIOPIAN_MOBILE } from './phone';

export const ROLES = ['customer', 'supplier_owner', 'supplier_staff', 'driver', 'support', 'admin'] as const;
export type Role = (typeof ROLES)[number];
/** These accounts sign in with a password and authenticator app, never with an SMS code. */
export const STAFF_ROLES: readonly Role[] = ['support', 'admin'];

/** Version of the privacy notice a new user agrees to. */
export const CONSENT_VERSION = '2026-12';

export const phoneSchema = z.string().regex(ETHIOPIAN_MOBILE);
const nameSchema = z.string().trim().min(2).max(80);

export const otpRequestSchema = z.strictObject({ phone: phoneSchema });
export const otpVerifySchema = z.strictObject({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  name: nameSchema.optional(),
  consentVersion: z.string().min(1).max(20).optional(),
  device: z.string().min(1).max(120).optional(),
});
export const refreshRequestSchema = z.strictObject({ refreshToken: z.string().min(32).max(512) });
export const adminLoginSchema = z.strictObject({
  phone: phoneSchema,
  password: z.string().min(12).max(128),
  totp: z.string().regex(/^\d{6}$/),
});
export const userPatchSchema = z.strictObject({
  name: nameSchema.optional(),
  language: z.enum(['en', 'am']).optional(),
  calendar: z.enum(['ETHIOPIAN', 'GREGORIAN']).optional(),
});

export interface RoleGrant {
  role: Role;
  supplierId?: string;
  locationIds?: string[];
}
export interface UserView {
  id: string;
  phone: string;
  name: string;
  language: 'en' | 'am';
  calendar: 'ETHIOPIAN' | 'GREGORIAN';
  roles: RoleGrant[];
  status: 'ACTIVE' | 'BLOCKED' | 'DELETED';
}
export interface TokensView {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserView;
}
export interface SessionView {
  id: string;
  device: string;
  lastUsedAt: string;
  current: boolean;
}
