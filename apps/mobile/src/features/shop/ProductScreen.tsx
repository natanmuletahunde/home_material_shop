import { formatMoney, formatQty, localText, type OfferComparison } from '@hm/shared';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { Image, ScrollView, Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange } from '../../api/queries';
import { Button } from '../../components/Button';
import { Line, Stars } from '../../components/Info';
import { Card, Heading, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { QtyField } from '../../components/QtyField';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useProduct } from '../prices/api';
import { addToCart, useComparison, useLoggedIn, useMarketCategories } from './api';
import { PlaceRow } from './PlaceRow';
import { useSettled } from './SearchScreen';

type Props = NativeStackScreenProps<RootStackParams, 'Product'>;

/** One item and everybody who sells it, cheapest with delivery first (C-08). */
export function ProductScreen({ navigation, route }: Props) {
  const text = useText();
  const language = currentLanguage();
  const { productId } = route.params;
  const product = useProduct(productId);
  const categories = useMarketCategories();
  const unit = categories.data?.find(({ id }) => id === product.data?.product.categoryId)?.category
    .comparisonUnit;
  const [qty, setQty] = useState(10_000);
  const offers = useComparison(productId, useSettled(qty), unit);
  const [added, setAdded] = useState(false);
  const loggedIn = useLoggedIn();
  const add = useChange(addToCart, () => setAdded(true));

  function buy(offer: OfferComparison) {
    if (!loggedIn) return navigation.navigate('Phone');
    setAdded(false);
    add.mutate({ offerId: offer.offerId, qty: offer.qty });
  }
  return (
    <Screen
      hasHeader
      action={
        added || add.error ? (
          <>
            {add.error ? <Notice text={errorText(add.error, text)} /> : null}
            {added ? (
              <Button
                label={text('product.openCart')}
                onPress={() => navigation.navigate('Tabs', { screen: 'tabs.cart' })}
              />
            ) : null}
          </>
        ) : null
      }
    >
      <Loaded query={product}>
        {(view) => (
          <>
            {view.imageUrls.length > 0 ? (
              <ScrollView horizontal>
                <View className="flex-row gap-2">
                  {view.imageUrls.map((uri) => (
                    <Image key={uri} source={{ uri }} style={{ width: 200, height: 200, borderRadius: 12 }} />
                  ))}
                </View>
              </ScrollView>
            ) : null}
            <Title>{localText(view.product.name, language)}</Title>
            {view.product.brand ? <Hint>{view.product.brand}</Hint> : null}
            {view.product.description ? (
              <Text className="text-body text-ink">{localText(view.product.description, language)}</Text>
            ) : null}
          </>
        )}
      </Loaded>
      <PlaceRow />
      {unit ? (
        <QtyField label={text('product.howMuch')} unit={unit} qty={qty} min={1} onChange={setQty} />
      ) : null}
      <Heading>{text('product.offers')}</Heading>
      <Hint>{text('product.offersAbout')}</Hint>
      <Loaded query={offers}>
        {(list) =>
          list.length === 0 ? (
            <Hint>{text('product.nobody')}</Hint>
          ) : (
            <>
              {list.map((offer) => (
                <OfferLine
                  key={offer.offerId}
                  offer={offer}
                  busy={add.isPending && add.variables?.offerId === offer.offerId}
                  onBuy={() => buy(offer)}
                  onShop={() => navigation.navigate('Shop', { supplierId: offer.supplierId })}
                />
              ))}
              <MoreButton query={offers} />
            </>
          )
        }
      </Loaded>
    </Screen>
  );
}

interface OfferLineProps {
  offer: OfferComparison;
  busy: boolean;
  onBuy(): void;
  onShop(): void;
}
function OfferLine({ offer, busy, onBuy, onShop }: OfferLineProps) {
  const text = useText();
  const when = useWhen();
  const money = (amount: number) => formatMoney(amount, currentLanguage());
  const unit = text(`unit.${offer.unit}`);
  const goods = (offer.deliveredTotal ?? 0) - (offer.deliveryFee ?? 0);
  return (
    <Card>
      <Text className="text-heading font-semibold text-ink">{offer.supplierName}</Text>
      <Stars averageBp={offer.ratingAverageBp} count={offer.ratingCount} />
      <Line label={text('product.price', { unit })} value={money(offer.unitPrice)} />
      {offer.deliveredTotal !== undefined && offer.deliveryFee !== undefined ? (
        <>
          <Line label={`${formatQty(offer.qty)} ${unit}`} value={money(goods)} />
          <Line
            label={
              offer.distanceKm === undefined
                ? text('order.delivery')
                : text('product.deliveryKm', { km: offer.distanceKm })
            }
            value={money(offer.deliveryFee)}
          />
          <Line strong label={text('product.total')} value={money(offer.deliveredTotal)} />
        </>
      ) : (
        <Hint>{`${formatQty(offer.qty)} ${unit} · ${offer.locationName}`}</Hint>
      )}
      <Hint>{text(offer.vatRateBp > 0 ? 'offer.withVat' : 'offer.withoutVat')}</Hint>
      <Hint>{text('product.confirmed', { when: when.full(offer.confirmedAt) })}</Hint>
      {offer.reason ? <Notice text={text(`problem.${offer.reason}`)} /> : null}
      {offer.orderable ? <Button label={text('product.add')} onPress={onBuy} busy={busy} /> : null}
      <Button kind="plain" label={text('product.shop')} onPress={onShop} />
    </Card>
  );
}
