import {
  CONTACT_VISIBLE,
  maskMobile,
  type OrderItemView,
  type OrderView,
  type SupplierOrderView,
} from '@hm/shared';
import type { ClientSession } from 'mongoose';
import type { Deps } from '../../platform/http';
import { plainAddress } from '../addresses/address.model';
import { plainText } from '../catalogue/catalogue.models';
import { Delivery } from '../deliveries/delivery.model';
import { publicLocation } from '../market/market.service';
import { Supplier, SupplierLocation, supplierView } from '../suppliers/supplier.models';
import { User } from '../users/user.model';
import { codeKey, orderCode } from './code';
import { Order, type OrderDocument, SupplierOrder, type SupplierOrderDocument } from './order.models';

/** Decides what is shown: customers get the code and accounts, shops the address after accepting. */
export type Viewer = 'customer' | 'shop' | 'staff';

export const itemViews = (part: SupplierOrderDocument): OrderItemView[] =>
  part.items.map((item) => ({
    offerId: String(item.offerId),
    name: plainText(item.name),
    unit: item.unit,
    qty: item.qtyMilli,
    unitPrice: item.unitPriceSantim,
    vatRateBp: item.vatRateBp,
    lineTotal: item.lineTotalSantim,
    ...(typeof item.deliveredQtyMilli === 'number' ? { deliveredQty: item.deliveredQtyMilli } : {}),
  }));

const ENDED = ['REJECTED', 'EXPIRED', 'CANCELLED'];
/** Until the goods are counted, the agreed total. After that, what was really delivered. */
export const amountDue = (part: SupplierOrderDocument): number =>
  part.amountDueSantim ?? (ENDED.includes(part.status) ? 0 : part.totals.totalSantim);

export async function supplierOrderViews(
  deps: Deps,
  parts: readonly SupplierOrderDocument[],
  viewer: Viewer,
  session: ClientSession | null = null,
): Promise<SupplierOrderView[]> {
  const ids = <T>(pick: (part: SupplierOrderDocument) => T) => ({ $in: parts.map(pick) });
  const orders = await Order.find({ _id: ids((part) => part.orderId) }).session(session);
  const branches = await SupplierLocation.find({ _id: ids((part) => part.locationId) }).session(session);
  const suppliers = await Supplier.find({ _id: ids((part) => part.supplierId) }).session(session);
  const customers = await User.find({ _id: ids((part) => part.customerId) }).session(session);
  const deliveries = await Delivery.find({ supplierOrderId: ids((part) => part._id) })
    .sort({ attempt: -1 })
    .session(session);
  const drivers = await User.find({ _id: { $in: deliveries.map((item) => item.driverId) } }).session(session);

  return parts.map((part) => {
    const order = orders.find((item) => item._id.equals(part.orderId));
    const branch = branches.find((item) => item._id.equals(part.locationId));
    const supplier = suppliers.find((item) => item._id.equals(part.supplierId));
    if (!order || !branch || !supplier) throw new Error(`Order ${part.number} is incomplete`);
    const customer = customers.find((item) => item._id.equals(part.customerId));
    const delivery = deliveries.find((item) => item.supplierOrderId.equals(part._id));
    const driver = drivers.find((item) => delivery && item._id.equals(delivery.driverId));
    const address = order.address && plainAddress(order.address);
    const agreed = CONTACT_VISIBLE.includes(part.status);
    const forCustomer = viewer === 'customer';
    const mayContact = viewer === 'staff' || (agreed && !forCustomer);
    const phone = customer?.phone ?? '-';

    let deliveryCode: string | undefined;
    if (forCustomer && part.delivery.method === 'PICKUP' && part.status === 'READY') {
      deliveryCode = orderCode(deps, codeKey(part.id, part.round));
    } else if (forCustomer && part.status === 'IN_DELIVERY' && delivery) {
      deliveryCode = orderCode(deps, codeKey(part.id, delivery.attempt));
    }
    const driverPhone = forCustomer && part.status === 'IN_DELIVERY' ? driver?.phone : undefined;
    const accounts = forCustomer && agreed ? supplierView(supplier).profile.paymentAccounts : undefined;
    const { delivery: plan, revision } = part;
    return {
      id: part.id,
      orderId: String(part.orderId),
      number: part.number,
      status: part.status,
      version: part.version,
      supplierId: String(part.supplierId),
      supplierName: part.supplierName,
      pickup: publicLocation(deps, branch, part.supplierName),
      ...(agreed ? { pickupPhone: branch.phone } : {}),
      ...(mayContact && customer ? { customerName: customer.name } : {}),
      ...(mayContact ? { customerPhone: viewer === 'staff' ? maskMobile(phone) : phone } : {}),
      items: itemViews(part),
      itemsTotal: part.totals.itemsSantim,
      vat: part.totals.vatSantim,
      deliveryFee: plan.feeSantim,
      total: part.totals.totalSantim,
      amountDue: amountDue(part),
      paid: part.paidSantim,
      method: plan.method,
      ...(plan.vehicleClass ? { vehicleClass: plan.vehicleClass } : {}),
      trips: plan.trips,
      deliveryIsEstimate: plan.isEstimate,
      windowStart: plan.windowStart.toISOString(),
      windowEnd: plan.windowEnd.toISOString(),
      paymentMethod: part.payment.method,
      plannedCash: part.payment.cashSantim,
      createdAt: part.createdAt.toISOString(),
      needsCustomerConfirmation: part.needsCustomerConfirmation,
      reviewed: part.reviewed,
      ...(part.status === 'PENDING_SUPPLIER' ? { respondBy: part.respondBy.toISOString() } : {}),
      ...(revision
        ? {
            revision: {
              items: revision.items.map((item) => ({
                offerId: String(item.offerId),
                qty: item.qtyMilli,
                unitPrice: item.unitPriceSantim,
              })),
              deliveryFee: revision.feeSantim,
              reason: revision.reason,
              answerBy: revision.answerBy.toISOString(),
            },
          }
        : {}),
      disputed: part.disputed,
      cancelRequested: Boolean(part.cancelRequest),
      dropArea: address?.subCity ?? address?.city ?? branch.address.city,
      ...(address && plan.method === 'DELIVERY' && (agreed || viewer !== 'shop') ? { dropOff: address } : {}),
      ...(typeof plan.distanceKm === 'number' ? { distanceKm: plan.distanceKm } : {}),
      ...(delivery ? { deliveryId: delivery.id } : {}),
      ...(deliveryCode ? { deliveryCode } : {}),
      ...(driverPhone ? { driverPhone } : {}),
      ...(accounts ? { paymentAccounts: accounts } : {}),
      history: part.history.map((entry) => ({
        ...(entry.from ? { from: entry.from } : {}),
        to: entry.to,
        role: entry.role,
        ...(entry.reason ? { reason: entry.reason } : {}),
        at: entry.at.toISOString(),
      })),
    };
  });
}

export async function orderViews(
  deps: Deps,
  orders: readonly OrderDocument[],
  viewer: 'customer' | 'staff',
): Promise<OrderView[]> {
  const parts = await SupplierOrder.find({ orderId: { $in: orders.map((order) => order._id) } }).sort({
    number: 1,
  });
  const views = await supplierOrderViews(deps, parts, viewer);
  const customers =
    viewer === 'staff' ? await User.find({ _id: { $in: orders.map((order) => order.customerId) } }) : [];
  return orders.map((order) => {
    const customer = customers.find((user) => user._id.equals(order.customerId));
    return {
      id: order.id,
      number: order.number,
      status: order.status,
      total: order.totalSantim,
      ...(order.address ? { address: plainAddress(order.address) } : {}),
      supplierOrders: views.filter((view) => view.orderId === order.id),
      createdAt: order.createdAt.toISOString(),
      ...(customer ? { customerName: customer.name, customerPhone: maskMobile(customer.phone) } : {}),
      ...(order.placedBy ? { assisted: true } : {}),
    };
  });
}

export async function orderView(
  deps: Deps,
  order: OrderDocument,
  viewer: 'customer' | 'staff',
): Promise<OrderView> {
  const [view] = await orderViews(deps, [order], viewer);
  if (!view) throw new Error('Order was not found');
  return view;
}
