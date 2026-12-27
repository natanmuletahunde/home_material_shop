import { missingForVerification, type SupplierView } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Text, View } from 'react-native';
import { errorText } from '../../api/errors';
import { useChange, useRefetchOnFocus } from '../../api/queries';
import { Button } from '../../components/Button';
import { Card, Heading, Hint, LinkRow, Loaded, Title } from '../../components/Layout';
import { Notice } from '../../components/TextField';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';
import { submitSupplier, useBranches, useSupplier } from './api';

/** The supplier's status, what is still missing, and the way to every part of the registration. */
export function BusinessSummary() {
  const supplier = useSupplier();
  useRefetchOnFocus(supplier.refetch);
  return <Loaded query={supplier}>{(data) => <Summary supplier={data} />}</Loaded>;
}

function Summary({ supplier }: { supplier: SupplierView }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const branches = useBranches();
  const submit = useChange(submitSupplier);
  const { status, profile, documents, lastReason } = supplier;
  const missing = missingForVerification(
    profile.licence.expiresAt,
    documents.map((document) => document.type),
    branches.data?.length ?? 0,
    new Date(),
  );
  const canSend = status === 'DRAFT' || status === 'CHANGES_NEEDED';
  const count = (value: number | undefined) => (value === undefined ? undefined : String(value));

  return (
    <View className="gap-4">
      <Title>{profile.tradeName}</Title>
      <Card>
        <Heading>{text(`business.status.${status}`)}</Heading>
        <Text className="text-body text-ink">{text(`business.about.${status}`)}</Text>
        {lastReason ? <Notice text={text('business.reason', { reason: lastReason })} /> : null}
        {canSend && branches.data && missing.length > 0 ? (
          <View>
            <Text className="text-small font-semibold text-ink">{text('business.missing')}</Text>
            {missing.map((item) => (
              <Text key={item} className="text-body text-ink">
                • {text(`business.missing.${item}`)}
              </Text>
            ))}
          </View>
        ) : null}
        {canSend ? (
          <Button
            label={text('business.submit')}
            onPress={() => submit.mutate()}
            busy={submit.isPending}
            disabled={!branches.data || missing.length > 0}
          />
        ) : null}
        {submit.error ? <Notice text={errorText(submit.error, text)} /> : null}
      </Card>
      <View className="gap-2">
        <LinkRow
          title={text('business.details')}
          detail={text('business.detailsHint')}
          onPress={() => navigation.navigate('Business')}
        />
        <LinkRow
          title={text('document.title')}
          detail={count(documents.length)}
          onPress={() => navigation.navigate('Documents')}
        />
        <LinkRow
          title={text('branch.title')}
          detail={count(branches.data?.length)}
          onPress={() => navigation.navigate('Branches')}
        />
        <LinkRow
          title={text('payment.title')}
          detail={count(profile.paymentAccounts?.length ?? 0)}
          onPress={() => navigation.navigate('PaymentAccounts')}
        />
        <LinkRow title={text('vehicle.title')} onPress={() => navigation.navigate('Vehicles')} />
        <LinkRow title={text('team.title')} onPress={() => navigation.navigate('Team')} />
      </View>
      {branches.isError ? <Hint>{errorText(branches.error, text)}</Hint> : null}
    </View>
  );
}
