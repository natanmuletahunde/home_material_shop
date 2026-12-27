import { z } from 'zod';
import { phoneSchema } from './auth';
import { type LocalText, MAX_QTY, type ProductView } from './catalogue';
import {
  type OpenHours,
  type PaymentAccount,
  type Pin,
  pinSchema,
  VEHICLE_CLASSES,
  type VehicleClass,
} from './supplier';
import type { Unit } from './units';

export const SUPPLIER_ORDER_STATUSES = [
  'PENDING_SUPPLIER',
  'REVISED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'IN_DELIVERY',
  'DELIVERED',
  'COMPLETED',
  'REJECTED',
  'EXPIRED',
  'CANCELLED',
  'DELIVERY_FAILED',
] as const;
export type SupplierOrderStatus = (typeof SUPPLIER_ORDER_STATUSES)[number];
export const ORDER_STATUSES = [
  'AWAITING_CONFIRMATION',
  'IN_PROGRESS',
  'PARTLY_DELIVERED',
  'COMPLETED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** How a shop looks at its orders: to answer, to work on, and finished. */
export const ORDER_GROUPS = {
  NEW: ['PENDING_SUPPLIER', 'REVISED'],
  OPEN: ['ACCEPTED', 'PREPARING', 'READY', 'IN_DELIVERY', 'DELIVERY_FAILED', 'DELIVERED'],
  DONE: ['COMPLETED', 'REJECTED', 'EXPIRED', 'CANCELLED'],
} as const satisfies Record<string, readonly SupplierOrderStatus[]>;
export type OrderGroup = keyof typeof ORDER_GROUPS;

/** Nothing was or will be delivered. */
const ENDED_WITHOUT_GOODS: readonly SupplierOrderStatus[] = ['REJECTED', 'EXPIRED', 'CANCELLED'];
/** The shop may see where and to whom it delivers only while it has agreed to (DD-05). */
export const CONTACT_VISIBLE: readonly SupplierOrderStatus[] = [
  'ACCEPTED',
  'PREPARING',
  'READY',
  'IN_DELIVERY',
  'DELIVERY_FAILED',
  'DELIVERED',
  'COMPLETED',
];

/** The status of the whole order follows from its parts (business logic, section 5). */
export function mainStatus(parts: readonly SupplierOrderStatus[]): OrderStatus {
  const left = parts.filter((status) => !ENDED_WITHOUT_GOODS.includes(status));
  if (left.length === 0) return 'CANCELLED';
  if (left.every((status) => status === 'COMPLETED')) return 'COMPLETED';
  if (left.some((status) => status === 'COMPLETED' || status === 'DELIVERED')) return 'PARTLY_DELIVERED';
  if (left.some((status) => status === 'PENDING_SUPPLIER' || status === 'REVISED'))
    return 'AWAITING_CONFIRMATION';
  return 'IN_PROGRESS';
}

export const PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'TELEBIRR'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const DELIVERY_METHODS = ['DELIVERY', 'PICKUP'] as const;
export type DeliveryMethod = (typeof DELIVERY_METHODS)[number];
export const ROAD_TYPES = ['ASPHALT', 'COBBLESTONE', 'GRAVEL', 'DIRT'] as const;

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const id = z.string().regex(/^[0-9a-f]{24}$/);
const qty = whole(1, MAX_QTY);
const qtyOrNone = whole(0, MAX_QTY);
const money = whole(0, 100_000_000_000);
const price = whole(1, 10_000_000_000);
const time = z.iso.datetime();
const reason = text(2, 500);
const version = whole(0, 1_000_000);
const once = <T>(items: readonly T[], key: (item: T) => string): boolean =>
  new Set(items.map(key)).size === items.length;

// ---- places
export const addressInputSchema = z.strictObject({
  label: text(1, 40),
  city: text(1, 80),
  landmark: text(2, 200),
  phone: phoneSchema,
  pin: pinSchema,
  region: text(1, 80).optional(),
  subCity: text(1, 80).optional(),
  woreda: text(1, 40).optional(),
  kebele: text(1, 40).optional(),
  street: text(1, 120).optional(),
  houseNo: text(1, 40).optional(),
  directions: text(1, 500).optional(),
  access: z
    .strictObject({
      roadType: z.enum(ROAD_TYPES),
      maxVehicleClass: z.enum(VEHICLE_CLASSES),
      unloadingHelp: z.boolean(),
    })
    .optional(),
});
export type AddressInput = z.output<typeof addressInputSchema>;
export interface AddressView {
  id: string;
  address: AddressInput;
}

// ---- cart and checkout
export const cartItemSchema = z.strictObject({ offerId: id, qty });
export type CartItemInput = z.output<typeof cartItemSchema>;
export const cartQtySchema = z.strictObject({ qty });

const groupChoiceSchema = z.strictObject({
  locationId: id,
  method: z.enum(DELIVERY_METHODS),
  windowStart: time,
  windowEnd: time,
  paymentMethod: z.enum(PAYMENT_METHODS),
  /** Missing means all of it when paying in cash, and none of it otherwise. */
  plannedCash: money.optional(),
});
export type GroupChoice = z.output<typeof groupChoiceSchema>;
const groups = z
  .array(groupChoiceSchema)
  .min(1)
  .max(20)
  .refine((list) => once(list, (group) => group.locationId), 'each branch only once');
export const quoteRequestSchema = z.strictObject({ addressId: id.optional(), groups });
export type QuoteRequest = z.output<typeof quoteRequestSchema>;
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const checkoutRequestSchema = z.strictObject({ quoteHash: hash, request: quoteRequestSchema });

const assistedItems = z
  .array(cartItemSchema)
  .min(1)
  .max(100)
  .refine((list) => once(list, (item) => item.offerId), 'each offer only once');
export const assistedStartSchema = z.strictObject({ phone: phoneSchema });
export const assistedQuoteSchema = z.strictObject({
  address: addressInputSchema,
  items: assistedItems,
  groups,
});
export const assistedOrderSchema = z.strictObject({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  /** For callers without an account. */
  name: text(2, 80).optional(),
  address: addressInputSchema,
  items: assistedItems,
  groups,
  quoteHash: hash.optional(),
});
export type AssistedOrderInput = z.output<typeof assistedOrderSchema>;

export type LineProblem = 'PRICE_EXPIRED' | 'OUT_OF_STOCK' | 'BELOW_MINIMUM' | 'UNAVAILABLE';
export interface CartLine {
  itemId: string;
  offerId: string;
  name: LocalText;
  qty: number;
  unit: Unit;
  unitPrice: number;
  lineTotal: number;
  minQty: number;
  stepQty: number;
  problem?: LineProblem;
}
export interface CartGroup {
  locationId: string;
  supplierId: string;
  supplierName: string;
  locationName: string;
  deliveryOffered: boolean;
  hours: OpenHours[];
  lines: CartLine[];
  subtotal: number;
}
export interface CartView {
  groups: CartGroup[];
  total: number;
}
export interface QuoteGroup {
  locationId: string;
  supplierName: string;
  method: DeliveryMethod;
  lines: CartLine[];
  distanceKm?: number;
  vehicleClass?: VehicleClass;
  trips: number;
  deliveryFee: number;
  deliveryIsEstimate: boolean;
  items: number;
  vat: number;
  total: number;
  cashAllowed: number;
}
export interface QuoteView {
  quoteHash: string;
  groups: QuoteGroup[];
  total: number;
  /** Codes, which the app translates. */
  warnings: string[];
}

// ---- search
export const PRODUCT_SORTS = ['RELEVANCE', 'PRICE', 'DISTANCE'] as const;
export interface ProductCard {
  id: string;
  name: LocalText;
  imageUrl?: string;
  offerCount: number;
  fromPrice?: number;
  unit: Unit;
}
export type OfferObstacle = 'PRICE_EXPIRED' | 'OUT_OF_STOCK' | 'NO_DELIVERY' | 'BELOW_MINIMUM';
export interface OfferComparison {
  offerId: string;
  supplierId: string;
  supplierName: string;
  locationId: string;
  locationName: string;
  distanceKm?: number;
  /** Ten-thousandths of a star: 45000 means 4.5. */
  ratingAverageBp: number;
  ratingCount: number;
  /** The wanted quantity in the unit of this offer, rounded up to what the shop sells. */
  qty: number;
  minQty: number;
  stepQty: number;
  unit: Unit;
  unitPrice: number;
  comparisonPrice: number;
  vatRateBp: number;
  deliveryFee?: number;
  deliveredTotal?: number;
  deliveryIsEstimate: boolean;
  confirmedAt: string;
  orderable: boolean;
  reason?: OfferObstacle;
}
export interface PublicLocation {
  id: string;
  supplierId: string;
  supplierName: string;
  name: string;
  pin: Pin;
  openNow: boolean;
  hours: OpenHours[];
  distanceKm?: number;
}
export interface PublicSupplier {
  id: string;
  tradeName: string;
  verifiedAt: string;
  ratingAverageBp: number;
  ratingCount: number;
  locations: PublicLocation[];
}
export type PublicProduct = ProductView;

// ---- orders
export const versionSchema = z.strictObject({ version });
export const versionReasonSchema = z.strictObject({ version, reason });
export const revisionInputSchema = z.strictObject({
  version,
  items: z
    .array(z.strictObject({ offerId: id, qty, unitPrice: price }))
    .min(1)
    .max(100)
    .refine((list) => once(list, (item) => item.offerId), 'each offer only once'),
  deliveryFee: money,
  reason,
});
export type RevisionInput = z.output<typeof revisionInputSchema>;
export const revisionAnswerSchema = z.strictObject({ version, accept: z.boolean() });
export const decisionSchema = z.strictObject({ approve: z.boolean(), reason });

const countedItems = z
  .array(z.strictObject({ offerId: id, deliveredQty: qtyOrNone }))
  .min(1)
  .max(100)
  .refine((list) => once(list, (item) => item.offerId), 'each offer only once');
export type CountedItem = z.output<typeof countedItems>[number];
const sixDigits = z.string().regex(/^\d{6}$/);
export const pickupDoneSchema = z.strictObject({ version, code: sixDigits, items: countedItems });

export const returnInputSchema = z
  .strictObject({
    version,
    action: z.enum(['RETRY', 'CANCEL']),
    items: z
      .array(z.strictObject({ offerId: id, goodQty: qtyOrNone }))
      .min(1)
      .max(100)
      .refine((list) => once(list, (item) => item.offerId), 'each offer only once'),
    windowStart: time.optional(),
    windowEnd: time.optional(),
  })
  .refine((value) => value.action === 'CANCEL' || (value.windowStart && value.windowEnd), {
    path: ['windowStart'],
    message: 'a new delivery time is needed',
  });
export type ReturnInput = z.output<typeof returnInputSchema>;

export interface OrderItemView {
  offerId: string;
  name: LocalText;
  unit: Unit;
  qty: number;
  unitPrice: number;
  vatRateBp: number;
  lineTotal: number;
  deliveredQty?: number;
}
export interface HistoryEntry {
  from?: SupplierOrderStatus;
  to: SupplierOrderStatus;
  role: string;
  reason?: string;
  at: string;
}
export interface RevisionView {
  items: Array<{ offerId: string; qty: number; unitPrice: number }>;
  deliveryFee: number;
  reason: string;
  answerBy: string;
}
export interface SupplierOrderView {
  id: string;
  orderId: string;
  number: string;
  status: SupplierOrderStatus;
  version: number;
  supplierId: string;
  supplierName: string;
  pickup: PublicLocation;
  pickupPhone?: string;
  customerName?: string;
  customerPhone?: string;
  items: OrderItemView[];
  itemsTotal: number;
  vat: number;
  deliveryFee: number;
  total: number;
  amountDue: number;
  paid: number;
  method: DeliveryMethod;
  vehicleClass?: VehicleClass;
  trips: number;
  deliveryIsEstimate: boolean;
  windowStart: string;
  windowEnd: string;
  paymentMethod: PaymentMethod;
  plannedCash: number;
  createdAt: string;
  needsCustomerConfirmation: boolean;
  reviewed: boolean;
  respondBy?: string;
  revision?: RevisionView;
  disputed: boolean;
  cancelRequested: boolean;
  dropArea: string;
  dropOff?: AddressInput;
  distanceKm?: number;
  deliveryId?: string;
  deliveryCode?: string;
  driverPhone?: string;
  paymentAccounts?: PaymentAccount[];
  history: HistoryEntry[];
}
export interface OrderView {
  id: string;
  number: string;
  status: OrderStatus;
  total: number;
  /** Missing when everything is collected at the shops. */
  address?: AddressInput;
  supplierOrders: SupplierOrderView[];
  createdAt: string;
  customerName?: string;
  customerPhone?: string;
  assisted?: boolean;
}

// ---- payments and refunds
export const PAYMENT_STATUSES = ['RECORDED', 'CONFIRMED', 'DISPUTED', 'VOID'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
const referenceSchema = z
  .string()
  /** Written in one spelling, so that the same transfer cannot be used twice. */
  .transform((value) => value.replace(/\s+/g, '').toUpperCase())
  .pipe(z.string().min(3).max(80));
export const paymentInputSchema = z.strictObject({
  amount: price,
  method: z.enum(PAYMENT_METHODS),
  reference: referenceSchema.optional(),
});
export type PaymentInput = z.output<typeof paymentInputSchema>;
export const paymentAnswerSchema = z.strictObject({ received: z.boolean(), note: text(1, 500).optional() });
export type PaymentAnswer = z.output<typeof paymentAnswerSchema>;
export const paymentDecisionSchema = z.strictObject({ decision: z.enum(['CONFIRM', 'VOID']), reason });
export interface PaymentView {
  id: string;
  supplierOrderId: string;
  payment: PaymentInput;
  status: PaymentStatus;
  flags: 'OVER_CASH_LIMIT'[];
  recordedAt: string;
}
export const REFUND_STATUSES = ['REQUESTED', 'APPROVED', 'DECLINED', 'PAID', 'CONFIRMED'] as const;
export type RefundStatus = (typeof REFUND_STATUSES)[number];
export const refundInputSchema = z.strictObject({
  paymentId: id,
  amount: price,
  reason,
  complaintId: id.optional(),
});
export type RefundInput = z.output<typeof refundInputSchema>;
export const refundProofSchema = z.strictObject({ reference: referenceSchema, uploadId: id.optional() });
export interface RefundView {
  id: string;
  refund: RefundInput;
  status: RefundStatus;
  supplierOrderId: string;
  orderNumber: string;
  reference?: string;
  proofUrl?: string;
  dueAt?: string;
}

// ---- delivery
export const DELIVERY_STATUSES = [
  'ASSIGNED',
  'LOADED',
  'ON_THE_WAY',
  'ARRIVED',
  'DELIVERED',
  'FAILED',
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];
export const DELIVERY_STEPS = ['LOADED', 'ON_THE_WAY', 'ARRIVED'] as const;
export const FAIL_REASONS = [
  'NOBODY_THERE',
  'NO_ACCESS',
  'WRONG_ADDRESS',
  'REFUSED',
  'DAMAGED',
  'VEHICLE_FAULT',
] as const;
export type FailReason = (typeof FAIL_REASONS)[number];
const clientEventId = z.uuid().transform((value) => value.toLowerCase());
export const assignSchema = z.strictObject({ driverId: id, vehicleId: id });
export const deliveryEventSchema = z.strictObject({
  clientEventId,
  status: z.enum(DELIVERY_STEPS),
  happenedAt: time,
  pin: pinSchema.optional(),
});
export type DeliveryEventInput = z.output<typeof deliveryEventSchema>;
export const deliveryCompleteSchema = z
  .strictObject({
    clientEventId,
    happenedAt: time,
    /** True when the driver had no connection, so that a wrong code could not be refused on the spot. */
    capturedOffline: z.boolean(),
    items: countedItems,
    code: sixDigits.optional(),
    photoUploadIds: z.array(id).min(1).max(5).optional(),
    recipientName: text(2, 80).optional(),
    fallbackReason: text(2, 300).optional(),
    payments: z.array(paymentInputSchema).max(5).optional(),
  })
  .refine((value) => value.code || (value.photoUploadIds && value.recipientName && value.fallbackReason), {
    path: ['code'],
    message: 'needs the code, or a photo with the name and a reason',
  });
export type DeliveryCompleteInput = z.output<typeof deliveryCompleteSchema>;
export const deliveryFailSchema = z.strictObject({
  clientEventId,
  happenedAt: time,
  reason: z.enum(FAIL_REASONS),
  note: text(1, 500).optional(),
  photoUploadIds: z.array(id).min(1).max(5),
});
export type DeliveryFailInput = z.output<typeof deliveryFailSchema>;
export const deliveryAnswerSchema = z.strictObject({ agree: z.boolean(), note: text(1, 500).optional() });
export interface DeliveryView {
  id: string;
  supplierOrderId: string;
  status: DeliveryStatus;
  pickup: PublicLocation;
  dropOff: AddressInput;
  items: OrderItemView[];
  amountDue: number;
  cashAllowed: number;
  windowStart: string;
  windowEnd: string;
  needsCustomerConfirmation: boolean;
  orderNumber: string;
  attempt: number;
  trips: number;
  driverId: string;
  driverName: string;
  vehicleId: string;
  vehiclePlate: string;
  codeBlocked: boolean;
  recipientName?: string;
  failureReason?: string;
  note?: string;
  photoUrls?: string[];
}
export interface DriverView {
  id: string;
  name: string;
}
