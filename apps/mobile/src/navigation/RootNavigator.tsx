import { DefaultTheme, NavigationContainer, useNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useRef } from 'react';
import { CodeScreen } from '../features/auth/CodeScreen';
import { PhoneScreen } from '../features/auth/PhoneScreen';
import { RegisterScreen } from '../features/auth/RegisterScreen';
import { FailJobScreen, FinishJobScreen, JobScreen } from '../features/driver/JobScreen';
import { useOutboxSender } from '../features/driver/outbox';
import { NoticesScreen } from '../features/messages/NoticesScreen';
import { usePush } from '../features/messages/push';
import { WelcomeScreen } from '../features/onboarding/WelcomeScreen';
import { ComplaintScreen, ComplaintsScreen, NewComplaintScreen } from '../features/orders/ComplaintScreens';
import { OrderScreen } from '../features/orders/OrderScreen';
import { PayScreen } from '../features/orders/PayScreen';
import { RefundsScreen } from '../features/orders/RefundsScreen';
import { ReviewScreen } from '../features/orders/ReviewScreen';
import { CatalogueScreen } from '../features/prices/CatalogueScreen';
import { NewOfferScreen, OfferScreen } from '../features/prices/OfferScreen';
import { ProposeScreen } from '../features/prices/ProposeScreen';
import { StockScreen } from '../features/prices/StockScreen';
import { SalesReportScreen, ShopReviewsScreen } from '../features/sales/ReportScreens';
import { AssignScreen, HandOverScreen, ReturnScreen, ReviseScreen } from '../features/sales/SaleForms';
import { SaleScreen } from '../features/sales/SaleScreen';
import { AddressesScreen, AddressScreen } from '../features/shop/AddressesScreen';
import { CheckoutScreen } from '../features/shop/CheckoutScreen';
import { ProductScreen } from '../features/shop/ProductScreen';
import { CategoryScreen } from '../features/shop/SearchScreen';
import { ShopScreen } from '../features/shop/ShopsScreen';
import { BranchesScreen } from '../features/supplier/BranchesScreen';
import { BranchScreen } from '../features/supplier/BranchScreen';
import { BusinessScreen } from '../features/supplier/BusinessScreen';
import { DocumentsScreen } from '../features/supplier/DocumentsScreen';
import { PaymentAccountsScreen } from '../features/supplier/PaymentAccountsScreen';
import { TeamScreen } from '../features/supplier/TeamScreen';
import { VehiclesScreen } from '../features/supplier/VehiclesScreen';
import { useText } from '../i18n';
import { usePreferences } from '../stores/preferences';
import { RoleTabs } from './RoleTabs';
import type { RootStackParams } from './types';

const Stack = createNativeStackNavigator<RootStackParams>();
const theme = {
  ...DefaultTheme,
  colors: { ...DefaultTheme.colors, primary: '#0F6B4F', background: '#FFFFFF' },
};

export function RootNavigator() {
  const text = useText();
  const onboarded = usePreferences((state) => state.onboarded && state.language !== null);
  const navigation = useNavigationContainerRef<RootStackParams>();
  const container = useRef(navigation);
  usePush(container);
  useOutboxSender();
  return (
    <NavigationContainer ref={navigation} theme={theme} documentTitle={{ formatter: () => text('app.name') }}>
      <Stack.Navigator
        screenOptions={{ title: '', headerBackTitle: text('common.back'), headerShadowVisible: false }}
      >
        {onboarded ? (
          <>
            <Stack.Screen name="Tabs" component={RoleTabs} options={{ headerShown: false }} />
            <Stack.Screen name="Phone" component={PhoneScreen} />
            <Stack.Screen name="Code" component={CodeScreen} />
            <Stack.Screen name="Register" component={RegisterScreen} />
            <Stack.Screen name="Business" component={BusinessScreen} />
            <Stack.Screen name="PaymentAccounts" component={PaymentAccountsScreen} />
            <Stack.Screen name="Documents" component={DocumentsScreen} />
            <Stack.Screen name="Branches" component={BranchesScreen} />
            <Stack.Screen name="Branch" component={BranchScreen} />
            <Stack.Screen name="Vehicles" component={VehiclesScreen} />
            <Stack.Screen name="Team" component={TeamScreen} />
            <Stack.Screen name="Catalogue" component={CatalogueScreen} />
            <Stack.Screen name="Propose" component={ProposeScreen} />
            <Stack.Screen name="NewOffer" component={NewOfferScreen} />
            <Stack.Screen name="Offer" component={OfferScreen} />
            <Stack.Screen name="Stock" component={StockScreen} />
            <Stack.Screen name="Category" component={CategoryScreen} />
            <Stack.Screen name="Product" component={ProductScreen} />
            <Stack.Screen name="Shop" component={ShopScreen} />
            <Stack.Screen name="Checkout" component={CheckoutScreen} />
            <Stack.Screen name="Addresses" component={AddressesScreen} />
            <Stack.Screen name="Address" component={AddressScreen} />
            <Stack.Screen name="Order" component={OrderScreen} />
            <Stack.Screen name="Pay" component={PayScreen} />
            <Stack.Screen name="Review" component={ReviewScreen} />
            <Stack.Screen name="NewComplaint" component={NewComplaintScreen} />
            <Stack.Screen name="Complaint" component={ComplaintScreen} />
            <Stack.Screen name="Complaints" component={ComplaintsScreen} />
            <Stack.Screen name="Refunds" component={RefundsScreen} />
            <Stack.Screen name="Notices" component={NoticesScreen} />
            <Stack.Screen name="Sale" component={SaleScreen} />
            <Stack.Screen name="Revise" component={ReviseScreen} />
            <Stack.Screen name="Assign" component={AssignScreen} />
            <Stack.Screen name="HandOver" component={HandOverScreen} />
            <Stack.Screen name="Return" component={ReturnScreen} />
            <Stack.Screen name="SalesReport" component={SalesReportScreen} />
            <Stack.Screen name="ShopReviews" component={ShopReviewsScreen} />
            <Stack.Screen name="Job" component={JobScreen} />
            <Stack.Screen name="FinishJob" component={FinishJobScreen} />
            <Stack.Screen name="FailJob" component={FailJobScreen} />
          </>
        ) : (
          <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}
