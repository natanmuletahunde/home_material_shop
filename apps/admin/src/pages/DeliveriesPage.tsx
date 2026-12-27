import { DELIVERY_STATUSES, type DeliveryStatus, type DeliveryView, type FailReason } from '@hm/shared';
import { useState } from 'react';
import { useList } from '../api';
import { span, t, words } from '../format';
import { Badge, List, Page, Photos, Row, Select, TextLink } from '../ui';

export function DeliveriesPage() {
  const [status, setStatus] = useState<DeliveryStatus | ''>('');
  const deliveries = useList<DeliveryView>('/admin/deliveries', { status });
  return (
    <Page title="Deliveries">
      <Row>
        <Select
          label="Status"
          value={status}
          none="All"
          options={DELIVERY_STATUSES.map((value) => ({ value, label: words(value) }))}
          onChange={setStatus}
        />
      </Row>
      <List
        query={deliveries}
        columns={[
          {
            title: 'Order',
            cell: ({ supplierOrderId, orderNumber }) => (
              <TextLink to={`/parts/${supplierOrderId}`}>{orderNumber}</TextLink>
            ),
          },
          {
            title: 'Status',
            cell: (delivery) => (
              <div className="grid gap-1 justify-items-start">
                <Badge code={delivery.status} text={t(`job.status.${delivery.status}`)} />
                {delivery.needsCustomerConfirmation ? (
                  <Badge code="WAITING" text="Customer has to confirm" />
                ) : null}
              </div>
            ),
          },
          { title: 'When', cell: ({ windowStart, windowEnd }) => span(windowStart, windowEnd) },
          { title: 'Driver', cell: ({ driverName, vehiclePlate }) => `${driverName}, ${vehiclePlate}` },
          { title: 'To', cell: ({ dropOff }) => `${dropOff.landmark}, ${dropOff.subCity ?? dropOff.city}` },
          {
            title: 'Notes',
            cell: ({ failureReason, note, recipientName, photoUrls, attempt }) => (
              <div className="grid gap-1">
                {attempt > 1 ? <span>Attempt {attempt}</span> : null}
                {failureReason ? <span>{t(`fail.${failureReason as FailReason}`)}</span> : null}
                {recipientName ? <span>Received by {recipientName}</span> : null}
                {note ? <span>{note}</span> : null}
                <Photos urls={photoUrls} label="Proof" />
              </div>
            ),
          },
        ]}
      />
    </Page>
  );
}
