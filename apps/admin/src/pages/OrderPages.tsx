import {
  ORDER_STATUSES,
  type OrderView,
  type PaymentView,
  parseBirr,
  SUPPLIER_ORDER_STATUSES,
  type SupplierOrderView,
} from '@hm/shared';
import { useState } from 'react';
import { Navigate, useParams, useSearchParams } from 'react-router';
import { useIsAdmin } from '../App';
import { call, useAction, useGet, useList } from '../api';
import { itemText, mapLink, money, span, t, time, words } from '../format';
import {
  AskReason,
  Badge,
  Card,
  Facts,
  Field,
  List,
  Loaded,
  OutLink,
  Page,
  Problem,
  Row,
  Select,
  Table,
  TextLink,
} from '../ui';

const FILTERS = [
  ...new Set([...ORDER_STATUSES, ...SUPPLIER_ORDER_STATUSES, 'DISPUTED', 'SUSPENDED_SUPPLIER']),
];
const partBadge = ({ status }: SupplierOrderView) => (
  <Badge code={status} text={t(`order.status.${status}`)} />
);

export function OrdersPage() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const status = params.get('status') ?? '';
  const orders = useList<OrderView>('/admin/orders', { status, q: q.trim(), from, to });
  return (
    <Page title="Orders">
      <Row>
        <Field label="Search" hint="Order number or phone" value={q} onChange={setQ} />
        <Select
          label="Status"
          value={status}
          none="All"
          options={FILTERS.map((value) => ({ value, label: words(value) }))}
          onChange={(value) => setParams(value ? { status: value } : {})}
        />
        <Field label="From" type="date" value={from} onChange={setFrom} />
        <Field label="To" type="date" value={to} onChange={setTo} />
      </Row>
      <List
        query={orders}
        columns={[
          { title: 'Order', cell: ({ id, number }) => <TextLink to={`/orders/${id}`}>{number}</TextLink> },
          { title: 'Ordered', cell: ({ createdAt }) => time(createdAt) },
          {
            title: 'Customer',
            cell: ({ customerName, customerPhone }) => `${customerName ?? ''} ${customerPhone ?? ''}`,
          },
          {
            title: 'Shops',
            cell: ({ supplierOrders }) => (
              <div className="grid gap-1">
                {supplierOrders.map((part) => (
                  <span key={part.id}>
                    {part.supplierName} {partBadge(part)}
                  </span>
                ))}
              </div>
            ),
          },
          { title: 'Total', cell: ({ total }) => money(total) },
        ]}
      />
    </Page>
  );
}

/** Payments, refunds and complaints know the part of one shop. This page finds the whole order. */
export function PartPage() {
  const { id = '' } = useParams();
  const part = useGet<SupplierOrderView>(`/supplier-orders/${id}`);
  return <Loaded query={part}>{({ orderId }) => <Navigate replace to={`/orders/${orderId}`} />}</Loaded>;
}

export function OrderPage() {
  const { id = '' } = useParams();
  const order = useGet<OrderView>(`/orders/${id}`);
  return (
    <Page title={order.data ? `Order ${order.data.number}` : 'Order'}>
      <Loaded query={order}>
        {({ address, supplierOrders, ...view }) => (
          <>
            <Card>
              <Facts
                items={[
                  // With one shop, the status of its part below says it more exactly.
                  ['Status', supplierOrders.length > 1 ? words(view.status) : null],
                  ['Ordered', `${time(view.createdAt)}${view.assisted ? ', by phone' : ''}`],
                  ['Customer', `${view.customerName ?? ''} ${view.customerPhone ?? ''}`],
                  ['Total', money(view.total)],
                  [
                    'Deliver to',
                    address ? (
                      <>
                        {[address.landmark, address.subCity, address.city, address.phone]
                          .filter(Boolean)
                          .join(', ')}{' '}
                        <OutLink href={mapLink(address.pin)}>Map</OutLink>
                      </>
                    ) : null,
                  ],
                ]}
              />
            </Card>
            {supplierOrders.map((part) => (
              <Part key={part.id} part={part} />
            ))}
          </>
        )}
      </Loaded>
    </Page>
  );
}

const CANCELLABLE = ['PENDING_SUPPLIER', 'REVISED', 'ACCEPTED', 'PREPARING', 'READY', 'DELIVERY_FAILED'];

function Part({ part }: { part: SupplierOrderView }) {
  const isAdmin = useIsAdmin();
  const cancel = useAction((reason: string) =>
    call('POST', `/supplier-orders/${part.id}/cancel`, { version: part.version, reason }),
  );
  const answer = useAction((body: { approve: boolean; reason: string }) =>
    call('POST', `/supplier-orders/${part.id}/cancel-answer`, body),
  );
  return (
    <Card title={`${part.supplierName}, ${part.number}`}>
      <Row>
        {partBadge(part)}
        {part.disputed ? <Badge code="DISPUTED" text="Open complaint" /> : null}
        {part.cancelRequested ? <Badge code="WAITING" text="Customer wants to cancel" /> : null}
      </Row>
      <div className="grid gap-5 lg:grid-cols-2">
        <Facts
          items={[
            [t(`method.${part.method}`), span(part.windowStart, part.windowEnd)],
            ['Answer until', part.respondBy ? time(part.respondBy) : null],
            [
              'Goods',
              part.items.map((item) => (
                <div key={item.offerId}>{`${itemText(item)}, ${money(item.lineTotal)}`}</div>
              )),
            ],
            ['Delivery fee', money(part.deliveryFee)],
            ['Total', money(part.total)],
            ['To pay', money(part.amountDue)],
            ['Confirmed payments', money(part.paid)],
            ['Wants to pay by', t(`pay.${part.paymentMethod}`)],
          ]}
        />
        <ol className="grid gap-1 content-start">
          {part.history.map((entry) => (
            <li key={entry.at + entry.to}>
              <strong>{t(`order.status.${entry.to}`)}</strong> {time(entry.at)}, {words(entry.role)}
              {entry.reason ? `: ${entry.reason}` : ''}
            </li>
          ))}
        </ol>
      </div>
      <Payments partId={part.id} />
      {isAdmin ? (
        <Row>
          {part.cancelRequested ? (
            <>
              <AskReason
                label="Agree to cancel"
                kind="danger"
                busy={answer.isPending}
                onSend={(reason) => answer.mutate({ approve: true, reason })}
              />
              <AskReason
                label="Do not cancel"
                busy={answer.isPending}
                onSend={(reason) => answer.mutate({ approve: false, reason })}
              />
            </>
          ) : CANCELLABLE.includes(part.status) ? (
            <AskReason
              label="Cancel this part"
              kind="danger"
              question="Reason, visible to the customer and the shop"
              busy={cancel.isPending}
              onSend={(reason) => cancel.mutate(reason)}
            />
          ) : null}
        </Row>
      ) : null}
      <Problem error={cancel.error ?? answer.error} />
    </Card>
  );
}

function Payments({ partId }: { partId: string }) {
  const payments = useGet<PaymentView[]>(`/supplier-orders/${partId}/payments`);
  if (!payments.data?.length) return payments.error ? <Problem error={payments.error} /> : null;
  return (
    <Table
      rows={payments.data}
      rowKey={({ id }) => id}
      columns={[
        { title: 'Payment', cell: ({ payment }) => money(payment.amount) },
        { title: 'How', cell: ({ payment }) => `${t(`pay.${payment.method}`)} ${payment.reference ?? ''}` },
        { title: 'Recorded', cell: ({ recordedAt }) => time(recordedAt) },
        { title: 'Status', cell: ({ status }) => <Badge code={status} text={words(status)} /> },
        {
          title: 'Refund',
          cell: (payment) => (payment.status === 'CONFIRMED' ? <AskRefund payment={payment} /> : null),
        },
      ]}
    />
  );
}

function AskRefund({ payment }: { payment: PaymentView }) {
  const [amount, setAmount] = useState(String(payment.payment.amount / 100));
  // The same key when the button is pressed again, so that one refund is created.
  const [key] = useState(() => crypto.randomUUID());
  const santim = parseBirr(amount);
  const create = useAction((reason: string) =>
    call('POST', '/admin/refunds', { paymentId: payment.id, amount: santim, reason }, key),
  );
  if (create.isSuccess) return <TextLink to="/refunds">Created</TextLink>;
  return (
    <>
      <AskReason label="Refund" busy={create.isPending} onSend={(reason) => santim && create.mutate(reason)}>
        <Field label="Amount (birr)" inputMode="decimal" value={amount} onChange={setAmount} />
      </AskReason>
      <Problem error={create.error} />
    </>
  );
}
