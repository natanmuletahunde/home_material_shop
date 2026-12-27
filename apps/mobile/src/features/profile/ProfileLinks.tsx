import type { Role } from '@hm/shared';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { View } from 'react-native';
import { LinkRow } from '../../components/Layout';
import { useText } from '../../i18n';
import type { RootStackParams } from '../../navigation/types';

/** Everything that has no tab of its own, depending on the role in use. */
export function ProfileLinks({ role }: { role: Role }) {
  const text = useText();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParams>>();
  const isShop = role === 'supplier_owner' || role === 'supplier_staff';
  return (
    <View className="gap-2">
      <LinkRow title={text('notices.title')} onPress={() => navigation.navigate('Notices')} />
      {role === 'customer' ? (
        <LinkRow title={text('address.title')} onPress={() => navigation.navigate('Addresses')} />
      ) : null}
      {role === 'driver' ? null : (
        <>
          <LinkRow title={text('complaint.list')} onPress={() => navigation.navigate('Complaints')} />
          <LinkRow title={text('refund.title')} onPress={() => navigation.navigate('Refunds')} />
        </>
      )}
      {isShop ? (
        <LinkRow title={text('review.title')} onPress={() => navigation.navigate('ShopReviews')} />
      ) : null}
      {role === 'supplier_owner' ? (
        <LinkRow title={text('report.title')} onPress={() => navigation.navigate('SalesReport')} />
      ) : null}
    </View>
  );
}
