import { z } from 'zod';
import { phoneSchema } from './auth';
import { addisDay } from './calendar';

export const SUPPLIER_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'CHANGES_NEEDED',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
] as const;
export type SupplierStatus = (typeof SUPPLIER_STATUSES)[number];

export const DOCUMENT_TYPES = ['TRADE_LICENCE', 'TIN_CERTIFICATE', 'SHOP_PHOTO', 'OTHER'] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
/** Without these two a supplier cannot be checked at all. */
export const REQUIRED_DOCUMENTS = ['TRADE_LICENCE', 'TIN_CERTIFICATE'] as const;

export const VEHICLE_CLASSES = ['PICKUP', 'LIGHT', 'MEDIUM', 'HEAVY'] as const;
export type VehicleClass = (typeof VEHICLE_CLASSES)[number];

export const DECISIONS = [
  'START_REVIEW',
  'APPROVE',
  'REJECT',
  'REQUEST_CHANGES',
  'SUSPEND',
  'RESTORE',
] as const;
export type Decision = (typeof DECISIONS)[number];

export const MEMBER_ROLES = ['supplier_staff', 'driver'] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

/** What is still missing before a business can be sent for verification or approved. */
export type MissingItem = (typeof REQUIRED_DOCUMENTS)[number] | 'BRANCH' | 'LICENCE_EXPIRED' | 'CHECKS';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const wholeNumber = (min: number, max: number) => z.number().int().min(min).max(max);
const idSchema = z.string().regex(/^[0-9a-f]{24}$/);
const money = wholeNumber(0, 100_000_000_000);

export const licenceSchema = z.strictObject({
  number: text(3, 60),
  categories: z.array(text(1, 80)).min(1).max(30),
  /** Last valid day, in Addis Ababa time. */
  expiresAt: z.iso.date(),
});
export const paymentAccountSchema = z.strictObject({
  method: z.enum(['BANK_TRANSFER', 'TELEBIRR']),
  provider: text(1, 80),
  accountName: text(1, 120),
  accountNumber: text(4, 40),
});
export type PaymentAccount = z.output<typeof paymentAccountSchema>;

export const supplierInputSchema = z.strictObject({
  legalName: text(2, 150),
  tradeName: text(2, 150),
  tin: z.string().regex(/^\d{10}$/),
  vatRegistered: z.boolean(),
  licence: licenceSchema,
  paymentAccounts: z.array(paymentAccountSchema).max(10).optional(),
});
export type SupplierInput = z.output<typeof supplierInputSchema>;

export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export type UploadType = (typeof UPLOAD_TYPES)[number];
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
export const uploadRequestSchema = z.strictObject({
  purpose: z.enum(['DOCUMENT', 'PRODUCT', 'PROOF', 'COMPLAINT', 'REFUND']),
  contentType: z.enum(UPLOAD_TYPES),
  sizeBytes: wholeNumber(1, MAX_UPLOAD_BYTES),
});
export const documentInputSchema = z.strictObject({ type: z.enum(DOCUMENT_TYPES), uploadId: idSchema });

/** The pin must lie in or near Ethiopia, which catches swapped latitude and longitude. */
export const pinSchema = z.strictObject({
  lat: z.number().min(3).max(15),
  lng: z.number().min(32).max(48.5),
});
export type Pin = z.output<typeof pinSchema>;

const openHoursSchema = z
  .strictObject({ weekday: wholeNumber(0, 6), from: wholeNumber(0, 1440), to: wholeNumber(0, 1440) })
  .refine((hours) => hours.from < hours.to, { path: ['to'], message: 'must be after the opening time' });
/** Weekday 0 is Sunday. Times are minutes after midnight in Addis Ababa. */
export type OpenHours = z.output<typeof openHoursSchema>;

const feeClassSchema = z.strictObject({
  vehicleClass: z.enum(VEHICLE_CLASSES),
  base: money,
  perKm: money,
  unloading: money,
  capacityKg: wholeNumber(1, 60_000),
  capacityLitres: wholeNumber(1, 60_000),
});
export type FeeClass = z.output<typeof feeClassSchema>;

function overlaps(hours: readonly OpenHours[]): boolean {
  return hours.some((a, i) =>
    hours.some((b, j) => i < j && a.weekday === b.weekday && a.from < b.to && b.from < a.to),
  );
}

export const locationInputSchema = z
  .strictObject({
    name: text(1, 120),
    phone: z.string().regex(/^\+?\d[\d\s-]{5,17}\d$/),
    address: z.strictObject({
      city: text(1, 80),
      landmark: text(2, 200),
      subCity: text(1, 80).optional(),
      woreda: text(1, 40).optional(),
      directions: text(1, 500).optional(),
    }),
    pin: pinSchema,
    hours: z
      .array(openHoursSchema)
      .min(1)
      .max(21)
      .refine((hours) => !overlaps(hours), 'opening hours of one day must not overlap'),
    deliveryEnabled: z.boolean(),
    maxKm: wholeNumber(0, 1000),
    feeClasses: z.array(feeClassSchema).max(4),
  })
  .superRefine((branch, context) => {
    const classes = new Set(branch.feeClasses.map((fee) => fee.vehicleClass));
    if (classes.size !== branch.feeClasses.length) {
      context.addIssue({ code: 'custom', path: ['feeClasses'], message: 'each vehicle class only once' });
    }
    if (branch.deliveryEnabled && classes.size === 0) {
      context.addIssue({
        code: 'custom',
        path: ['feeClasses'],
        message: 'delivery needs at least one vehicle class',
      });
    }
    if (branch.deliveryEnabled && branch.maxKm === 0) {
      context.addIssue({
        code: 'custom',
        path: ['maxKm'],
        message: 'must be above 0 when delivery is offered',
      });
    }
  });
export type LocationInput = z.output<typeof locationInputSchema>;

export const vehicleInputSchema = z.strictObject({
  /** Stored in one spelling, so the same truck cannot be added twice. */
  plate: z
    .string()
    .transform((value) =>
      value
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '-'),
    )
    .pipe(z.string().min(3).max(20)),
  vehicleClass: z.enum(VEHICLE_CLASSES),
  capacityKg: wholeNumber(1, 60_000),
  capacityLitres: wholeNumber(1, 60_000),
});
export type VehicleInput = z.output<typeof vehicleInputSchema>;

export const staffInviteSchema = z
  .strictObject({
    phone: phoneSchema,
    role: z.enum(MEMBER_ROLES),
    locationIds: z.array(idSchema).max(50).optional(),
  })
  .refine((invite) => invite.role !== 'supplier_staff' || (invite.locationIds?.length ?? 0) > 0, {
    path: ['locationIds'],
    message: 'shop staff need at least one branch',
  });
export const invitationAnswerSchema = z.strictObject({ accept: z.boolean() });

const checksSchema = z.strictObject({
  licenceValid: z.boolean(),
  tinValid: z.boolean(),
  categoryMatches: z.boolean(),
  phoneConfirmed: z.boolean(),
  locationConfirmed: z.boolean(),
  evidence: text(2, 1000),
});
export type VerificationChecks = z.output<typeof checksSchema>;
export const evidenceSchema = z.strictObject({ evidence: text(2, 1000) });

const NEEDS_REASON: readonly Decision[] = ['REJECT', 'REQUEST_CHANGES', 'SUSPEND', 'RESTORE'];
/** Both make a supplier visible to customers, so both need the full check. */
const NEEDS_CHECKS: readonly Decision[] = ['APPROVE', 'RESTORE'];
export const supplierDecisionSchema = z
  .strictObject({
    decision: z.enum(DECISIONS),
    reason: text(2, 1000).optional(),
    checks: checksSchema.optional(),
  })
  .superRefine((value, context) => {
    if (NEEDS_REASON.includes(value.decision) && !value.reason) {
      context.addIssue({ code: 'custom', path: ['reason'], message: 'is required for this decision' });
    }
    if (NEEDS_CHECKS.includes(value.decision) && !value.checks) {
      context.addIssue({ code: 'custom', path: ['checks'], message: 'are required for this decision' });
    }
  });
export type SupplierDecision = z.output<typeof supplierDecisionSchema>;

export interface DocumentView {
  id: string;
  type: DocumentType;
  uploadedAt: string;
}
export interface SupplierView {
  id: string;
  profile: SupplierInput;
  status: SupplierStatus;
  documents: DocumentView[];
  lastReason?: string;
}
export interface LocationView {
  id: string;
  location: LocationInput;
  pinVerified: boolean;
  active: boolean;
}
export interface VehicleView {
  id: string;
  vehicle: VehicleInput;
  active: boolean;
}
export interface MemberView {
  id: string;
  name?: string;
  phone: string;
  roles: MemberRole[];
  locationIds: string[];
  status: 'INVITED' | 'ACTIVE';
}
export interface InvitationView {
  id: string;
  supplierName: string;
  role: MemberRole;
  expiresAt: string;
}
export interface UploadTicket {
  uploadId: string;
  url: string;
  expiresAt: string;
}
export interface LinkView {
  url: string;
  expiresAt: string;
}

export function licenceIsValid(expiresAt: string, now: Date): boolean {
  return expiresAt >= addisDay(now);
}

/** One list for the app and the server, so the app can say in advance what the server will ask for. */
export function missingForVerification(
  licenceExpiresAt: string,
  documentTypes: readonly DocumentType[],
  activeBranches: number,
  now: Date,
): MissingItem[] {
  const missing: MissingItem[] = REQUIRED_DOCUMENTS.filter((type) => !documentTypes.includes(type));
  if (activeBranches === 0) missing.push('BRANCH');
  if (!licenceIsValid(licenceExpiresAt, now)) missing.push('LICENCE_EXPIRED');
  return missing;
}

export function isOpenAt(hours: readonly OpenHours[], date: Date): boolean {
  const local = new Date(date.getTime() + 3 * 60 * 60 * 1000);
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  return hours.some((open) => open.weekday === local.getUTCDay() && open.from <= minute && minute < open.to);
}
