import { formatMoney } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useRefetchOnFocus } from '../../api/queries';
import { Badge } from '../../components/Info';
import { Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { LoginFirst } from '../auth/LoginFirst';
import { useLoggedIn } from '../shop/api';
import { type OrderFilter, useOrders } from './api';
import { ORDER_TONE } from './status';

interface TabsProps<T extends string> {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange(value: NoInfer<T>): void;
}
/** A few lists next to each other, such as new, open and finished orders. */
export function ListTabs<T extends string>({ value, options, onChange }: TabsProps<T>) {
  return (
    <View accessibilityRole="tablist" className="flex-row rounded-card bg-panel p-1">
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: chosen }}
            onPress={() => onChange(option.value)}
            className={`flex-1 min-h-12 px-1 items-center justify-center rounded-card ${chosen ? 'bg-brand' : ''}`}
          >
            <Text className={`text-small text-center font-semibold ${chosen ? 'text-white' : 'text-ink'}`}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const FILTERS: readonly OrderFilter[] = ['OPEN', 'COMPLETED', 'CANCELLED'];

/** Own orders (C-17). */
export function OrdersScreen() {
  const text = useText();
  return useLoggedIn() ? <Orders /> : <LoginFirst title={text('tabs.orders')} />;
}

function Orders() {
  const text = useText();
  const when = useWhen();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const [filter, setFilter] = useState<OrderFilter>('OPEN');
  const orders = useOrders(filter);
  useRefetchOnFocus(orders.refetch);
  return (
    <Screen>
      <Title>{text('tabs.orders')}</Title>
      <ListTabs
        value={filter}
        options={FILTERS.map((value) => ({ value, label: text(`orders.${value}`) }))}
        onChange={setFilter}
      />
      <Loaded query={orders}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('orders.none')}</Hint>
          ) : (
            <>
              {list.map((order) => {
                const total = formatMoney(order.total, currentLanguage());
                const status = text(`orders.status.${order.status}`);
                return (
                  <Pressable
                    key={order.id}
                    accessibilityRole="button"
                    accessibilityLabel={[order.number, status, total].join(', ')}
                    onPress={() => navigation.navigate('Order', { orderId: order.id })}
                    className="p-4 gap-2 rounded-card border border-stone-300 active:opacity-80"
                  >
                    <Badge tone={ORDER_TONE[order.status]} text={status} />
                    <Text className="text-body font-semibold text-ink">
                      {order.supplierOrders.map((part) => part.supplierName).join(', ')}
                    </Text>
                    <Text className="text-body text-ink">{total}</Text>
                    <Hint>{`${order.number} · ${when.date(order.createdAt)}`}</Hint>
                  </Pressable>
                );
              })}
              <MoreButton query={orders} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}
