import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { Text } from 'react-native';
import { errorText } from '../../api/errors';
import { refreshAll, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Choice } from '../../components/Choice';
import { Card, Hint, Loaded, Title } from '../../components/Layout';
import { MoreButton } from '../../components/MoreButton';
import { Screen } from '../../components/Screen';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { useBranches } from '../supplier/api';
import { confirmPrices, useOffers } from './api';
import { OfferCard } from './OfferCard';

/** Prices and stock of one branch at a time (S-06). */
export function PricesScreen() {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const branches = useBranches();
  const [chosen, setChosen] = useState<string | null>(null);
  const locationId = branches.data?.find((branch) => branch.id === chosen)?.id ?? branches.data?.[0]?.id;
  useRefetchOnFocus(branches.refetch);

  return (
    <Screen
      action={
        locationId ? (
          <Button
            label={text('prices.add')}
            onPress={() => navigation.navigate('Catalogue', { locationId })}
          />
        ) : null
      }
    >
      <Title>{text('tabs.prices')}</Title>
      <Loaded query={branches}>
        {(data) =>
          locationId ? (
            <>
              {data.length > 1 ? (
                <Choice
                  label={text('prices.branch')}
                  value={locationId}
                  options={data.map((branch) => ({ value: branch.id, label: branch.location.name }))}
                  onChange={setChosen}
                />
              ) : null}
              <BranchPrices key={locationId} locationId={locationId} />
            </>
          ) : (
            <Hint>{text('prices.noBranch')}</Hint>
          )
        }
      </Loaded>
    </Screen>
  );
}

function BranchPrices({ locationId }: { locationId: string }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const offers = useOffers({ locationId });
  useRefetchOnFocus(offers.refetch);
  const confirm = useMutation({
    mutationFn: () => confirmPrices({ locationId }),
    onSettled: refreshAll,
  });
  return (
    <Loaded query={offers}>
      {(data) =>
        data.length === 0 ? (
          <Hint>{text('prices.none')}</Hint>
        ) : (
          <>
            {data.some((view) => view.active) ? (
              <Card>
                <Hint>{text('prices.confirmAbout')}</Hint>
                <Button
                  kind="plain"
                  label={text('prices.confirmAll')}
                  onPress={() => confirm.mutate()}
                  busy={confirm.isPending}
                />
                {confirm.data ? (
                  <Text accessibilityLiveRegion="polite" className="text-small text-ink">
                    {text('prices.confirmed', { count: confirm.data.confirmed })}
                  </Text>
                ) : null}
                {confirm.error ? <Notice text={errorText(confirm.error, text)} /> : null}
              </Card>
            ) : null}
            {data.map((view) => (
              <OfferCard
                key={view.id}
                view={view}
                onPress={() => navigation.navigate('Offer', { offerId: view.id })}
              />
            ))}
            <MoreButton query={offers} />
          </>
        )
      }
    </Loaded>
  );
}
