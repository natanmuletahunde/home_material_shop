/** Tells whether something still belongs to running business, so that it cannot be removed. */
import type { SupplierOrderStatus } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../platform/errors';
import { Delivery, OPEN_DELIVERY } from '../deliveries/delivery.model';
import { SupplierOrder } from './order.models';

const OPEN: readonly SupplierOrderStatus[] = [
  'PENDING_SUPPLIER',
  'REVISED',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'IN_DELIVERY',
  'DELIVERY_FAILED',
  'DELIVERED',
];

export async function refuseWithOpenOrders(
  filter: { locationId: string } | { customerId: string },
  session: ClientSession | null = null,
): Promise<void> {
  if (await SupplierOrder.exists({ ...filter, status: { $in: OPEN } }).session(session)) {
    throw new AppError('IN_USE');
  }
}

export async function refuseWithOpenDeliveries(
  filter: { driverId: string; supplierId: string } | { vehicleId: string },
  session: ClientSession | null = null,
): Promise<void> {
  if (await Delivery.exists({ ...filter, status: OPEN_DELIVERY }).session(session))
    throw new AppError('IN_USE');
}
