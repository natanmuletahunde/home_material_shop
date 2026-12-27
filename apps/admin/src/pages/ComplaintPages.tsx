import {
  COMPLAINT_STATUSES,
  type ComplaintStatus,
  type ComplaintView,
  OUTCOMES,
  type Outcome,
  type PaymentView,
  parseBirr,
} from '@hm/shared';
import { useState } from 'react';
import { useParams } from 'react-router';
import { call, useAction, useGet, useList } from '../api';
import { money, t, time, words } from '../format';
import {
  Badge,
  Button,
  Card,
  Facts,
  Field,
  List,
  Loaded,
  Page,
  Photos,
  Problem,
  Row,
  Select,
  TextArea,
  TextLink,
} from '../ui';

export function ComplaintsPage() {
  const [status, setStatus] = useState<ComplaintStatus | ''>('');
  const complaints = useList<ComplaintView>('/complaints', { status });
  return (
    <Page title="Complaints">
      <Row>
        <Select
          label="Status"
          value={status}
          none="All"
          options={COMPLAINT_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
      </Row>
      <List
        query={complaints}
        columns={[
          {
            title: 'Problem',
            cell: ({ id, complaint }) => (
              <TextLink to={`/complaints/${id}`}>{t(`complaint.${complaint.type}`)}</TextLink>
            ),
          },
          { title: 'Shop', cell: ({ supplierName }) => supplierName },
          { title: 'Order', cell: ({ orderNumber }) => orderNumber },
          { title: 'Since', cell: ({ createdAt }) => time(createdAt) },
          { title: 'Shop answers until', cell: ({ answerBy }) => (answerBy ? time(answerBy) : '') },
          { title: 'Status', cell: ({ status: code }) => <Badge code={code} text={words(code)} /> },
        ]}
      />
    </Page>
  );
}

export function ComplaintPage() {
  const { id = '' } = useParams();
  const query = useGet<ComplaintView>(`/complaints/${id}`);
  return (
    <Page title="Complaint">
      <Loaded query={query}>
        {(view) => (
          <>
            <Card>
              <Facts
                items={[
                  ['Problem', t(`complaint.${view.complaint.type}`)],
                  ['Shop', view.supplierName],
                  [
                    'Order',
                    <TextLink key="order" to={`/parts/${view.complaint.supplierOrderId}`}>
                      {view.orderNumber}
                    </TextLink>,
                  ],
                  ['Status', <Badge key="status" code={view.status} text={words(view.status)} />],
                  ['Decision', view.decision ? t(`complaint.end.${view.decision}`) : null],
                  ['Reason', view.outcome],
                ]}
              />
            </Card>
            <Card title="Conversation">
              {view.messages.map((message) => (
                <article
                  key={message.at + message.text}
                  className="border-l-4 border-stone-300 pl-3 grid gap-1"
                >
                  <p className="text-sm text-stone-600">
                    {words(message.role)}, {time(message.at)}
                  </p>
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  <Photos urls={message.photoUrls} label="Photo" />
                </article>
              ))}
              {view.status === 'RESOLVED' ? null : <Answer id={id} />}
            </Card>
            {view.status === 'RESOLVED' ? null : <Decide view={view} />}
          </>
        )}
      </Loaded>
    </Page>
  );
}

function Answer({ id }: { id: string }) {
  const [text, setText] = useState('');
  const send = useAction(
    () => call('POST', `/complaints/${id}/messages`, { text: text.trim() }),
    () => setText(''),
  );
  return (
    <>
      <TextArea label="Message to both sides" value={text} onChange={setText} />
      <Problem error={send.error} />
      <div>
        <Button kind="plain" disabled={!text.trim()} busy={send.isPending} onClick={() => send.mutate()}>
          Send
        </Button>
      </div>
    </>
  );
}

function Decide({ view }: { view: ComplaintView }) {
  const [outcome, setOutcome] = useState<Outcome | ''>('');
  const [reason, setReason] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [amount, setAmount] = useState('');
  const refund = outcome === 'FULL_REFUND' || outcome === 'PARTIAL_REFUND';
  const payments = useGet<PaymentView[]>(
    `/supplier-orders/${view.complaint.supplierOrderId}/payments`,
    {},
    refund,
  );
  const confirmed = payments.data?.filter(({ status }) => status === 'CONFIRMED') ?? [];
  const santim = parseBirr(amount);
  const decide = useAction(() =>
    call('POST', `/complaints/${view.id}/decision`, {
      outcome,
      reason: reason.trim(),
      ...(refund ? { refundPaymentId: paymentId } : {}),
      ...(outcome === 'PARTIAL_REFUND' ? { refundAmount: santim } : {}),
    }),
  );
  const complete =
    outcome &&
    reason.trim().length >= 5 &&
    (!refund || paymentId) &&
    (outcome !== 'PARTIAL_REFUND' || santim);
  return (
    <Card title="Decision">
      <Select
        label="What happens"
        value={outcome}
        none="Choose"
        options={OUTCOMES.map((value) => ({ value, label: t(`complaint.end.${value}`) }))}
        onChange={setOutcome}
      />
      {refund ? (
        <Select
          label="Which payment is paid back"
          value={paymentId}
          none={confirmed.length > 0 ? 'Choose' : 'There is no confirmed payment'}
          options={confirmed.map(({ id, payment }) => ({
            value: id,
            label: `${money(payment.amount)}, ${t(`pay.${payment.method}`)}`,
          }))}
          onChange={setPaymentId}
        />
      ) : null}
      {outcome === 'PARTIAL_REFUND' ? (
        <Field label="Amount to pay back (birr)" inputMode="decimal" value={amount} onChange={setAmount} />
      ) : null}
      <TextArea label="Reason, visible to both sides" value={reason} onChange={setReason} />
      <Problem error={decide.error} />
      <div>
        <Button disabled={!complete} busy={decide.isPending} onClick={() => decide.mutate()}>
          Decide
        </Button>
      </div>
    </Card>
  );
}
