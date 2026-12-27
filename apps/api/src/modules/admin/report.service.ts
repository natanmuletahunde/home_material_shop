import { addisDay, lineTotalSantim, type ReportName, type ReportView } from '@hm/shared';
import { invalidField } from '../../platform/errors';
import type { Deps } from '../../platform/http';
import { Complaint } from '../complaints/complaint.model';
import { Delivery } from '../deliveries/delivery.model';
import { Offer } from '../offers/offer.models';
import { Order, SupplierOrder } from '../orders/order.models';
import { Refund } from '../payments/payment.models';
import { Supplier, SupplierLocation } from '../suppliers/supplier.models';

const DAY = 86_400_000;
const LONGEST_DAYS = 366;

export interface Period {
  from?: string | undefined;
  to?: string | undefined;
}
type Row = Record<string, string | number>;

/** Whole days in Addis Ababa. Without dates, the last 30 days. */
function readPeriod(deps: Deps, { from, to }: Period) {
  const lastDay = to ?? addisDay(deps.now());
  const start = (day: string) => new Date(`${day}T00:00:00+03:00`);
  const firstDay = from ?? addisDay(new Date(start(lastDay).getTime() - 29 * DAY));
  const range = { $gte: start(firstDay), $lt: new Date(start(lastDay).getTime() + DAY) };
  const days = (range.$lt.getTime() - range.$gte.getTime()) / DAY;
  if (days < 1 || days > LONGEST_DAYS) throw invalidField('from', 'must be at most one year before "to"');
  return { from: firstDay, to: lastDay, range };
}

/** Collects numbers for each key, in the sequence in which the keys appear. */
class Table {
  private readonly rows = new Map<string, Row>();
  constructor(private readonly empty: Row) {}

  add(key: string, label: Row, values: Record<string, number>): void {
    const row = this.rows.get(key) ?? { ...label, ...this.empty };
    for (const [name, value] of Object.entries(values)) row[name] = Number(row[name] ?? 0) + value;
    this.rows.set(key, row);
  }
  list = (): Row[] => [...this.rows.values()];
}

const when = (condition: boolean) => (condition ? 1 : 0);

async function supplierNames(ids: unknown[]): Promise<Map<string, string>> {
  const suppliers = await Supplier.find({ _id: { $in: ids } }).select('tradeName');
  return new Map(suppliers.map((supplier) => [String(supplier._id), supplier.tradeName]));
}

async function ordersReport(range: object): Promise<Row[]> {
  const table = new Table({ orders: 0, completed: 0, cancelled: 0, assisted: 0, valueSantim: 0 });
  for (const order of await Order.find({ createdAt: range }).sort({ _id: 1 }).lean()) {
    const day = addisDay(order.createdAt);
    table.add(
      day,
      { day },
      {
        orders: 1,
        completed: when(order.status === 'COMPLETED'),
        cancelled: when(order.status === 'CANCELLED'),
        assisted: when(Boolean(order.placedBy)),
        valueSantim: order.totalSantim,
      },
    );
  }
  return table.list();
}

/** How reliably and how fast each shop answers. */
async function acceptanceReport(range: object): Promise<Row[]> {
  const table = new Table({ orders: 0, accepted: 0, revised: 0, rejected: 0, missed: 0, cancelled: 0 });
  const answers = new Map<string, number[]>();
  for (const part of await SupplierOrder.find({ createdAt: range }).sort({ supplierName: 1 }).lean()) {
    const key = String(part.supplierId);
    const first = part.history.find((entry) => entry.from === 'PENDING_SUPPLIER');
    table.add(
      key,
      { supplier: part.supplierName },
      {
        orders: 1,
        accepted: when(part.history.some((entry) => entry.to === 'ACCEPTED')),
        revised: when(first?.to === 'REVISED'),
        rejected: when(first?.to === 'REJECTED'),
        missed: when(first?.to === 'EXPIRED'),
        cancelled: when(part.status === 'CANCELLED'),
      },
    );
    if (first && ['ACCEPTED', 'REVISED', 'REJECTED'].includes(first.to)) {
      const minutes = (first.at.getTime() - part.createdAt.getTime()) / 60_000;
      answers.set(part.supplierName, [...(answers.get(part.supplierName) ?? []), minutes]);
    }
  }
  return table.list().map((row) => {
    const times = answers.get(String(row.supplier)) ?? [];
    const average = times.reduce((sum, time) => sum + time, 0) / Math.max(1, times.length);
    return { ...row, averageAnswerMinutes: Math.max(0, Math.round(average)) };
  });
}

async function deliveryReport(range: object): Promise<Row[]> {
  const deliveries = await Delivery.find({ createdAt: range }).lean();
  const names = await supplierNames(deliveries.map((delivery) => delivery.supplierId));
  const parts = await SupplierOrder.find({
    _id: { $in: deliveries.map((delivery) => delivery.supplierOrderId) },
  }).lean();
  const table = new Table({ deliveries: 0, delivered: 0, inTime: 0, failed: 0, withoutCode: 0 });
  for (const delivery of deliveries) {
    const key = String(delivery.supplierId);
    const part = parts.find((item) => item._id.equals(delivery.supplierOrderId));
    const delivered = delivery.status === 'DELIVERED';
    const inTime = delivered && part?.deliveredAt && part.deliveredAt <= part.delivery.windowEnd;
    table.add(
      key,
      { supplier: names.get(key) ?? '-' },
      {
        deliveries: 1,
        delivered: when(delivered),
        inTime: when(Boolean(inTime)),
        failed: when(delivery.status === 'FAILED'),
        withoutCode: when(delivered && (delivery.proof?.type !== 'CODE' || delivery.proof.wrongCode)),
      },
    );
  }
  return table.list();
}

/** The current state, whatever the period. Old prices are the main reason for lost orders. */
async function priceAgeReport(deps: Deps): Promise<Row[]> {
  const now = deps.now();
  const offers = await Offer.find({ active: true, hiddenByAdmin: false }).lean();
  const names = await supplierNames(offers.map((offer) => offer.supplierId));
  const table = new Table({ offers: 0, current: 0, expired: 0 });
  const oldest = new Map<string, number>();
  for (const offer of offers) {
    const supplier = names.get(String(offer.supplierId)) ?? '-';
    const isCurrent = offer.priceValidUntil > now;
    table.add(supplier, { supplier }, { offers: 1, current: when(isCurrent), expired: when(!isCurrent) });
    const hours = Math.floor((now.getTime() - offer.priceConfirmedAt.getTime()) / 3_600_000);
    oldest.set(supplier, Math.max(hours, oldest.get(supplier) ?? 0));
  }
  return table.list().map((row) => ({ ...row, oldestPriceHours: oldest.get(String(row.supplier)) ?? 0 }));
}

async function complaintReport(range: object): Promise<Row[]> {
  const table = new Table({ complaints: 0, open: 0, upheld: 0, warnings: 0, refunds: 0, refundSantim: 0 });
  for (const complaint of await Complaint.find({ createdAt: range }).sort({ supplierName: 1 }).lean()) {
    const outcome = complaint.decision?.outcome;
    table.add(
      String(complaint.supplierId),
      { supplier: complaint.supplierName },
      {
        complaints: 1,
        open: when(!outcome),
        upheld: when(Boolean(outcome) && outcome !== 'NO_ACTION'),
        warnings: when(outcome === 'WARNING'),
      },
    );
  }
  const refunds = await Refund.find({
    createdAt: range,
    status: { $in: ['APPROVED', 'PAID', 'CONFIRMED'] },
  }).lean();
  const names = await supplierNames(refunds.map((refund) => refund.supplierId));
  for (const refund of refunds) {
    const key = String(refund.supplierId);
    table.add(key, { supplier: names.get(key) ?? '-' }, { refunds: 1, refundSantim: refund.amountSantim });
  }
  return table.list();
}

export async function adminReport(deps: Deps, name: ReportName, period: Period): Promise<ReportView> {
  const { from, to, range } = readPeriod(deps, period);
  const reports: Record<ReportName, () => Promise<Row[]>> = {
    orders: () => ordersReport(range),
    acceptance: () => acceptanceReport(range),
    delivery: () => deliveryReport(range),
    'price-age': () => priceAgeReport(deps),
    complaints: () => complaintReport(range),
  };
  return { from, to, rows: await reports[name]() };
}

/** What a shop really delivered, for its owner. */
export async function salesReport(
  deps: Deps,
  supplierId: string,
  { groupBy, ...period }: Period & { groupBy: 'DAY' | 'PRODUCT' | 'LOCATION' },
): Promise<ReportView> {
  const { from, to, range } = readPeriod(deps, period);
  const parts = await SupplierOrder.find({
    supplierId,
    status: { $in: ['DELIVERED', 'COMPLETED'] },
    deliveredAt: range,
  })
    .sort({ deliveredAt: 1 })
    .lean();
  const branches = await SupplierLocation.find({ supplierId }).select('name').lean();
  const table = new Table(groupBy === 'PRODUCT' ? { qty: 0, salesSantim: 0 } : { orders: 0, salesSantim: 0 });
  for (const part of parts) {
    const sold = part.items.map((item) => {
      const qty = item.deliveredQtyMilli ?? item.qtyMilli;
      return { item, qty, amount: lineTotalSantim(item.unitPriceSantim, qty) };
    });
    if (groupBy === 'PRODUCT') {
      for (const { item, qty, amount } of sold) {
        const label = { product: item.name.en, productAm: item.name.am, unit: item.unit };
        table.add(`${String(item.productId)}:${item.unit}`, label, { qty, salesSantim: amount });
      }
      continue;
    }
    const day = addisDay(part.deliveredAt ?? part.updatedAt);
    const branch = branches.find((item) => item._id.equals(part.locationId));
    const label: Row = groupBy === 'DAY' ? { day } : { location: branch?.name ?? '-' };
    const salesSantim = sold.reduce((sum, { amount }) => sum + amount, 0);
    table.add(groupBy === 'DAY' ? day : String(part.locationId), label, { orders: 1, salesSantim });
  }
  return { from, to, rows: table.list() };
}
