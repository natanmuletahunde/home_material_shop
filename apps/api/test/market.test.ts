import type { OfferComparison, ProductCard, PublicLocation } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeCategory, makeItem, openShop, patchOffer, terms } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import { toMondayMorning } from './order-helpers';
import { approvedSupplier, as, decide, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
  toMondayMorning(api);
});
afterAll(stopApi);

const products = async (query: string): Promise<ProductCard[]> => {
  const response = await api.call('get', `/products?${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.items;
};
const offers = async (productId: string, query: string): Promise<OfferComparison[]> => {
  const response = await api.call('get', `/products/${productId}/offers?${query}`);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body.items;
};
const site = 'lat=9.03&lng=38.8';

describe('search', () => {
  it('finds items by the start of a word, in both languages, with the lowest price', async () => {
    const shop = await openShop(api);
    const name = { en: 'Zebra cement', am: 'ዜብራ ሲሚንቶ' };
    const productId = await makeItem(api, shop.admin, shop.categoryId, { name, searchWords: ['siminto'] });
    const second = await approvedSupplier(api, shop.admin);
    for (const [seller, price] of [
      [shop, 200_000],
      [second, 190_000],
    ] as const) {
      const body = terms(productId, seller.locationId, { price });
      expect((await as(api, seller.owner, 'post', '/supplier/offers', body)).status).toBe(201);
    }
    for (const q of ['zeb', 'cement zebra', 'ዜብ', 'simin']) {
      const [card] = await products(`q=${encodeURIComponent(q)}`);
      expect([card?.name.en, card?.offerCount, card?.fromPrice], q).toEqual(['Zebra cement', 2, 190_000]);
    }
    expect(await products('q=nothinglikethis')).toEqual([]);
  });

  it('filters by category, place and rating, and sorts by price and distance', async () => {
    const shop = await openShop(api, { offer: { price: 150_000 } });
    const cheap = await makeItem(api, shop.admin, shop.categoryId);
    const body = terms(cheap, shop.locationId, { price: 100_000 });
    expect((await as(api, shop.owner, 'post', '/supplier/offers', body)).status).toBe(201);
    const unsold = await makeItem(api, shop.admin, shop.categoryId);
    const inCategory = `categoryId=${shop.categoryId}`;

    const byPrice = (await products(`${inCategory}&sort=PRICE`)).map((card) => card.id);
    expect(byPrice).toEqual([cheap, shop.productId, unsold]);
    expect(await products(`${inCategory}&sort=DISTANCE&${site}`)).toHaveLength(3);
    expect(await products(`${inCategory}&availableOnly=true`)).toHaveLength(2);
    expect(await products(`${inCategory}&city=addis%20ababa`)).toHaveLength(2);
    expect(await products(`${inCategory}&city=Hawassa`)).toHaveLength(0);
    expect(await products(`${inCategory}&minRating=4`)).toHaveLength(0);
    const ofShop = await products(`supplierId=${shop.id}`);
    expect(ofShop.map((card) => card.id).sort()).toEqual([cheap, shop.productId].sort());

    const first = (await api.call('get', `/products?${inCategory}&limit=2`)).body;
    const rest = (await api.call('get', `/products?${inCategory}&limit=2&cursor=${first.nextCursor}`)).body;
    expect([first.items.length, rest.items.length, rest.nextCursor]).toEqual([2, 1, undefined]);
    expect((await api.call('get', '/products?cursor=x')).status).toBe(400);
  });

  it('stops counting a price that has expired and a shop that was suspended', async () => {
    const shop = await openShop(api);
    const count = async () => (await products(`categoryId=${shop.categoryId}`))[0]?.offerCount;
    expect(await count()).toBe(1);
    await decide(api, shop.admin, shop.id, { decision: 'SUSPEND', reason: 'Test' });
    expect(await count()).toBe(0);
    expect(await offers(shop.productId, 'qty=10000&unit=QUINTAL')).toEqual([]);
  });
});

describe('comparison', () => {
  it('compares different units and shows the price including delivery', async () => {
    const shop = await openShop(api);
    const other = await approvedSupplier(api, shop.admin);
    // Bags: two bags are one quintal. Each is cheaper per quintal than the other shop.
    const bags = terms(shop.productId, other.locationId, {
      unit: 'BAG_50KG',
      comparisonFactor: 500,
      price: 98_000,
      weightGramsPerUnit: 50_000,
      volumeLitresPerUnit: 35,
      minQty: 1000,
      openingStock: 500_000,
    });
    expect((await as(api, other.owner, 'post', '/supplier/offers', bags)).status).toBe(201);
    const rows = await offers(shop.productId, `qty=10000&unit=QUINTAL&${site}`);
    expect(rows.map((row) => [row.supplierId, row.unit, row.qty, row.comparisonPrice])).toEqual([
      [other.id, 'BAG_50KG', 20_000, 196_000],
      [shop.id, 'QUINTAL', 10_000, 198_000],
    ]);
    const [best] = rows;
    // 4.9 km in a straight line, times 1.4, rounded up: 7 km. 800 + 7 x 60 birr.
    expect([best?.distanceKm, best?.deliveryFee, best?.deliveredTotal]).toEqual([7, 122_000, 2_082_000]);
    expect([best?.orderable, best?.deliveryIsEstimate]).toEqual([true, true]);
  });

  it('says why an offer cannot be ordered or delivered', async () => {
    const shop = await openShop(api);
    const reasonFor = async (query: string) => {
      const [row] = await offers(shop.productId, query);
      return [row?.orderable, row?.reason];
    };
    expect(await reasonFor(`qty=200000&unit=QUINTAL&${site}`)).toEqual([false, 'OUT_OF_STOCK']);
    // Hawassa is far beyond the 40 km of this shop, but the goods can still be collected.
    expect(await reasonFor('qty=10000&unit=QUINTAL&lat=7.05&lng=38.47')).toEqual([true, 'NO_DELIVERY']);
    const [small] = await offers(shop.productId, 'qty=1000&unit=QUINTAL');
    expect(small?.qty).toBe(5000);
    expect(await offers(shop.productId, 'qty=1000&unit=ROLL')).toEqual([]);
    await patchOffer(api, shop.owner, shop.offer.id, { active: false });
    expect(await offers(shop.productId, 'qty=10000&unit=QUINTAL')).toEqual([]);
    expect((await api.call('get', '/products/0123456789abcdef01234567/offers?qty=1&unit=KG')).status).toBe(
      404,
    );
  });
});

describe('shops nearby', () => {
  const near = async (query: string): Promise<PublicLocation[]> =>
    (await api.call('get', `/suppliers?limit=50&${query}`)).body.items;

  it('shows approved shops around a place, nearest first', async () => {
    const shop = await openShop(api);
    const found = await near(`${site}&radiusKm=10`);
    expect(found.some((entry) => entry.supplierId === shop.id && entry.openNow)).toBe(true);
    expect(await near('lat=7.05&lng=38.47&radiusKm=20')).toEqual([]);
    expect((await near(`categoryId=${shop.categoryId}`)).map((entry) => entry.supplierId)).toEqual([shop.id]);
    const empty = await makeCategory(api, await person(api, 'admin'));
    expect(await near(`categoryId=${empty}`)).toEqual([]);
  });
});
