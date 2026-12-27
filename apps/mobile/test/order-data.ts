import type {
  AddressView,
  CartView,
  DeliveryView,
  OfferComparison,
  OrderView,
  PublicLocation,
  QuoteView,
  Role,
  SupplierOrderView,
} from '@hm/shared';
import { usePlace } from '../src/stores/place';
import { useSession } from '../src/stores/session';
import { openAsGuest, press, tab } from './app-driver';
import { person, tokens } from './fake-api';
import { inHours } from './price-data';
import { id } from './supplier-data';

/** Made-up test data. No real shop, person or price is described here. */
const week = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 0, to: 1440 }));
export const shopPlace: PublicLocation = {
  id: id('c'),
  supplierId: id('b'),
  supplierName: 'Test Materials',
  name: 'Main branch',
  pin: { lat: 9.01, lng: 38.76 },
  openNow: true,
  hours: week,
};
export const site: AddressView = {
  id: id('5'),
  address: {
    label: 'Test site',
    city: 'Addis Ababa',
    landmark: 'Behind the test school',
    phone: '+251911222333',
    pin: { lat: 9.03, lng: 38.8 },
  },
};
export const comparison: OfferComparison = {
  offerId: id('d'),
  supplierId: id('b'),
  supplierName: 'Test Materials',
  locationId: id('c'),
  locationName: 'Main branch',
  distanceKm: 7,
  ratingAverageBp: 45_000,
  ratingCount: 2,
  qty: 10_000,
  minQty: 5000,
  stepQty: 1000,
  unit: 'QUINTAL',
  unitPrice: 198_000,
  comparisonPrice: 198_000,
  vatRateBp: 1500,
  deliveryFee: 122_000,
  deliveredTotal: 2_102_000,
  deliveryIsEstimate: true,
  confirmedAt: inHours(-2),
  orderable: true,
};
export const cart: CartView = {
  groups: [
    {
      locationId: id('c'),
      supplierId: id('b'),
      supplierName: 'Test Materials',
      locationName: 'Main branch',
      deliveryOffered: true,
      hours: week,
      subtotal: 1_980_000,
      lines: [
        {
          itemId: id('7'),
          offerId: id('d'),
          name: { en: 'Test cement 42.5', am: 'የሙከራ ሲሚንቶ' },
          qty: 10_000,
          unit: 'QUINTAL',
          unitPrice: 198_000,
          lineTotal: 1_980_000,
          minQty: 5000,
          stepQty: 1000,
        },
      ],
    },
  ],
  total: 1_980_000,
};
export const quote: QuoteView = {
  quoteHash: 'a'.repeat(64),
  groups: [
    {
      locationId: id('c'),
      supplierName: 'Test Materials',
      method: 'DELIVERY',
      lines: cart.groups[0]?.lines ?? [],
      distanceKm: 7,
      vehicleClass: 'LIGHT',
      trips: 1,
      deliveryFee: 122_000,
      deliveryIsEstimate: true,
      items: 1_980_000,
      vat: 258_261,
      total: 2_102_000,
      cashAllowed: 2_102_000,
    },
  ],
  total: 2_102_000,
  warnings: ['DISTANCE_ESTIMATED'],
};
export const part = (change: Partial<SupplierOrderView> = {}): SupplierOrderView => ({
  id: id('e'),
  orderId: id('f'),
  number: 'HM-270101-00001-A',
  status: 'PENDING_SUPPLIER',
  version: 3,
  supplierId: id('b'),
  supplierName: 'Test Materials',
  pickup: shopPlace,
  items: [
    {
      offerId: id('d'),
      name: { en: 'Test cement 42.5', am: 'የሙከራ ሲሚንቶ' },
      unit: 'QUINTAL',
      qty: 10_000,
      unitPrice: 198_000,
      vatRateBp: 1500,
      lineTotal: 1_980_000,
    },
  ],
  itemsTotal: 1_980_000,
  vat: 258_261,
  deliveryFee: 122_000,
  total: 2_102_000,
  amountDue: 2_102_000,
  paid: 0,
  method: 'DELIVERY',
  vehicleClass: 'LIGHT',
  trips: 1,
  deliveryIsEstimate: true,
  windowStart: inHours(24),
  windowEnd: inHours(28),
  paymentMethod: 'CASH',
  plannedCash: 2_102_000,
  createdAt: inHours(-1),
  needsCustomerConfirmation: false,
  reviewed: false,
  disputed: false,
  cancelRequested: false,
  dropArea: 'Yeka',
  history: [{ to: 'PENDING_SUPPLIER', role: 'customer', at: inHours(-1) }],
  ...change,
});
export const order = (change: Partial<SupplierOrderView> = {}): OrderView => ({
  id: id('f'),
  number: 'HM-270101-00001',
  status: 'AWAITING_CONFIRMATION',
  total: 2_102_000,
  address: site.address,
  supplierOrders: [part(change)],
  createdAt: inHours(-1),
});
export const job: DeliveryView = {
  id: id('8'),
  supplierOrderId: id('e'),
  status: 'ARRIVED',
  pickup: shopPlace,
  dropOff: site.address,
  items: part().items,
  amountDue: 2_102_000,
  cashAllowed: 2_102_000,
  windowStart: inHours(1),
  windowEnd: inHours(4),
  needsCustomerConfirmation: false,
  orderNumber: 'HM-270101-00001-A',
  attempt: 1,
  trips: 1,
  driverId: person.id,
  driverName: 'Abebe',
  vehicleId: id('6'),
  vehiclePlate: '3-A10000',
  codeBlocked: false,
};

/** Opens the app in one role, with a delivery place already chosen. */
export async function openAs(role: Role, tabName: string) {
  const roles = [{ role, ...(role === 'customer' ? {} : { supplierId: id('b') }) }];
  await useSession.getState().signIn(tokens(1, { ...person, roles }));
  await useSession.getState().setActiveRole(role);
  await usePlace.getState().choose({ label: 'Test site', pin: site.address.pin, addressId: site.id });
  await openAsGuest();
  await press(tab(tabName));
}
