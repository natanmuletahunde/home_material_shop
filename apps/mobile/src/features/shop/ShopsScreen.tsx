import { formatHours, type OpenHours, type PublicLocation } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import { View } from 'react-native';
import { Button } from '../../components/Button';
import { Badge, Stars } from '../../components/Info';
import { Card, Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { openMap } from '../../components/outside';
import { Screen } from '../../components/Screen';
import { useWhen } from '../../components/when';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { ReviewList } from '../orders/ReviewList';
import { useProducts, useShop } from './api';
import { ProductCards } from './ProductCards';

/** Shops around the delivery place, nearest first (C-09). */
export function ShopRows({ query }: { query: UseInfiniteQueryResult<PublicLocation[]> }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  return (
    <Loaded query={query}>
      {(shops) =>
        shops.length === 0 ? (
          <Hint>{text('shop.none')}</Hint>
        ) : (
          <View className="gap-2">
            {shops.map((shop) => (
              <LinkRow
                key={shop.id}
                title={shop.supplierName}
                detail={[
                  shop.name,
                  shop.distanceKm === undefined ? null : text('shop.km', { km: shop.distanceKm }),
                  text(shop.openNow ? 'shop.open' : 'shop.closed'),
                ]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => navigation.navigate('Shop', { supplierId: shop.supplierId })}
              />
            ))}
            <MoreButton query={query} />
          </View>
        )
      }
    </Loaded>
  );
}

const WEEK = [1, 2, 3, 4, 5, 6, 0] as const;
function Hours({ hours }: { hours: OpenHours[] }) {
  const text = useText();
  const language = currentLanguage();
  return WEEK.map((day) => {
    const open = hours.filter(({ weekday }) => weekday === day);
    const times = open.map(({ from, to }) => formatHours(from, to, language));
    return <Hint key={day}>{`${text(`day.${day}`)}: ${times.join(', ') || text('shop.closed')}`}</Hint>;
  });
}

/** One shop: who it is, where it is, what it sells and what customers say (C-10). */
export function ShopScreen({ route }: NativeStackScreenProps<RootStackParams, 'Shop'>) {
  const text = useText();
  const when = useWhen();
  const { supplierId } = route.params;
  const shop = useShop(supplierId);
  const products = useProducts({ supplierId });
  return (
    <Screen hasHeader>
      <Loaded query={shop}>
        {(view) => (
          <>
            <Title>{view.tradeName}</Title>
            <Badge tone="good" text={text('shop.verified', { date: when.date(view.verifiedAt) })} />
            <Stars averageBp={view.ratingAverageBp} count={view.ratingCount} />
            {view.locations.map((branch) => (
              <Card key={branch.id}>
                <Heading>{branch.name}</Heading>
                <Badge
                  tone={branch.openNow ? 'good' : 'calm'}
                  text={text(branch.openNow ? 'shop.open' : 'shop.closed')}
                />
                <Hours hours={branch.hours} />
                <Button kind="plain" label={text('shop.map')} onPress={() => openMap(branch.pin)} />
              </Card>
            ))}
          </>
        )}
      </Loaded>
      <Heading>{text('shop.goods')}</Heading>
      <ProductCards query={products} />
      <Heading>{text('review.title')}</Heading>
      <ReviewList supplierId={supplierId} />
    </Screen>
  );
}
