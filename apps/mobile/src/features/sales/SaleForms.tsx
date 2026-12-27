import { formatQty, localText, parseBirr, parseQty, type SupplierOrderView, windowChoices } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { type ReactNode, useState } from 'react';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { Card, Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { QtyField } from '../../components/QtyField';
import { Screen } from '../../components/Screen';
import { Notice, TextField } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { assignDriver, takeStep, useDrivers, usePart } from '../orders/api';
import { useVehicles } from '../supplier/api';

type Props<Name extends 'Revise' | 'Assign' | 'HandOver' | 'Return'> = NativeStackScreenProps<
  RootStackParams,
  Name
>;
type Quantities = Record<string, number>;
const start = (part: SupplierOrderView): Quantities =>
  Object.fromEntries(part.items.map((item) => [item.offerId, item.qty]));

/** Loads the order first, so that the forms can start with its values. */
function WithPart({ partId, children }: { partId: string; children(part: SupplierOrderView): ReactNode }) {
  const part = usePart(partId);
  if (part.data) return children(part.data);
  return (
    <Screen hasHeader>
      <Loaded query={part}>{() => null}</Loaded>
    </Screen>
  );
}

export const ReviseScreen = ({ navigation, route }: Props<'Revise'>) => (
  <WithPart partId={route.params.partId}>
    {(part) => <Revise part={part} onDone={navigation.goBack} />}
  </WithPart>
);
export const HandOverScreen = ({ navigation, route }: Props<'HandOver'>) => (
  <WithPart partId={route.params.partId}>
    {(part) => <HandOver part={part} onDone={navigation.goBack} />}
  </WithPart>
);
export const ReturnScreen = ({ navigation, route }: Props<'Return'>) => (
  <WithPart partId={route.params.partId}>
    {(part) => <Return part={part} onDone={navigation.goBack} />}
  </WithPart>
);

interface FormProps {
  part: SupplierOrderView;
  onDone(): void;
}
const birr = (santim: number) => (santim / 100).toFixed(2).replace(/\.00$/, '');

/** Other quantities, prices or fee. The customer has to agree. Possible once for each order. */
function Revise({ part, onDone }: FormProps) {
  const text = useText();
  const language = currentLanguage();
  const [qty, setQty] = useState(() =>
    Object.fromEntries(part.items.map((item) => [item.offerId, formatQty(item.qty)])),
  );
  const [price, setPrice] = useState(() =>
    Object.fromEntries(part.items.map((item) => [item.offerId, birr(item.unitPrice)])),
  );
  const [fee, setFee] = useState(birr(part.deliveryFee));
  const [reason, setReason] = useState('');
  const [checked, setChecked] = useState(false);
  const send = useChange((input: Parameters<typeof takeStep>[1]) => takeStep(part, input), onDone);

  const lines = part.items.map((item) => ({
    offerId: item.offerId,
    qty: parseQty(qty[item.offerId] ?? ''),
    unitPrice: parseBirr(price[item.offerId] ?? ''),
  }));
  // A quantity of 0 takes the item out of the order.
  const kept = lines.filter((line) => line.qty !== 0);
  const deliveryFee = part.method === 'PICKUP' ? 0 : parseBirr(fee);
  const valid = kept.length > 0 && kept.every((line) => line.qty && line.unitPrice) && deliveryFee !== null;
  function submit() {
    setChecked(true);
    if (!valid || deliveryFee === null || reason.trim().length < 2) return;
    const items = kept.flatMap((line) =>
      line.qty && line.unitPrice ? [{ offerId: line.offerId, qty: line.qty, unitPrice: line.unitPrice }] : [],
    );
    send.mutate({ action: 'revise', items, deliveryFee, reason: reason.trim() });
  }
  return (
    <Screen
      hasHeader
      action={
        <>
          {checked && !valid ? <Notice text={text('form.checkAll')} /> : null}
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button label={text('revise.send')} onPress={submit} busy={send.isPending} />
        </>
      }
    >
      <Title>{text('sale.revise')}</Title>
      <Hint>{text('revise.about')}</Hint>
      {part.items.map((item) => {
        const unit = text(`unit.${item.unit}`);
        const id = item.offerId;
        return (
          <Card key={id}>
            <Heading>{localText(item.name, language)}</Heading>
            <TextField
              label={`${text('cart.qty')} (${unit})`}
              hint={text('revise.zero')}
              value={qty[id] ?? ''}
              onChangeText={(value) => setQty({ ...qty, [id]: value })}
              keyboardType="decimal-pad"
              maxLength={10}
            />
            <TextField
              label={text('offer.price', { unit })}
              value={price[id] ?? ''}
              onChangeText={(value) => setPrice({ ...price, [id]: value })}
              keyboardType="decimal-pad"
              maxLength={13}
            />
          </Card>
        );
      })}
      {part.method === 'DELIVERY' ? (
        <TextField
          label={text('revise.fee')}
          value={fee}
          onChangeText={setFee}
          keyboardType="decimal-pad"
          maxLength={13}
        />
      ) : null}
      <TextField
        label={text('revise.reason')}
        value={reason}
        onChangeText={setReason}
        multiline
        maxLength={500}
        error={checked && reason.trim().length < 2 ? text('form.check') : undefined}
      />
    </Screen>
  );
}

/** Who drives and with which vehicle (FR-DEL-01). */
export function AssignScreen({ navigation, route }: Props<'Assign'>) {
  const text = useText();
  const drivers = useDrivers();
  const vehicles = useVehicles();
  const [driverId, setDriver] = useState<string | null>(null);
  const [vehicleId, setVehicle] = useState<string | null>(null);
  const send = useChange(assignDriver, navigation.goBack);
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('assign.send')}
            disabled={!driverId || !vehicleId}
            busy={send.isPending}
            onPress={() => {
              if (driverId && vehicleId) send.mutate({ id: route.params.partId, driverId, vehicleId });
            }}
          />
        </>
      }
    >
      <Title>{text('sale.chooseDriver')}</Title>
      <Loaded query={drivers}>
        {(list) => (
          <Choice
            label={text('role.driver')}
            value={driverId}
            options={list.map(({ id, name }) => ({ value: id, label: name }))}
            onChange={setDriver}
          />
        )}
      </Loaded>
      <LinkRow title={text('assign.newDriver')} onPress={() => navigation.navigate('Team')} />
      <Loaded query={vehicles}>
        {(list) => (
          <Choice
            label={text('assign.vehicle')}
            value={vehicleId}
            options={list.map(({ id, vehicle }) => ({
              value: id,
              label: `${vehicle.plate} · ${text(`vehicle.${vehicle.vehicleClass}`)}`,
            }))}
            onChange={setVehicle}
          />
        )}
      </Loaded>
      <LinkRow title={text('vehicle.new')} onPress={() => navigation.navigate('Vehicles')} />
    </Screen>
  );
}

/** Counting fields for every item, never more than was ordered. */
export function CountFields({
  items,
  label,
  counts,
  onChange,
}: {
  items: SupplierOrderView['items'];
  label: string;
  counts: Quantities;
  onChange(counts: Quantities): void;
}) {
  const language = currentLanguage();
  return items.map((item) => (
    <Card key={item.offerId}>
      <Heading>{localText(item.name, language)}</Heading>
      <QtyField
        label={label}
        unit={item.unit}
        qty={counts[item.offerId] ?? 0}
        min={0}
        max={item.qty}
        onChange={(qty) => onChange({ ...counts, [item.offerId]: qty })}
      />
    </Card>
  ));
}

/** The customer collects the goods and shows the code. */
function HandOver({ part, onDone }: FormProps) {
  const text = useText();
  const [counts, setCounts] = useState(() => start(part));
  const [code, setCode] = useState('');
  const send = useChange((input: Parameters<typeof takeStep>[1]) => takeStep(part, input), onDone);
  const items = part.items.map(({ offerId }) => ({ offerId, deliveredQty: counts[offerId] ?? 0 }));
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('sale.handOver')}
            disabled={code.length !== 6}
            busy={send.isPending}
            onPress={() => send.mutate({ action: 'pickup', code, items })}
          />
        </>
      }
    >
      <Title>{text('sale.handOver')}</Title>
      <CountFields items={part.items} label={text('job.delivered')} counts={counts} onChange={setCounts} />
      <TextField
        label={text('job.code')}
        hint={text('handOver.codeHint')}
        value={code}
        onChangeText={(value) => setCode(value.replace(/\D/g, ''))}
        keyboardType="number-pad"
        maxLength={6}
      />
    </Screen>
  );
}

/** The goods came back. Good ones return to stock; then it is tried again or ends. */
function Return({ part, onDone }: FormProps) {
  const text = useText();
  const when = useWhen();
  const [counts, setCounts] = useState(() => start(part));
  const [plan, setPlan] = useState<'RETRY' | 'CANCEL'>('RETRY');
  const [time, setTime] = useState(0);
  const windows = windowChoices(part.pickup.hours, new Date()).slice(0, 6);
  const send = useChange((input: Parameters<typeof takeStep>[1]) => takeStep(part, input), onDone);
  const chosen = windows[time];
  function submit() {
    const items = part.items.map(({ offerId }) => ({ offerId, goodQty: counts[offerId] ?? 0 }));
    const times =
      plan === 'RETRY' && chosen
        ? { windowStart: chosen.start.toISOString(), windowEnd: chosen.end.toISOString() }
        : {};
    send.mutate({ action: 'return', plan: { action: plan, items, ...times } });
  }
  return (
    <Screen
      hasHeader
      action={
        <>
          {send.error ? <Notice text={errorText(send.error, text)} /> : null}
          <Button
            label={text('common.save')}
            busy={send.isPending}
            disabled={plan === 'RETRY' && !chosen}
            onPress={submit}
          />
        </>
      }
    >
      <Title>{text('sale.return')}</Title>
      <Hint>{text('return.about')}</Hint>
      <CountFields items={part.items} label={text('return.good')} counts={counts} onChange={setCounts} />
      <Choice
        label={text('return.next')}
        value={plan}
        options={(['RETRY', 'CANCEL'] as const).map((value) => ({ value, label: text(`return.${value}`) }))}
        onChange={setPlan}
      />
      {plan === 'RETRY' ? (
        <Choice
          label={text('checkout.time')}
          value={String(time)}
          options={windows.map(({ start: from, end }, index) => ({
            value: String(index),
            label: when.window(from.toISOString(), end.toISOString()),
          }))}
          onChange={(value) => setTime(Number(value))}
        />
      ) : (
        <Hint>{text('return.cancelAbout')}</Hint>
      )}
    </Screen>
  );
}
