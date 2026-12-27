import { formatMoney, formatQty, localText, type OrderGroup, type SupplierOrderView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { useRefetchOnFocus } from '../../api/queries';
import { Badge } from '../../components/Info';
import { Heading, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useParts } from '../orders/api';
import { ListTabs } from '../orders/OrdersScreen';
import { PART_TONE } from '../orders/status';

const GROUPS: readonly OrderGroup[] = ['NEW', 'OPEN', 'DONE'];

/** Orders of the own branches (S-09). */
export function SalesScreen() {
  const text = useText();
  const [group, setGroup] = useState<OrderGroup>('NEW');
  const parts = useParts(group);
  useRefetchOnFocus(parts.refetch);
  return (
    <Screen>
      <Title>{text('tabs.orders')}</Title>
      <ListTabs
        value={group}
        options={GROUPS.map((value) => ({ value, label: text(`sales.${value}`) }))}
        onChange={setGroup}
      />
      <Loaded query={parts}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('orders.none')}</Hint>
          ) : (
            <>
              {list.map((part) => (
                <SaleCard key={part.id} part={part} />
              ))}
              <MoreButton query={parts} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

/** Orders that wait for an answer, for the first page of the shop (S-01). */
export function WaitingOrders() {
  const text = useText();
  const parts = useParts('NEW');
  useRefetchOnFocus(parts.refetch);
  const waiting = parts.data?.filter((part) => part.status === 'PENDING_SUPPLIER') ?? [];
  if (waiting.length === 0) return parts.data ? <Hint>{text('today.noOrders')}</Hint> : null;
  return (
    <>
      <Heading>{text('today.newOrders')}</Heading>
      {waiting.map((part) => (
        <SaleCard key={part.id} part={part} />
      ))}
    </>
  );
}

function SaleCard({ part }: { part: SupplierOrderView }) {
  const text = useText();
  const when = useWhen();
  const language = currentLanguage();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const status = text(`order.status.${part.status}`);
  const goods = part.items
    .map((item) => `${formatQty(item.qty)} ${text(`unit.${item.unit}`)} ${localText(item.name, language)}`)
    .join(', ');
  const total = formatMoney(part.total, language);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[part.number, status, goods, total].join(', ')}
      onPress={() => navigation.navigate('Sale', { partId: part.id })}
      className="p-4 gap-2 rounded-card border border-stone-300 active:opacity-80"
    >
      <Badge tone={PART_TONE[part.status]} text={status} />
      <Text className="text-body font-semibold text-ink">{goods}</Text>
      <Text className="text-body text-ink">{total}</Text>
      {part.respondBy ? (
        <Text className="text-small text-warn">
          {text('order.answerBy', { when: when.full(part.respondBy) })}
        </Text>
      ) : null}
      {part.cancelRequested ? (
        <Text className="text-small text-danger">{text('sale.wantsCancel')}</Text>
      ) : null}
      <Hint>{`${part.number} · ${part.dropArea}`}</Hint>
      <Hint>{when.window(part.windowStart, part.windowEnd)}</Hint>
    </Pressable>
  );
}
