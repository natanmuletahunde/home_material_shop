import { formatQty, localText, type OfferView, type StockView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { currentLanguage, useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { NoticeRow } from '../messages/NoticeRow';
import { WaitingOrders } from '../sales/SalesScreen';
import { useLowStock, useOffers } from './api';
import { OfferCard } from './OfferCard';

/** What needs attention now (S-01). */
export function TodayScreen() {
  const text = useText();
  const expired = useOffers({ state: 'EXPIRED' });
  const expiring = useOffers({ state: 'EXPIRING' });
  const low = useLowStock();
  useRefetchOnFocus(expired.refetch);
  useRefetchOnFocus(expiring.refetch);
  useRefetchOnFocus(low.refetch);
  return (
    <Screen>
      <Title>{text('tabs.today')}</Title>
      <NoticeRow />
      <WaitingOrders />
      <Loaded query={expired}>
        {(old) => (
          <Loaded query={expiring}>
            {(soon) => (
              <Loaded query={low}>
                {(running) =>
                  old.length + soon.length + running.length === 0 ? (
                    <Hint>{text('today.good')}</Hint>
                  ) : (
                    <>
                      {/* A price can expire between the two answers, and would then be in both. */}
                      <PricesToConfirm
                        offers={[...old, ...soon.filter((view) => !old.some(({ id }) => id === view.id))]}
                      />
                      <MoreButton query={expired.hasNextPage ? expired : expiring} />
                      <LowStock items={running} />
                      <MoreButton query={low} />
                    </>
                  )
                }
              </Loaded>
            )}
          </Loaded>
        )}
      </Loaded>
    </Screen>
  );
}

function PricesToConfirm({ offers }: { offers: OfferView[] }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  if (offers.length === 0) return null;
  return (
    <>
      <Heading>{text('today.prices')}</Heading>
      <Button
        label={text('today.open')}
        onPress={() => navigation.navigate('Tabs', { screen: 'tabs.prices' })}
      />
      {offers.map((view) => (
        <OfferCard
          key={view.id}
          view={view}
          onPress={() => navigation.navigate('Offer', { offerId: view.id })}
        />
      ))}
    </>
  );
}

function LowStock({ items }: { items: StockView[] }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  if (items.length === 0) return null;
  return (
    <>
      <Heading>{text('today.low')}</Heading>
      {items.map(({ offerId, productName, unit, count }) => (
        <LinkRow
          key={offerId}
          title={localText(productName, currentLanguage())}
          detail={text('offer.low', { qty: formatQty(count.available), unit: text(`unit.${unit}`) })}
          onPress={() => navigation.navigate('Stock', { offerId })}
        />
      ))}
    </>
  );
}
