import {
  parseBirr,
  type SettingKey,
  type SettingView,
  type TruckRuleInput,
  type TruckRuleView,
  truckRuleSchema,
} from '@hm/shared';
import { useState } from 'react';
import { ApiError, call, useAction, useGet } from '../api';
import { day, money } from '../format';
import { AskReason, Button, Card, Check, Field, Loaded, Page, Problem, Row, Table } from '../ui';

const LABELS: Record<SettingKey, [label: string, unit: string]> = {
  supplierAnswerMinutes: ['A shop must answer a new order within', 'minutes of opening time'],
  revisionAnswerMinutes: ['A customer must answer changed terms within', 'minutes'],
  cashLimit: ['Most cash for one customer, shop and day', 'birr'],
  distancePercent: ['Road distance when Google is not available', '% of the straight line'],
  paymentReminderHours: ['Remind about an unconfirmed payment after', 'hours'],
  paymentEscalationHours: ['Show an unconfirmed payment to staff after', 'hours'],
  refundDays: ['A shop must pay a refund within', 'days'],
  refundConfirmDays: ['A refund counts as received after', 'days'],
  visibleDamageHours: ['Missing or damaged goods must be reported within', 'hours'],
  otherComplaintDays: ['Other complaints must be reported within', 'days'],
  complaintAnswerHours: ['A shop must answer a complaint within', 'hours'],
};
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function SettingsPage() {
  const settings = useGet<SettingView[]>('/admin/settings');
  return (
    <Page title="Settings" about="Changes apply to new orders. Every change is kept in the audit log.">
      <Loaded query={settings}>
        {(list) => (
          <Table
            rows={list}
            rowKey={({ key }) => key}
            columns={[
              { title: 'Rule', cell: ({ key }) => LABELS[key as SettingKey]?.[0] ?? key },
              { title: 'Now', cell: (setting) => <Value setting={setting} value={setting.value} /> },
              {
                title: 'Standard',
                cell: (setting) => <Value setting={setting} value={setting.defaultValue} />,
              },
              { title: 'Change', cell: (setting) => <Change key={setting.value} setting={setting} /> },
            ]}
          />
        )}
      </Loaded>
      <TruckRules />
    </Page>
  );
}

function Value({ setting, value }: { setting: SettingView; value: number }) {
  if (setting.key === 'cashLimit') return money(value);
  return `${value} ${LABELS[setting.key as SettingKey]?.[1] ?? ''}`;
}

function Change({ setting }: { setting: SettingView }) {
  const isMoney = setting.key === 'cashLimit';
  const [text, setText] = useState(String(isMoney ? setting.value / 100 : setting.value));
  const save = useAction((reason: string) => {
    const value = isMoney ? parseBirr(text) : Number(text);
    if (!value || !Number.isInteger(value))
      throw new ApiError({ message: 'Please enter a whole number above 0.' });
    return call('PUT', `/admin/settings/${setting.key}`, { value, reason });
  });
  return (
    <>
      <AskReason label="Change" busy={save.isPending} onSend={(reason) => save.mutate(reason)}>
        <Field label="New value" inputMode="decimal" value={text} onChange={setText} />
      </AskReason>
      <Problem error={save.error} />
    </>
  );
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const minutesOf = (text: string) => {
  const [hours = 0, minutes = 0] = text.split(':').map(Number);
  return hours * 60 + minutes;
};

function TruckRules() {
  const rules = useGet<TruckRuleView[]>('/admin/truck-rules');
  const remove = useAction((id: string) => call('DELETE', `/admin/truck-rules/${id}`));
  return (
    <Card title="Hours in which trucks may not drive">
      <p className="text-stone-600">Enter only what the city has published, with the source.</p>
      <Loaded query={rules}>
        {(list) => (
          <Table
            rows={list}
            rowKey={({ id }) => id}
            columns={[
              { title: 'City', cell: ({ rule }) => rule.city },
              { title: 'Trucks', cell: ({ rule }) => `${rule.minKg} to ${rule.maxKg} kg` },
              {
                title: 'Days',
                cell: ({ rule }) => rule.weekdays.map((index) => DAYS[index]?.slice(0, 3)).join(', '),
              },
              {
                title: 'Not allowed',
                cell: ({ rule }) => `${clock(rule.blockedFrom)} to ${clock(rule.blockedTo)}`,
              },
              {
                title: 'Source',
                cell: ({ rule }) => `${rule.source}, ${day(`${rule.verifiedAt}T09:00:00Z`)}`,
              },
              {
                title: 'Remove',
                cell: ({ id }) => (
                  <Button kind="danger" busy={remove.isPending} onClick={() => remove.mutate(id)}>
                    Remove
                  </Button>
                ),
              },
            ]}
          />
        )}
      </Loaded>
      <Problem error={remove.error} />
      <NewRule />
    </Card>
  );
}

function NewRule() {
  const start = {
    city: 'Addis Ababa',
    minKg: '',
    maxKg: '',
    from: '07:00',
    to: '09:00',
    source: '',
    verifiedAt: '',
  };
  const [form, setForm] = useState(start);
  const [weekdays, setWeekdays] = useState([1, 2, 3, 4, 5]);
  const field = (name: keyof typeof start) => ({
    value: form[name],
    onChange: (value: string) => setForm({ ...form, [name]: value }),
  });
  const save = useAction(
    () => {
      const rule: TruckRuleInput = {
        city: form.city,
        minKg: Number(form.minKg),
        maxKg: Number(form.maxKg),
        weekdays,
        blockedFrom: minutesOf(form.from),
        blockedTo: minutesOf(form.to),
        source: form.source,
        verifiedAt: form.verifiedAt,
      };
      const result = truckRuleSchema.safeParse(rule);
      if (!result.success) {
        const fields = result.error.issues.map(({ path }) => ({ path: path.join('.'), message: '' }));
        throw new ApiError({ message: 'Please check these fields', fields });
      }
      return call('POST', '/admin/truck-rules', result.data);
    },
    () => setForm(start),
  );
  return (
    <>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="City" {...field('city')} />
        <Field label="From weight (kg)" inputMode="numeric" {...field('minKg')} />
        <Field label="To weight (kg)" inputMode="numeric" {...field('maxKg')} />
        <Field label="Not allowed from" type="time" {...field('from')} />
        <Field label="Not allowed until" type="time" {...field('to')} />
        <Field label="Source" hint="For example the number of the directive" {...field('source')} />
        <Field label="Checked on" type="date" {...field('verifiedAt')} />
      </div>
      <Row>
        {DAYS.map((name, index) => (
          <Check
            key={name}
            label={name}
            checked={weekdays.includes(index)}
            onChange={(on) =>
              setWeekdays(on ? [...weekdays, index].sort() : weekdays.filter((weekday) => weekday !== index))
            }
          />
        ))}
      </Row>
      <Problem error={save.error} />
      <div>
        <Button busy={save.isPending} onClick={() => save.mutate()}>
          Add rule
        </Button>
      </div>
    </>
  );
}
