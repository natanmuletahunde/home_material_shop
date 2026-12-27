import {
  type DELIVERY_STEPS,
  type DeliveryStatus,
  type DeliveryView,
  FAIL_REASONS,
  type FailReason,
  formatMoney,
  formatQty,
  lineTotalSantim,
  localText,
  PAYMENT_METHODS,
  type PaymentMethod,
  parseBirr,
} from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { Text } from 'react-native';
import { errorCode, errorDetails, errorText } from '../../api/errors';
import { refreshAll } from '../../api/queries';
import type { Photo } from '../../api/uploads';
import { Button } from '../../components/Button';
import { Checkbox } from '../../components/Checkbox';
import { Choice } from '../../components/Choice';
import { Badge, Line } from '../../components/Info';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { call, openDirections } from '../../components/outside';
import { PhotoField } from '../../components/PhotoField';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { CountFields } from '../sales/SaleForms';
import { newEntry, useJob } from './api';
import { JOB_TONE } from './JobsScreen';
import { type Entry, statusNow, useOutbox } from './outbox';

type Navigation = NativeStackScreenProps<RootStackParams, 'Job'>['navigation'];
type Props<Name extends 'Job' | 'FinishJob' | 'FailJob'> = NativeStackScreenProps<RootStackParams, Name>;

const usePerform = (onDone?: () => void) => {
  const perform = useOutbox((state) => state.perform);
  return useMutation({
    mutationFn: (entry: Entry) => perform(entry),
    networkMode: 'always',
    onSuccess: onDone,
    onSettled: () => void refreshAll(),
  });
};

function WithJob({ id, children }: { id: string; children(job: DeliveryView): ReactNode }) {
  const job = useJob(id);
  if (job.data) return children(job.data);
  return (
    <Screen hasHeader>
      <Loaded query={job}>{() => null}</Loaded>
    </Screen>
  );
}

export const JobScreen = ({ navigation, route }: Props<'Job'>) => (
  <WithJob id={route.params.deliveryId}>{(job) => <Job job={job} navigation={navigation} />}</WithJob>
);
export const FinishJobScreen = ({ navigation, route }: Props<'FinishJob'>) => (
  <WithJob id={route.params.deliveryId}>
    {(job) => <Finish job={job} onDone={() => navigation.popToTop()} />}
  </WithJob>
);
export const FailJobScreen = ({ navigation, route }: Props<'FailJob'>) => (
  <WithJob id={route.params.deliveryId}>
    {(job) => <Fail job={job} onDone={() => navigation.popToTop()} />}
  </WithJob>
);

/** The step that normally comes next. */
const NEXT: Partial<Record<DeliveryStatus, (typeof DELIVERY_STEPS)[number]>> = {
  ASSIGNED: 'LOADED',
  LOADED: 'ON_THE_WAY',
  ON_THE_WAY: 'ARRIVED',
};

/** Where to go, what is on the truck and what to do next (D-02). */
function Job({ job, navigation }: { job: DeliveryView; navigation: Navigation }) {
  const text = useText();
  const when = useWhen();
  const language = currentLanguage();
  const entries = useOutbox((state) => state.entries);
  const step = usePerform();
  const status = statusNow(job, entries);
  const next = NEXT[status];
  const open = status !== 'DELIVERED' && status !== 'FAILED';
  const { dropOff } = job;
  const goTo = { deliveryId: job.id };
  return (
    <Screen
      hasHeader
      action={
        open ? (
          <>
            {step.error ? <Notice text={errorText(step.error, text)} /> : null}
            {step.data === 'waiting' ? <Hint>{text('job.kept')}</Hint> : null}
            {next ? (
              <Button
                label={text(`job.step.${next}`)}
                busy={step.isPending}
                onPress={() =>
                  step.mutate({
                    ...newEntry(job.id),
                    kind: 'events',
                    body: { status: next, happenedAt: new Date().toISOString() },
                    photos: [],
                  })
                }
              />
            ) : null}
            {status === 'ASSIGNED' ? null : (
              <>
                <Button
                  kind={next ? 'plain' : 'main'}
                  label={text('job.finish')}
                  onPress={() => navigation.navigate('FinishJob', goTo)}
                />
                <Button
                  kind="plain"
                  label={text('job.fail')}
                  onPress={() => navigation.navigate('FailJob', goTo)}
                />
              </>
            )}
          </>
        ) : null
      }
    >
      <Title>{job.orderNumber}</Title>
      <Badge tone={JOB_TONE[status]} text={text(`job.status.${status}`)} />
      <Text className="text-body text-ink">{when.window(job.windowStart, job.windowEnd)}</Text>
      {job.trips > 1 ? <Notice text={text('job.trips', { count: job.trips })} /> : null}
      <Card>
        <Heading>{text('job.to')}</Heading>
        <Text className="text-body font-semibold text-ink">{dropOff.landmark}</Text>
        <Text className="text-body text-ink">
          {[dropOff.houseNo, dropOff.woreda, dropOff.subCity, dropOff.city].filter(Boolean).join(', ')}
        </Text>
        {dropOff.directions ? <Hint>{dropOff.directions}</Hint> : null}
        {dropOff.access ? (
          <Hint>
            {text('job.road', {
              road: text(`road.${dropOff.access.roadType}`),
              vehicle: text(`vehicle.${dropOff.access.maxVehicleClass}`),
            })}
          </Hint>
        ) : null}
        <Button label={text('order.directions')} onPress={() => openDirections(dropOff.pin)} />
        <Button kind="plain" label={text('job.call')} onPress={() => call(dropOff.phone)} />
      </Card>
      <Card>
        <Heading>{text('order.goods')}</Heading>
        {job.items.map((item) => (
          <Text key={item.offerId} className="text-body text-ink">
            {`${formatQty(item.qty)} ${text(`unit.${item.unit}`)} ${localText(item.name, language)}`}
          </Text>
        ))}
        <Line strong label={text('job.toPay')} value={formatMoney(job.amountDue, language)} />
        <Line label={text('job.cashAllowed')} value={formatMoney(job.cashAllowed, language)} />
      </Card>
      <Card>
        <Heading>{text('job.from')}</Heading>
        <Text className="text-body text-ink">{`${job.pickup.supplierName}, ${job.pickup.name}`}</Text>
        <Button
          kind="plain"
          label={text('order.directions')}
          onPress={() => openDirections(job.pickup.pin)}
        />
      </Card>
      {job.failureReason ? <Notice text={text(`fail.${job.failureReason as FailReason}`)} /> : null}
      {job.note ? <Hint>{job.note}</Hint> : null}
    </Screen>
  );
}

/** Count, take the code, record the money. Works without a connection (D-03, AC-04). */
function Finish({ job, onDone }: { job: DeliveryView; onDone(): void }) {
  const text = useText();
  const language = currentLanguage();
  const send = usePerform(onDone);
  const [identity] = useState(() => newEntry(job.id));
  const [counts, setCounts] = useState<Record<string, number>>(() =>
    Object.fromEntries(job.items.map((item) => [item.offerId, item.qty])),
  );
  const [code, setCode] = useState('');
  const [noCode, setNoCode] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [name, setName] = useState('');
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState<PaymentMethod | 'NONE'>('NONE');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');

  const refused = errorCode(send.error) === 'CODE_INVALID' && errorDetails(send.error).blocked === true;
  const blocked = job.codeBlocked || refused;
  const withPhoto = noCode || blocked;
  const missing = job.items.reduce(
    (sum, item) => sum + item.lineTotal - lineTotalSantim(item.unitPrice, counts[item.offerId] ?? 0),
    0,
  );
  const due = Math.max(0, job.amountDue - missing);
  const paid = method === 'NONE' ? 0 : parseBirr(amount);
  const proofGiven = withPhoto
    ? photos.length > 0 && name.trim().length > 1 && reason.trim().length > 1
    : code.length === 6;
  const moneyGood =
    method === 'NONE' || (Boolean(paid) && (method === 'CASH' || reference.trim().length >= 3));
  const something = Object.values(counts).some((qty) => qty > 0);

  function finish() {
    send.mutate({
      ...identity,
      kind: 'complete',
      photos: withPhoto ? photos : [],
      body: {
        happenedAt: new Date().toISOString(),
        items: job.items.map(({ offerId }) => ({ offerId, deliveredQty: counts[offerId] ?? 0 })),
        ...(withPhoto ? { recipientName: name.trim(), fallbackReason: reason.trim() } : { code }),
        ...(method !== 'NONE' && paid
          ? { payments: [{ amount: paid, method, ...(method === 'CASH' ? {} : { reference }) }] }
          : {}),
      },
    });
  }
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('job.finish')}
            disabled={!proofGiven || !moneyGood || !something}
            busy={send.isPending}
            onPress={finish}
          />
        </>
      }
    >
      <Title>{text('job.finish')}</Title>
      <Hint>{text('job.countFirst')}</Hint>
      <CountFields items={job.items} label={text('job.delivered')} counts={counts} onChange={setCounts} />
      <Card>
        <Heading>{text('job.proof')}</Heading>
        {blocked ? <Notice text={text('job.codeBlocked')} /> : null}
        {withPhoto ? (
          <>
            <PhotoField photos={photos} onChange={setPhotos} max={5} />
            <TextField label={text('job.recipient')} value={name} onChangeText={setName} maxLength={80} />
            <TextField
              label={text('job.whyNoCode')}
              value={reason}
              onChangeText={setReason}
              maxLength={300}
            />
          </>
        ) : (
          <TextField
            label={text('job.code')}
            hint={text('job.codeHint')}
            value={code}
            onChangeText={(value) => setCode(value.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={6}
          />
        )}
        {blocked ? null : <Checkbox label={text('job.noCode')} checked={noCode} onChange={setNoCode} />}
      </Card>
      <Card>
        <Heading>{text('payments.title')}</Heading>
        <Line strong label={text('job.toPay')} value={formatMoney(due, language)} />
        <Choice
          label={text('job.moneyTaken')}
          value={method}
          options={[
            { value: 'NONE' as const, label: text('job.noMoney') },
            ...PAYMENT_METHODS.map((value) => ({ value, label: text(`pay.${value}`) })),
          ]}
          onChange={(value) => {
            setMethod(value);
            if (!amount) setAmount(String(due / 100));
          }}
        />
        {method === 'NONE' ? null : (
          <TextField
            label={text('payments.amount')}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            maxLength={13}
            error={paid ? undefined : text('form.check')}
          />
        )}
        {method === 'CASH' && paid && paid > job.cashAllowed ? (
          <Notice text={text('job.tooMuchCash', { cash: formatMoney(job.cashAllowed, language) })} />
        ) : null}
        {method === 'NONE' || method === 'CASH' ? null : (
          <TextField
            label={text('payments.reference')}
            value={reference}
            onChangeText={setReference}
            autoCapitalize="characters"
            maxLength={80}
          />
        )}
      </Card>
    </Screen>
  );
}

/** Why it did not work, with a photo. The goods go back to the shop (D-04). */
function Fail({ job, onDone }: { job: DeliveryView; onDone(): void }) {
  const text = useText();
  const send = usePerform(onDone);
  const [identity] = useState(() => newEntry(job.id));
  const [reason, setReason] = useState<FailReason | null>(null);
  const [note, setNote] = useState('');
  const [photos, setPhotos] = useState<Photo[]>([]);
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('job.fail')}
            disabled={!reason || photos.length === 0}
            busy={send.isPending}
            onPress={() => {
              if (!reason) return;
              const words = note.trim();
              const happenedAt = new Date().toISOString();
              const body = { happenedAt, reason, ...(words ? { note: words } : {}) };
              send.mutate({ ...identity, kind: 'fail', photos, body });
            }}
          />
        </>
      }
    >
      <Title>{text('job.fail')}</Title>
      <Hint>{text('job.failAbout')}</Hint>
      <Choice
        label={text('order.why')}
        value={reason}
        options={FAIL_REASONS.map((value) => ({ value, label: text(`fail.${value}`) }))}
        onChange={setReason}
      />
      <TextField
        label={`${text('job.note')} (${text('common.optional')})`}
        value={note}
        onChangeText={setNote}
        multiline
        maxLength={500}
      />
      <PhotoField photos={photos} onChange={setPhotos} max={5} />
    </Screen>
  );
}
