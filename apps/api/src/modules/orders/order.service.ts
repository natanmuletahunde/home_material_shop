import {
  type CartView,
  ORDER_GROUPS,
  ORDER_STATUSES,
  type OrderGroup,
  type OrderStatus,
  type OrderView,
  type Page,
  SUPPLIER_ORDER_STATUSES,
  type SupplierOrderStatus,
  type SupplierOrderView,
} from '@hm/shared';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, escapeRegex, toPage } from '../../platform/paging';
import { addToCart, getCart } from '../cart/cart.service';
import { Supplier } from '../suppliers/supplier.models';
import { User } from '../users/user.model';
import { visibleOrders } from './lifecycle';
import { Order, SupplierOrder } from './order.models';
import { orderView, orderViews, supplierOrderViews } from './order.view';

interface Paging {
  cursor?: string;
  limit: number;
}

const GROUPS: Record<'OPEN' | 'COMPLETED' | 'CANCELLED', OrderStatus[]> = {
  OPEN: ['AWAITING_CONFIRMATION', 'IN_PROGRESS', 'PARTLY_DELIVERED'],
  COMPLETED: ['COMPLETED'],
  CANCELLED: ['CANCELLED'],
};

export async function listOrders(
  deps: Deps,
  actor: Actor,
  { status, cursor, limit }: Paging & { status?: keyof typeof GROUPS },
): Promise<Page<OrderView>> {
  const orders = await Order.find({
    customerId: actor.userId,
    ...(status ? { status: { $in: GROUPS[status] } } : {}),
    ...beforeCursor(cursor),
  })
    .sort({ _id: -1 })
    .limit(limit + 1);
  const page = toPage(orders, limit, (order) => order);
  return { ...page, items: await orderViews(deps, page.items, 'customer') };
}

export async function getOrder(deps: Deps, actor: Actor, id: string): Promise<OrderView> {
  const isCustomer = actor.role.role === 'customer';
  const order = await Order.findOne({ _id: id, ...(isCustomer ? { customerId: actor.userId } : {}) });
  if (!order) throw new AppError('NOT_FOUND');
  return orderView(deps, order, isCustomer ? 'customer' : 'staff');
}

/** Puts the same goods into the cart at today's prices. Goods nobody sells any more are left out. */
export async function reorder(deps: Deps, actor: Actor, id: string): Promise<CartView> {
  const order = await Order.findOne({ _id: id, customerId: actor.userId });
  if (!order) throw new AppError('NOT_FOUND');
  for (const part of await SupplierOrder.find({ orderId: id })) {
    for (const item of part.items) {
      await addToCart(deps, actor.userId, { offerId: String(item.offerId), qty: item.qtyMilli }).catch(
        (error: unknown) => {
          if (!(error instanceof AppError)) throw error;
        },
      );
    }
  }
  return getCart(deps, actor.userId);
}

export async function listSupplierOrders(
  deps: Deps,
  actor: Actor,
  query: Paging & { locationId?: string; status?: SupplierOrderStatus; state?: OrderGroup },
): Promise<Page<SupplierOrderView>> {
  const parts = await SupplierOrder.find({
    $and: [
      visibleOrders(actor),
      query.locationId ? { locationId: query.locationId } : {},
      query.state ? { status: { $in: ORDER_GROUPS[query.state] } } : {},
    ],
    ...(query.status ? { status: query.status } : {}),
    ...beforeCursor(query.cursor),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(parts, query.limit, (part) => part);
  return { ...page, items: await supplierOrderViews(deps, page.items, 'shop') };
}

const startOfDay = (day: string) => new Date(`${day}T00:00:00+03:00`);

/**
 * For the administrators. Besides every status, two special lists can be asked for: DISPUTED, and
 * SUSPENDED_SUPPLIER for open orders of suspended shops (business logic, section 13).
 */
export async function adminListOrders(
  deps: Deps,
  query: Paging & { status?: string; q?: string; from?: string; to?: string },
): Promise<Page<OrderView>> {
  const { status, q, from, to } = query;
  const isOneOf = (list: readonly string[]) => status !== undefined && list.includes(status);
  const conditions: Record<string, unknown>[] = [];
  if (isOneOf(ORDER_STATUSES)) conditions.push({ status });
  else if (status) {
    let filter: Record<string, unknown>;
    if (status === 'DISPUTED') filter = { disputed: true };
    else if (status === 'SUSPENDED_SUPPLIER') {
      filter = {
        supplierId: { $in: await Supplier.find({ status: 'SUSPENDED' }).distinct('_id') },
        status: { $in: ['ACCEPTED', 'PREPARING', 'READY', 'IN_DELIVERY', 'DELIVERY_FAILED'] },
      };
    } else if (isOneOf(SUPPLIER_ORDER_STATUSES)) filter = { status };
    else return { items: [] };
    conditions.push({ _id: { $in: await SupplierOrder.find(filter).distinct('orderId') } });
  }
  if (q) {
    const text = { $regex: escapeRegex(q.trim()), $options: 'i' };
    const customers = await User.find({ $or: [{ phone: text }, { name: text }] })
      .limit(100)
      .distinct('_id');
    conditions.push({ $or: [{ number: text }, { customerId: { $in: customers } }] });
  }
  const createdAt = {
    ...(from ? { $gte: startOfDay(from) } : {}),
    ...(to ? { $lt: new Date(startOfDay(to).getTime() + 86_400_000) } : {}),
  };
  if (from || to) conditions.push({ createdAt });
  const orders = await Order.find({
    ...beforeCursor(query.cursor),
    ...(conditions.length > 0 ? { $and: conditions } : {}),
  })
    .sort({ _id: -1 })
    .limit(query.limit + 1);
  const page = toPage(orders, query.limit, (order) => order);
  return { ...page, items: await orderViews(deps, page.items, 'staff') };
}
