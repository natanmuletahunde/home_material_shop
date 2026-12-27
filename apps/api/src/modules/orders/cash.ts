import type { ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import { CashDailyTotal } from './order.models';

export interface CashDay {
  customerId: string;
  supplierId: string;
  /** Delivery day in Addis Ababa. */
  day: string;
}

/** Cash that may still be planned for this customer, supplier and day (business logic, section 8). */
export async function cashLeft(day: CashDay, limit: number, session: ClientSession | null): Promise<number> {
  const used = await CashDailyTotal.findOne({ ...day }).session(session);
  return Math.max(0, limit - (used?.totalSantim ?? 0));
}

/** One conditional update, so two orders at the same moment cannot both slip under the limit. */
export async function planCash(
  day: CashDay,
  amount: number,
  limit: number,
  session: ClientSession,
): Promise<void> {
  if (amount === 0) return;
  await CashDailyTotal.updateOne({ ...day }, { $setOnInsert: { totalSantim: 0 } }, { session, upsert: true });
  const raised = await CashDailyTotal.updateOne(
    { ...day, totalSantim: { $lte: limit - amount } },
    { $inc: { totalSantim: amount } },
    { session },
  );
  if (raised.modifiedCount !== 1) throw new AppError('CASH_LIMIT', { details: { cashAllowed: 0 } });
}

export async function releaseCash(day: CashDay, amount: number, session: ClientSession): Promise<void> {
  if (amount === 0) return;
  await CashDailyTotal.updateOne({ ...day }, { $inc: { totalSantim: -amount } }, { session });
}
