import {
  PAYMENT_STATUSES,
  type PaymentStatus,
  type PaymentView,
  REFUND_STATUSES,
  type RefundStatus,
  type RefundView,
} from '@hm/shared';
import { useState } from 'react';
import { useIsAdmin } from '../App';
import { call, useAction, useList } from '../api';
import { day, money, t, time, words } from '../format';
import { AskReason, Badge, Check, List, OutLink, Page, Problem, Row, Select, TextLink } from '../ui';

export function PaymentsPage() {
  const [status, setStatus] = useState<PaymentStatus | ''>('');
  const [flagged, setFlagged] = useState(false);
  const isAdmin = useIsAdmin();
  const payments = useList<PaymentView>('/admin/payments', {
    status,
    flag: flagged ? 'OVER_CASH_LIMIT' : undefined,
  });
  return (
    <Page
      title="Payments"
      about="Customers pay the shops directly. This is a record, no money passes through here."
    >
      <Row>
        <Select
          label="Status"
          value={status}
          none="All"
          options={PAYMENT_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
        <Check label="Above the cash limit" checked={flagged} onChange={setFlagged} />
      </Row>
      <List
        query={payments}
        columns={[
          { title: 'Amount', cell: ({ payment }) => money(payment.amount) },
          { title: 'How', cell: ({ payment }) => `${t(`pay.${payment.method}`)} ${payment.reference ?? ''}` },
          { title: 'Recorded', cell: ({ recordedAt }) => time(recordedAt) },
          {
            title: 'Status',
            cell: ({ status: code, flags }) => (
              <Row>
                <Badge code={code} text={words(code)} />
                {flags.length > 0 ? <Badge code="WAITING" text="Above the cash limit" /> : null}
              </Row>
            ),
          },
          {
            title: 'Order',
            cell: ({ supplierOrderId }) => <TextLink to={`/parts/${supplierOrderId}`}>Open</TextLink>,
          },
          {
            title: 'Decision',
            cell: (payment) =>
              isAdmin && (payment.status === 'DISPUTED' || payment.status === 'RECORDED') ? (
                <DecidePayment id={payment.id} />
              ) : null,
          },
        ]}
      />
    </Page>
  );
}

function DecidePayment({ id }: { id: string }) {
  const decide = useAction((body: { decision: 'CONFIRM' | 'VOID'; reason: string }) =>
    call('POST', `/admin/payments/${id}/decision`, body),
  );
  return (
    <Row>
      <AskReason
        label="It was paid"
        question="How do you know?"
        busy={decide.isPending}
        onSend={(reason) => decide.mutate({ decision: 'CONFIRM', reason })}
      />
      <AskReason
        label="It was not paid"
        kind="danger"
        question="How do you know?"
        busy={decide.isPending}
        onSend={(reason) => decide.mutate({ decision: 'VOID', reason })}
      />
      <Problem error={decide.error} />
    </Row>
  );
}

export function RefundsPage() {
  const [status, setStatus] = useState<RefundStatus | ''>('');
  const isAdmin = useIsAdmin();
  const refunds = useList<RefundView>('/admin/refunds', { status });
  return (
    <Page
      title="Refunds"
      about="The shop pays the customer back. An overdue refund stops new orders for that shop."
    >
      <Row>
        <Select
          label="Status"
          value={status}
          none="All"
          options={REFUND_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
      </Row>
      <List
        query={refunds}
        columns={[
          { title: 'Amount', cell: ({ refund }) => money(refund.amount) },
          { title: 'Reason', cell: ({ refund }) => refund.reason },
          {
            title: 'Order',
            cell: ({ supplierOrderId, orderNumber }) => (
              <TextLink to={`/parts/${supplierOrderId}`}>{orderNumber}</TextLink>
            ),
          },
          { title: 'Status', cell: ({ status: code }) => <Badge code={code} text={words(code)} /> },
          { title: 'Due', cell: ({ dueAt }) => (dueAt ? day(dueAt) : '') },
          {
            title: 'Proof',
            cell: ({ reference, proofUrl }) => (
              <>
                {reference} {proofUrl ? <OutLink href={proofUrl}>Photo</OutLink> : null}
              </>
            ),
          },
          {
            title: 'Decision',
            cell: ({ id, status: code }) =>
              isAdmin && code === 'REQUESTED' ? <DecideRefund id={id} /> : null,
          },
        ]}
      />
    </Page>
  );
}

function DecideRefund({ id }: { id: string }) {
  const decide = useAction((body: { approve: boolean; reason: string }) =>
    call('POST', `/admin/refunds/${id}/decision`, body),
  );
  return (
    <Row>
      <AskReason
        label="Approve"
        busy={decide.isPending}
        onSend={(reason) => decide.mutate({ approve: true, reason })}
      />
      <AskReason
        label="Decline"
        kind="danger"
        busy={decide.isPending}
        onSend={(reason) => decide.mutate({ approve: false, reason })}
      />
      <Problem error={decide.error} />
    </Row>
  );
}
