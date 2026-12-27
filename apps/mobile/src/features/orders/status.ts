import type { OrderStatus, PaymentStatus, RefundStatus, SupplierOrderStatus } from '@hm/shared';
import type { Tone } from '../../components/Info';

export const PART_TONE: Record<SupplierOrderStatus, Tone> = {
  PENDING_SUPPLIER: 'wait',
  REVISED: 'wait',
  ACCEPTED: 'busy',
  PREPARING: 'busy',
  READY: 'busy',
  IN_DELIVERY: 'busy',
  DELIVERED: 'good',
  COMPLETED: 'good',
  REJECTED: 'bad',
  EXPIRED: 'bad',
  CANCELLED: 'calm',
  DELIVERY_FAILED: 'bad',
};
export const ORDER_TONE: Record<OrderStatus, Tone> = {
  AWAITING_CONFIRMATION: 'wait',
  IN_PROGRESS: 'busy',
  PARTLY_DELIVERED: 'busy',
  COMPLETED: 'good',
  CANCELLED: 'calm',
};
export const PAYMENT_TONE: Record<PaymentStatus, Tone> = {
  RECORDED: 'wait',
  CONFIRMED: 'good',
  DISPUTED: 'bad',
  VOID: 'calm',
};
export const REFUND_TONE: Record<RefundStatus, Tone> = {
  REQUESTED: 'wait',
  APPROVED: 'wait',
  DECLINED: 'calm',
  PAID: 'busy',
  CONFIRMED: 'good',
};
/** The same list as on the server: money can be recorded from the acceptance on. */
const PAYABLE: readonly SupplierOrderStatus[] = [
  'ACCEPTED',
  'PREPARING',
  'READY',
  'IN_DELIVERY',
  'DELIVERY_FAILED',
  'DELIVERED',
  'CANCELLED',
];
export const canPay = (part: { status: SupplierOrderStatus; paid: number; amountDue: number }) =>
  PAYABLE.includes(part.status) && part.paid < part.amountDue;
