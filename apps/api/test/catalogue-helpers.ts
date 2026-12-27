import { randomUUID } from 'node:crypto';
import type {
  CategoryInput,
  OfferInput,
  OfferPatch,
  OfferView,
  ProductInput,
  StockCount,
  SupplierInput,
} from '@hm/shared';
import { expect } from 'vitest';
import type { TestApi } from './helpers';
import { approvedSupplier, as, type Person, person, type TestSupplier } from './supplier-helpers';

/** Made-up test data. No real item, price or shop is described here. */
let number = 0;
const next = () => String(++number);

export const category = (change: Partial<CategoryInput> = {}): CategoryInput => {
  const name = `Test category ${next()}`;
  return {
    name: { en: name, am: name },
    comparisonUnit: 'QUINTAL',
    sellingUnits: ['QUINTAL', 'BAG_50KG'],
    priceValidHours: 24,
    nonCashOnly: false,
    sortOrder: 0,
    active: true,
    ...change,
  };
};
export const item = (categoryId: string, change: Partial<ProductInput> = {}): ProductInput => {
  const name = `Test item ${next()}`;
  return { categoryId, name: { en: name, am: name }, attributes: {}, ...change };
};

export async function makeCategory(api: TestApi, admin: Person, change?: Partial<CategoryInput>) {
  const response = await as(api, admin, 'post', '/admin/categories', category(change));
  expect(response.status).toBe(201);
  return response.body.id as string;
}
export async function makeItem(
  api: TestApi,
  admin: Person,
  categoryId: string,
  change?: Partial<ProductInput>,
) {
  const response = await as(api, admin, 'post', '/admin/products', item(categoryId, change));
  expect(response.status).toBe(201);
  return response.body.id as string;
}

export const terms = (productId: string, locationId: string, change: Partial<OfferInput> = {}) => ({
  productId,
  locationId,
  unit: 'QUINTAL' as const,
  comparisonFactor: 1000,
  price: 198_000,
  vatRateBp: 1500 as const,
  minQty: 5000,
  stepQty: 1000,
  weightGramsPerUnit: 100_000,
  volumeLitresPerUnit: 70,
  stockMode: 'COUNTED' as const,
  openingStock: 100_000,
  ...change,
});

export interface Shop extends TestSupplier {
  admin: Person;
  categoryId: string;
  productId: string;
  offer: OfferView;
}
/** An approved shop that sells one counted item: 100 quintals at 1,980 birr. */
export async function openShop(
  api: TestApi,
  { profile, offer }: { profile?: Partial<SupplierInput>; offer?: Partial<OfferInput> } = {},
): Promise<Shop> {
  const admin = await person(api, 'admin');
  const supplier = await approvedSupplier(api, admin, profile);
  const categoryId = await makeCategory(api, admin);
  const productId = await makeItem(api, admin, categoryId);
  const created = await as(
    api,
    supplier.owner,
    'post',
    '/supplier/offers',
    terms(productId, supplier.locationId, offer),
  );
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return { ...supplier, admin, categoryId, productId, offer: created.body };
}

export async function patchOffer(api: TestApi, who: Person, id: string, patch: OfferPatch) {
  return api.call('patch', `/supplier/offers/${id}`, { token: await who.token(), body: patch });
}
export const adjust = (
  api: TestApi,
  who: Person,
  offerId: string,
  onHandDelta: number,
  key: string = randomUUID(),
  reason = 'Counted again',
) =>
  as(
    api,
    who,
    'post',
    `/supplier/inventory/${offerId}/adjustments`,
    { onHandDelta, reason },
    { 'Idempotency-Key': key },
  );
export async function stockOf(api: TestApi, who: Person, offerId: string): Promise<StockCount> {
  return (await as(api, who, 'get', `/supplier/offers/${offerId}`)).body.stock;
}
/** A worker of the shop who may only see the given branches. */
export async function staffOf(api: TestApi, owner: Person, locationIds: string[]): Promise<Person> {
  const worker = await person(api);
  const invite = { phone: worker.phone, role: 'supplier_staff', locationIds };
  const { body } = await as(api, owner, 'post', '/supplier/members', invite);
  const answer = await as(api, worker, 'post', `/me/invitations/${body.id}`, { accept: true });
  expect(answer.status).toBe(200);
  worker.acting = 'supplier_staff';
  return worker;
}
