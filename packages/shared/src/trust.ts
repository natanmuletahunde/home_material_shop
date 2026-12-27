/** Reviews, complaints, messages, settings, reports and administration. */
import { z } from 'zod';
import { phoneSchema, type UserView } from './auth';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const id = z.string().regex(/^[0-9a-f]{24}$/);

export const reviewInputSchema = z.strictObject({ rating: whole(1, 5), text: text(1, 1000).optional() });
export type ReviewInput = z.output<typeof reviewInputSchema>;
export const replySchema = z.strictObject({ text: text(1, 1000) });
export interface ReviewView {
  id: string;
  review: ReviewInput;
  authorName: string;
  reply?: string;
  hidden?: boolean;
  supplierName?: string;
  at: string;
}

export const COMPLAINT_TYPES = [
  'SHORTAGE',
  'DAMAGE',
  'QUALITY',
  'WRONG_ITEM',
  'NOT_DELIVERED',
  'PAYMENT',
  'OTHER',
] as const;
export type ComplaintType = (typeof COMPLAINT_TYPES)[number];
export const COMPLAINT_STATUSES = ['OPEN', 'AWAITING_SUPPLIER', 'UNDER_REVIEW', 'RESOLVED'] as const;
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export const OUTCOMES = [
  'NO_ACTION',
  'REPLACEMENT',
  'PARTIAL_REFUND',
  'FULL_REFUND',
  'WARNING',
  'SUSPENSION',
] as const;
export type Outcome = (typeof OUTCOMES)[number];

export const complaintInputSchema = z.strictObject({
  supplierOrderId: id,
  type: z.enum(COMPLAINT_TYPES),
  text: text(5, 2000),
  photoUploadIds: z.array(id).max(8).optional(),
});
export type ComplaintInput = z.output<typeof complaintInputSchema>;
export const messageInputSchema = z.strictObject({
  text: text(1, 2000),
  photoUploadIds: z.array(id).max(8).optional(),
});
export const complaintDecisionSchema = z
  .strictObject({
    outcome: z.enum(OUTCOMES),
    reason: text(5, 1000),
    refundPaymentId: id.optional(),
    refundAmount: whole(1, 10_000_000_000).optional(),
  })
  .refine((value) => !value.outcome.endsWith('REFUND') || value.refundPaymentId, {
    path: ['refundPaymentId'],
    message: 'is required for a refund',
  })
  .refine((value) => value.outcome !== 'PARTIAL_REFUND' || value.refundAmount, {
    path: ['refundAmount'],
    message: 'is required for a partial refund',
  });
export type ComplaintDecision = z.output<typeof complaintDecisionSchema>;
export interface ComplaintMessage {
  role: string;
  text: string;
  at: string;
  photoUrls?: string[];
}
export interface ComplaintView {
  id: string;
  complaint: ComplaintInput;
  status: ComplaintStatus;
  messages: ComplaintMessage[];
  orderNumber: string;
  supplierName: string;
  createdAt: string;
  answerBy?: string;
  decision?: Outcome;
  outcome?: string;
}

export const pushTokenSchema = z.strictObject({ token: text(10, 500), platform: z.enum(['ANDROID', 'IOS']) });
export interface NotificationView {
  id: string;
  title: string;
  text: string;
  /** Where the app goes when the message is opened, for example "order/<id>". */
  link?: string;
  read: boolean;
  at: string;
}

/** Business settings that an administrator can change without a new release, with their defaults. */
export const SETTINGS = {
  supplierAnswerMinutes: 30,
  revisionAnswerMinutes: 60,
  /** Whole santim. */
  cashLimit: 3_000_000,
  /** Percent of the straight-line distance, when no road distance is available. */
  distancePercent: 140,
  paymentReminderHours: 24,
  paymentEscalationHours: 72,
  refundDays: 7,
  refundConfirmDays: 7,
  visibleDamageHours: 48,
  otherComplaintDays: 7,
  complaintAnswerHours: 24,
} as const;
export type SettingKey = keyof typeof SETTINGS;
export type Settings = Record<SettingKey, number>;
export const settingInputSchema = z.strictObject({ value: whole(1, 1_000_000_000), reason: text(2, 500) });
export interface SettingView {
  key: string;
  value: number;
  defaultValue: number;
  updatedAt?: string;
}

export const truckRuleSchema = z
  .strictObject({
    city: text(1, 80),
    minKg: whole(0, 100_000),
    maxKg: whole(1, 100_000),
    weekdays: z
      .array(whole(0, 6))
      .min(1)
      .max(7)
      .refine((days) => new Set(days).size === days.length, 'each day only once'),
    blockedFrom: whole(0, 1440),
    blockedTo: whole(0, 1440),
    source: text(2, 300),
    verifiedAt: z.iso.date(),
  })
  .refine((rule) => rule.minKg < rule.maxKg, {
    path: ['maxKg'],
    message: 'must be above the smallest weight',
  })
  .refine((rule) => rule.blockedFrom !== rule.blockedTo, { path: ['blockedTo'], message: 'must differ' });
export type TruckRuleInput = z.output<typeof truckRuleSchema>;
export interface TruckRuleView {
  id: string;
  rule: TruckRuleInput;
}

export const userAdminPatchSchema = z.strictObject({
  status: z.enum(['ACTIVE', 'BLOCKED']),
  reason: text(2, 500),
});
export const staffAccountSchema = z.strictObject({
  phone: phoneSchema,
  name: text(2, 80),
  role: z.enum(['support', 'admin']),
});
export interface StaffCreated {
  user: UserView;
  password: string;
  otpauthUrl: string;
}

export const REPORTS = ['orders', 'acceptance', 'delivery', 'price-age', 'complaints'] as const;
export type ReportName = (typeof REPORTS)[number];
export interface ReportView {
  from: string;
  to: string;
  rows: Array<Record<string, string | number>>;
}
export interface DashboardView {
  lateResponses: number;
  waitingApprovals: number;
  openComplaints: number;
  unconfirmedPayments: number;
  overdueRefunds: number;
  stalePrices: number;
  failedDeliveries: number;
}
