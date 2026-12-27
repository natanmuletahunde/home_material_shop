import { type CartGroup, type CartLine, formatMoney, localText } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Line } from '../../components/Info';
import { Card, Heading, Hint, Loaded, RemoveButton, Title } from '../../components/Layout';
import { QtyField } from '../../components/QtyField';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { LoginFirst } from '../auth/LoginFirst';
import { removeFromCart, setCartQty, useCart, useLoggedIn } from './api';

/** What the customer wants, by shop (C-11). */
export function CartScreen() {
  const text = useText();
  const loggedIn = useLoggedIn();
  return loggedIn ? <Cart /> : <LoginFirst title={text('tabs.cart')} />;
}

export const hasProblem = (group: CartGroup) => group.lines.some((line) => line.problem);

function Cart() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const cart = useCart();
  useRefetchOnFocus(cart.refetch);
  const ready = cart.data?.groups.some((group) => !hasProblem(group));
  return (
    <Screen
      action={
        ready ? <Button label={text('cart.order')} onPress={() => navigation.navigate('Checkout')} /> : null
      }
    >
      <Title>{text('tabs.cart')}</Title>
      <Loaded query={cart}>
        {({ groups, total }) =>
          groups.length === 0 ? (
            <>
              <Hint>{text('cart.empty')}</Hint>
              <Button
                label={text('cart.look')}
                onPress={() => navigation.navigate('Tabs', { screen: 'tabs.search' })}
              />
            </>
          ) : (
            <>
              {groups.map((group) => (
                <Card key={group.locationId}>
                  <Heading>{group.supplierName}</Heading>
                  <Hint>{group.locationName}</Hint>
                  {group.lines.map((line) => (
                    <CartItem key={line.itemId} line={line} />
                  ))}
                  {hasProblem(group) ? <Hint>{text('cart.fix')}</Hint> : null}
                </Card>
              ))}
              <Line strong label={text('cart.total')} value={formatMoney(total, currentLanguage())} />
              <Hint>{text('cart.withoutDelivery')}</Hint>
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

function CartItem({ line }: { line: CartLine }) {
  const text = useText();
  const change = useChange(setCartQty);
  const remove = useChange(removeFromCart);
  const failure = change.error ?? remove.error;
  const language = currentLanguage();
  const unit = text(`unit.${line.unit}`);
  return (
    <View className="gap-2 pt-3 border-t border-stone-300">
      <Text className="text-body font-semibold text-ink">{localText(line.name, language)}</Text>
      <Hint>{text('offer.per', { price: formatMoney(line.unitPrice, language), unit })}</Hint>
      <QtyField
        label={text('cart.qty')}
        unit={line.unit}
        qty={line.qty}
        min={line.minQty}
        step={line.stepQty}
        onChange={(qty) => change.mutate({ itemId: line.itemId, qty })}
      />
      <Line label={text('cart.line')} value={formatMoney(line.lineTotal, language)} />
      {line.problem ? <Notice text={text(`problem.${line.problem}`)} /> : null}
      {failure ? <Notice text={errorText(failure, text)} /> : null}
      <RemoveButton onPress={() => remove.mutate(line.itemId)} busy={remove.isPending} />
    </View>
  );
}
