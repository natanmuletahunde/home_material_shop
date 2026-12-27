import type { CategoryView, OfferView, Page, ProductView } from '@hm/shared';
import { useSession } from '../src/stores/session';
import { en, openAsGuest, press, tab } from './app-driver';
import { tokens } from './fake-api';
import { branch, draft, id, owner } from './supplier-data';

/** Made-up test data. Names and prices describe no real product or shop. */
export const page = <T>(items: T[], nextCursor?: string): Page<T> => ({
  items,
  ...(nextCursor ? { nextCursor } : {}),
});
export const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

export const cement: CategoryView = {
  id: id('1'),
  slug: 'test-cement',
  category: {
    name: { en: 'Test cement', am: 'የሙከራ ሲሚንቶ' },
    comparisonUnit: 'QUINTAL',
    sellingUnits: ['QUINTAL', 'BAG_50KG'],
    priceValidHours: 24,
    nonCashOnly: false,
    sortOrder: 1,
    active: true,
  },
};
export const steel: CategoryView = {
  id: id('2'),
  slug: 'test-steel',
  category: {
    ...cement.category,
    name: { en: 'Test steel', am: 'የሙከራ ብረት' },
    comparisonUnit: 'KG',
    sellingUnits: ['BAR'],
  },
};
export const product = (letter: string, name: string, categoryId = cement.id): ProductView => ({
  id: id(letter),
  status: 'ACTIVE',
  product: { categoryId, name: { en: name, am: name }, attributes: {} },
  imageUrls: [],
});
export const offer: OfferView = {
  id: id('d'),
  productName: { en: 'Test cement 42.5', am: 'የሙከራ ሲሚንቶ 42.5' },
  comparisonUnit: 'QUINTAL',
  offer: {
    productId: id('9'),
    locationId: branch.id,
    unit: 'QUINTAL',
    price: 198_000,
    vatRateBp: 0,
    minQty: 5000,
    stepQty: 1000,
    weightGramsPerUnit: 100_000,
    volumeLitresPerUnit: 70,
    comparisonFactor: 1000,
    stockMode: 'COUNTED',
  },
  confirmedAt: inHours(-2),
  validUntil: inHours(22),
  active: true,
  hidden: false,
  stock: { onHand: 100_000, reserved: 20_000, available: 80_000, lowStock: 10_000 },
};

export const basics = {
  'get /supplier/profile': draft,
  'get /supplier/locations': [branch],
  'get /categories': [cement, steel],
  'get /supplier/products': page([]),
  'get /supplier/inventory': page([]),
  'get /supplier/offers': page([offer]),
  [`get /supplier/offers/${offer.id}`]: offer,
};

export async function openPrices(role: 'supplier_owner' | 'supplier_staff' = 'supplier_owner') {
  const roles = [{ role: 'customer' as const }, { role, supplierId: id('b') }];
  await useSession.getState().signIn(tokens(1, { ...owner, roles }));
  await useSession.getState().setActiveRole(role);
  await openAsGuest();
  await press(tab(en['tabs.prices']));
}
