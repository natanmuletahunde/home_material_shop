import {
  addisDay,
  type DashboardView,
  type OrderView,
  type Page as PageOf,
  type ReportView,
} from '@hm/shared';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useIsAdmin } from '../App';
import { useGet } from '../api';
import { ago, money, t, time, words } from '../format';
import { Badge, Loaded, Problem } from '../ui';
import { Bars, Circles, Icon, type IconName } from './dashboard-charts';
import { save, toCsv } from './ReportsPage';

const DAY_MS = 86_400_000;
const PERIODS = [
  { days: 1, label: 'Today', before: 'yesterday' },
  { days: 7, label: 'Last 7 days', before: 'the 7 days before' },
  { days: 30, label: 'Last 30 days', before: 'the 30 days before' },
] as const;
const WAITING: ReadonlyArray<[key: keyof DashboardView, title: string, to: string]> = [
  ['waitingApprovals', 'Shops and items to check', '/suppliers'],
  ['openComplaints', 'Open complaints', '/complaints'],
  ['unconfirmedPayments', 'Payments in doubt', '/payments'],
  ['overdueRefunds', 'Overdue refunds', '/refunds'],
  ['failedDeliveries', 'Failed deliveries', '/orders?status=DELIVERY_FAILED'],
  ['lateResponses', 'Orders without an answer', '/orders?status=EXPIRED'],
  ['stalePrices', 'Expired prices', '/reports?report=price-age'],
];

const dayBefore = (days: number) => addisDay(new Date(Date.now() - days * DAY_MS));
const sum = (report: ReportView | undefined, name: string) =>
  report?.rows.reduce((total, row) => total + Number(row[name] ?? 0), 0) ?? 0;

export function DashboardPage() {
  const isAdmin = useIsAdmin();
  const navigate = useNavigate();
  const [days, setDays] = useState<number>(7);
  const [search, setSearch] = useState('');
  const period = PERIODS.find((entry) => entry.days === days) ?? PERIODS[1];
  const range = { from: dayBefore(days - 1), to: dayBefore(0) };
  // Reports are for administrators. Support staff see the waiting work and the latest orders.
  const now = useGet<ReportView>('/admin/reports/orders', range, isAdmin);
  const earlier = useGet<ReportView>(
    '/admin/reports/orders',
    { from: dayBefore(days * 2 - 1), to: dayBefore(days) },
    isAdmin,
  );
  const shops = useGet<ReportView>('/admin/reports/acceptance', range, isAdmin);
  const waiting = useGet<DashboardView>('/admin/dashboard');

  return (
    <main className="p-6 grid gap-5 content-start bg-white">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Dashboard</h1>
          <p className="text-stone-600">A quick look at how the marketplace is doing.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void navigate(`/orders?q=${encodeURIComponent(search.trim())}`);
            }}
          >
            <input
              type="search"
              aria-label="Search orders"
              placeholder="Search orders"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="min-h-10 w-56 px-3 rounded-lg border border-stone-300"
            />
          </form>
          {isAdmin ? (
            <>
              <select
                aria-label="Period"
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
                className="min-h-10 px-3 rounded-lg border border-stone-300 bg-white"
              >
                {PERIODS.map((entry) => (
                  <option key={entry.days} value={entry.days}>
                    {entry.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!now.data?.rows.length}
                onClick={() => {
                  const rows = now.data?.rows ?? [];
                  save(`orders-${range.from}-${range.to}.csv`, toCsv(rows, Object.keys(rows[0] ?? {})));
                }}
                className="min-h-10 px-4 rounded-lg bg-brand text-white font-semibold flex items-center gap-2 cursor-pointer hover:bg-brand-dark disabled:opacity-50 disabled:cursor-default"
              >
                Export summary <Icon name="download" />
              </button>
            </>
          ) : null}
        </div>
      </header>

      {isAdmin ? (
        <Loaded query={now}>
          {(report) => (
            <Summary report={report} earlier={earlier.data} waiting={waiting.data} before={period.before} />
          )}
        </Loaded>
      ) : null}

      <Panel title="Needs attention" about="What waits for somebody right now">
        <Loaded query={waiting}>
          {(numbers) => (
            <ul className="flex flex-wrap gap-2">
              {WAITING.filter(([, , to]) => isAdmin || !to.startsWith('/reports')).map(([key, title, to]) => (
                <li key={key}>
                  <Link
                    to={to}
                    className={`flex items-center gap-2 rounded-lg border px-3 min-h-10 hover:bg-panel ${numbers[key] > 0 ? 'border-amber-400 bg-amber-50' : 'border-stone-200'}`}
                  >
                    <strong className={numbers[key] > 0 ? 'text-warn' : ''}>{numbers[key]}</strong>
                    <span>{title}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Loaded>
      </Panel>

      {isAdmin ? (
        <div className="grid gap-5 xl:grid-cols-[1.1fr_1fr]">
          <Panel title="Orders per shop" about={period.label}>
            <Loaded query={shops}>{({ rows }) => <ShopBars rows={rows} />}</Loaded>
          </Panel>
          <Panel title="How orders end" about={period.label} link={['/reports', 'View reports']}>
            <Loaded query={now}>{(report) => <Endings report={report} />}</Loaded>
          </Panel>
        </div>
      ) : null}

      <div className={`grid gap-5 ${isAdmin ? 'xl:grid-cols-[2fr_1fr]' : ''}`}>
        <RecentOrders />
        {isAdmin ? <Activity /> : null}
      </div>
    </main>
  );
}

function Panel({
  title,
  about,
  link,
  children,
}: {
  title: string;
  about?: string;
  link?: [to: string, text: string];
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-stone-200 p-5 grid gap-4 content-start shadow-xs min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
          {about ? <p className="text-sm text-stone-600">{about}</p> : null}
        </div>
        {link ? (
          <Link to={link[0]} className="text-sm font-semibold whitespace-nowrap hover:underline">
            {link[1]} →
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

function Summary({
  report,
  earlier,
  waiting,
  before,
}: {
  report: ReportView;
  earlier: ReportView | undefined;
  waiting: DashboardView | undefined;
  before: string;
}) {
  const orders = sum(report, 'orders');
  const value = sum(report, 'valueSantim');
  const completed = sum(report, 'completed');
  const ordersBefore = sum(earlier, 'orders');
  const share = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);
  const rate = share(completed, orders);
  const open = waiting ? Object.values(waiting).reduce((total, count) => total + count, 0) : undefined;
  /** Without orders in the earlier period, there is nothing to compare with. */
  const change = (difference: number, unit: string) =>
    ordersBefore > 0 ? { difference, unit, before } : undefined;
  const growth = (current: number, past: number) => (past > 0 ? ((current - past) / past) * 100 : 0);
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Stat
        icon="cart"
        title="Orders"
        value={String(orders)}
        change={change(growth(orders, ordersBefore), '%')}
        note={`${sum(report, 'assisted')} placed by phone`}
      />
      <Stat
        icon="money"
        title="Value of orders"
        value={money(value)}
        change={change(growth(value, sum(earlier, 'valueSantim')), '%')}
        note={orders > 0 ? `${money(Math.round(value / orders))} on average` : 'No orders yet'}
      />
      <Stat
        icon="check"
        title="Completed"
        value={`${rate.toFixed(0)}%`}
        change={change(rate - share(sum(earlier, 'completed'), ordersBefore), ' points')}
        note={`${completed} of ${orders} orders delivered and paid`}
      />
      <Stat
        icon="bell"
        title="Needs attention"
        value={open === undefined ? '–' : String(open)}
        note={open ? 'Open work, listed below' : 'Nothing is waiting'}
      />
    </div>
  );
}

function Stat({
  icon,
  title,
  value,
  change,
  note,
}: {
  icon: IconName;
  title: string;
  value: string;
  change?: { difference: number; unit: string; before: string } | undefined;
  note: string;
}) {
  const rounded = Math.round((change?.difference ?? 0) * 10) / 10;
  const tone = rounded > 0 ? 'text-green-800' : rounded < 0 ? 'text-danger' : 'text-stone-600';
  const arrow = rounded > 0 ? '↗ +' : rounded < 0 ? '↘ ' : '– ';
  return (
    <section
      aria-label={title}
      className="relative overflow-hidden rounded-xl border border-stone-200 p-4 grid gap-2 content-start shadow-xs"
    >
      <h2 className="flex items-center gap-2 text-stone-700">
        <Icon name={icon} /> {title}
      </h2>
      <p className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-semibold">{value}</span>
        {change ? (
          <span className={`text-sm font-semibold ${tone}`} title={`Compared with ${change.before}`}>
            {arrow}
            {rounded}
            {change.unit}
          </span>
        ) : null}
      </p>
      <p className="text-sm text-stone-600 pb-3">{note}</p>
      <span
        aria-hidden
        className="absolute right-0 bottom-0 h-3 w-28 bg-linear-to-l from-brand to-transparent [clip-path:polygon(0_100%,100%_0,100%_100%)]"
      />
    </section>
  );
}

const MOST_BARS = 6;
function ShopBars({ rows }: { rows: ReportView['rows'] }) {
  const bars = rows
    .map((row) => ({ name: String(row.supplier), value: Number(row.orders ?? 0) }))
    .sort((a, b) => b.value - a.value);
  const [first, second] = bars;
  if (!first) return <p className="text-stone-600">No orders in this period.</p>;
  const total = bars.reduce((all, { value }) => all + value, 0);
  const leads = first.value > (second?.value ?? 0);
  return (
    <>
      <Bars bars={bars.slice(0, MOST_BARS)} label="Orders" />
      <p className="text-sm text-stone-600 text-center">
        {leads
          ? `${first.name} received the most orders: ${first.value} of ${total}.`
          : `${total} orders in total.`}
        {bars.length > MOST_BARS ? ` ${bars.length - MOST_BARS} more shops are in the reports.` : ''}
      </p>
    </>
  );
}

function Endings({ report }: { report: ReportView }) {
  const orders = sum(report, 'orders');
  if (orders === 0) return <p className="text-stone-600">No orders in this period.</p>;
  const completed = sum(report, 'completed');
  const cancelled = sum(report, 'cancelled');
  return (
    <Circles
      total={orders}
      parts={[
        { name: 'Completed', value: completed, color: '#0f6b4f' },
        { name: 'Still open', value: orders - completed - cancelled, color: '#78716c' },
        { name: 'Cancelled', value: cancelled, color: '#c4beb9' },
      ]}
    />
  );
}

function RecentOrders() {
  const orders = useGet<PageOf<OrderView>>('/admin/orders', { limit: 6 });
  return (
    <Panel title="Recent orders" link={['/orders', 'View all']}>
      <Loaded query={orders}>
        {({ items }) =>
          items.length === 0 ? (
            <p className="text-stone-600">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="text-sm text-stone-600">
                  <tr>
                    {['Order', 'Customer', 'Shop', 'Status', 'Total', 'Ordered'].map((name) => (
                      <th key={name} scope="col" className="py-2 pr-3 font-medium">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {items.map(({ supplierOrders, ...order }) => {
                    const [part] = supplierOrders;
                    const one = supplierOrders.length === 1 && part;
                    return (
                      <tr key={order.id} className="border-t border-stone-200">
                        <td className="py-3 pr-3">
                          <Link
                            to={`/orders/${order.id}`}
                            className="font-semibold whitespace-nowrap hover:underline"
                          >
                            {order.number}
                          </Link>
                        </td>
                        <td className="py-3 pr-3">{order.customerName}</td>
                        <td className="py-3 pr-3">
                          {one ? part.supplierName : `${supplierOrders.length} shops`}
                        </td>
                        <td className="py-3 pr-3">
                          {one ? (
                            <Badge code={part.status} text={t(`order.status.${part.status}`)} />
                          ) : (
                            <Badge code={order.status} text={words(order.status)} />
                          )}
                        </td>
                        <td className="py-3 pr-3 whitespace-nowrap">{money(order.total)}</td>
                        <td className="py-3 whitespace-nowrap" title={time(order.createdAt)}>
                          {ago(order.createdAt)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        }
      </Loaded>
    </Panel>
  );
}

interface Entry {
  id: string;
  role: string;
  action: string;
  targetType: string;
  at: string;
}
const ICONS: Record<string, IconName> = {
  supplier: 'shop',
  user: 'person',
  payment: 'money',
  refund: 'money',
};
function Activity() {
  const log = useGet<PageOf<Entry>>('/admin/audit-logs', { limit: 7 });
  return (
    <Panel title="Activity" link={['/audit', 'View all']}>
      <Problem error={log.error} />
      <ul className="grid gap-3">
        {log.data?.items.map((entry) => (
          <li key={entry.id} className="flex items-start gap-3">
            <span className="rounded-lg bg-panel p-2 text-brand">
              <Icon name={ICONS[entry.targetType.toLowerCase()] ?? 'edit'} />
            </span>
            <span className="grow">
              {words(entry.action)}
              <span className="block text-sm text-stone-600">by {words(entry.role).toLowerCase()}</span>
            </span>
            <time
              dateTime={entry.at}
              title={time(entry.at)}
              className="text-sm text-stone-600 whitespace-nowrap"
            >
              {ago(entry.at)}
            </time>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
