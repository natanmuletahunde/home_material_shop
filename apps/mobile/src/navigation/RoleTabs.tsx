import type { Role, TranslationKey } from '@hm/shared';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import type { ComponentType } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '../components/Info';
import { JobHistoryScreen, JobsScreen } from '../features/driver/JobsScreen';
import { OrdersScreen } from '../features/orders/OrdersScreen';
import { PricesScreen } from '../features/prices/PricesScreen';
import { TodayScreen } from '../features/prices/TodayScreen';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { SalesScreen } from '../features/sales/SalesScreen';
import { CartScreen } from '../features/shop/CartScreen';
import { HomeScreen } from '../features/shop/HomeScreen';
import { SearchScreen } from '../features/shop/SearchScreen';
import { useText } from '../i18n';
import { useSession } from '../stores/session';

interface Tab {
  title: TranslationKey;
  screen: ComponentType;
  icon: IconName;
}

const customerTabs: readonly Tab[] = [
  { title: 'tabs.home', screen: HomeScreen, icon: 'home-outline' },
  { title: 'tabs.search', screen: SearchScreen, icon: 'magnify' },
  { title: 'tabs.cart', screen: CartScreen, icon: 'cart-outline' },
  { title: 'tabs.orders', screen: OrdersScreen, icon: 'clipboard-list-outline' },
  { title: 'tabs.profile', screen: ProfileScreen, icon: 'account-outline' },
];
const supplierTabs: readonly Tab[] = [
  { title: 'tabs.today', screen: TodayScreen, icon: 'bell-outline' },
  { title: 'tabs.orders', screen: SalesScreen, icon: 'clipboard-list-outline' },
  { title: 'tabs.prices', screen: PricesScreen, icon: 'tag-outline' },
  { title: 'tabs.business', screen: ProfileScreen, icon: 'store-outline' },
];
const driverTabs: readonly Tab[] = [
  { title: 'tabs.jobs', screen: JobsScreen, icon: 'truck-outline' },
  { title: 'tabs.history', screen: JobHistoryScreen, icon: 'history' },
  { title: 'tabs.profile', screen: ProfileScreen, icon: 'account-outline' },
];

export function tabsFor(role: Role): readonly Tab[] {
  if (role === 'supplier_owner' || role === 'supplier_staff') return supplierTabs;
  return role === 'driver' ? driverTabs : customerTabs;
}

const Tabs = createBottomTabNavigator();

export function RoleTabs() {
  const text = useText();
  const role = useSession((state) => state.activeRole);
  const tabs = tabsFor(role);
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs.Navigator
      key={tabs[0]?.title}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: '#0F6B4F',
        tabBarInactiveTintColor: '#57534E',
        // Amharic letters are taller than the standard bar allows.
        tabBarStyle: { height: 62 + bottom, paddingTop: 4 },
        tabBarLabelStyle: { fontSize: 12, lineHeight: 18, fontWeight: '600' },
      }}
    >
      {tabs.map((tab) => (
        <Tabs.Screen
          key={tab.title}
          name={tab.title}
          component={tab.screen}
          options={{
            title: text(tab.title),
            tabBarIcon: ({ color, size }) => <Icon name={tab.icon} color={String(color)} size={size} />,
          }}
        />
      ))}
    </Tabs.Navigator>
  );
}
