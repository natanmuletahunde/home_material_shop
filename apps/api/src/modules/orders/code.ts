import { createHmac } from 'node:crypto';
import { sameText } from '../../platform/crypto';
import type { Deps } from '../../platform/http';

/**
 * The six digits a customer gives to the driver or the shop. They are calculated from the order, the
 * attempt and a server secret, so the customer can open them again and no copy is stored.
 */
export function orderCode(deps: Deps, codeFor: string): string {
  const digest = createHmac('sha256', deps.config.OTP_PEPPER).update(`order-code\u0000${codeFor}`).digest();
  return String(digest.readUInt32BE(0) % 1_000_000).padStart(6, '0');
}

export const codeKey = (supplierOrderId: string, attempt: number): string => `${supplierOrderId}:${attempt}`;
export const isOrderCode = (deps: Deps, codeFor: string, given: string): boolean =>
  sameText(orderCode(deps, codeFor), given);
