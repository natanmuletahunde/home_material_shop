import type { OfferInput, OfferView } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PriceHistory } from '../src/modules/offers/offer.models';
import { findOrderProblem } from '../src/modules/offers/orderable';
import {
  adjust,
  category,
  makeCategory,
  makeItem,
  openShop,
  patchOffer,
  type Shop,
  staffOf,
  terms,
} from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import { allChecks, as, branch, completeSupplier, decide, type Person, person } from './supplier-helpers';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(stopApi);

const HOUR = 3600;
const sell = (who: Person, input: object) => as(api, who, 'post', '/supplier/offers', input);
const problem = (shop: Shop, qty = 5000) => findOrderProblem(api.deps, shop.offer.id, qty);
const confirm = (who: Person, locationId: string, offerIds?: string[]) =>
  as(api, who, 'post', '/supplier/offers/confirm-prices', { locationId, ...(offerIds && { offerIds }) });
const read = async (who: Person, id: string): Promise<OfferView> =>
  (await as(api, who, 'get', `/supplier/offers/${id}`)).body;

describe('selling an item', () => {
  it('shows price, tax, confirmation time and stock', async () => {
    const shop = await openShop(api);
    const now = api.deps.now().getTime();
    expect(shop.offer).toMatchObject({
      offer: { price: 198_000, vatRateBp: 1500, unit: 'QUINTAL' },
      comparisonUnit: 'QUINTAL',
      active: true,
      hidden: false,
      stock: { onHand: 100_000, reserved: 0, available: 100_000, lowStock: 0 },
    });
    expect(Math.abs(Date.parse(shop.offer.confirmedAt) - now)).toBeLessThan(5000);
    expect(Date.parse(shop.offer.validUntil) - Date.parse(shop.offer.confirmedAt)).toBe(24 * HOUR * 1000);
  });

  it('is possible once for each item, branch and unit, also for two requests at once', async () => {
    const { owner, productId, locationId } = await openShop(api);
    expect((await sell(owner, terms(productId, locationId))).body.code).toBe('ALREADY_EXISTS');
    const bag = terms(productId, locationId, {
      unit: 'BAG_50KG',
      comparisonFactor: 500,
      weightGramsPerUnit: 50_000,
    });
    const answers = await Promise.all([sell(owner, bag), sell(owner, bag)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([201, 409]);
  });

  it.each<[string, Partial<OfferInput>, string]>([
    ['a unit the category does not have', { unit: 'PIECE', vatRateBp: 0 }, 'unit'],
    ['a quintal that is not 100 kg', { weightGramsPerUnit: 90_000, vatRateBp: 0 }, 'weightGramsPerUnit'],
    ['a factor that makes it look cheaper', { comparisonFactor: 2000, vatRateBp: 0 }, 'comparisonFactor'],
    ['VAT without a registration', {}, 'vatRateBp'],
  ])('refuses %s', async (_name, change, field) => {
    const shop = await sharedShop();
    const productId = await makeItem(api, shop.admin, shop.categoryId);
    const { status, body } = await sell(shop.owner, terms(productId, shop.locationId, change));
    expect(status).toBe(400);
    expect(body.fields.map((entry: { path: string }) => entry.path)).toContain(field);
  });

  it('refuses a truckload without its volume', async () => {
    const shop = await sharedShop();
    const id = await makeCategory(api, shop.admin, {
      comparisonUnit: 'M3',
      sellingUnits: ['M3', 'TRUCKLOAD'],
    });
    const productId = await makeItem(api, shop.admin, id);
    const load = (volumeLitresPerUnit: number, comparisonFactor: number) =>
      sell(
        shop.owner,
        terms(productId, shop.locationId, {
          unit: 'TRUCKLOAD',
          vatRateBp: 0,
          weightGramsPerUnit: 16_000_000,
          volumeLitresPerUnit,
          comparisonFactor,
          stockMode: 'CONFIRM_ON_ORDER',
        }),
      );
    expect((await load(0, 1000)).body.fields[0].path).toBe('volumeLitresPerUnit');
    expect((await load(10_000, 12_000)).body.fields[0].path).toBe('comparisonFactor');
    const made = await load(10_000, 10_000);
    expect(made.status).toBe(201);
    expect(made.body.stock).toBeUndefined();
  });

  it('needs a licence that covers the goods, and stops when the licence no longer does (VER-03)', async () => {
    const shop = await openShop(api);
    const rule = category({ requiredLicence: ['Cement trade', 'ሲሚንቶ'] });
    const path = `/admin/categories/${shop.categoryId}`;
    expect((await as(api, shop.admin, 'put', path, rule)).status).toBe(200);
    expect(await problem(shop)).toBe('UNAVAILABLE');
    const productId = await makeItem(api, shop.admin, shop.categoryId);
    const input = terms(productId, shop.locationId);
    expect((await sell(shop.owner, input)).body.code).toBe('LICENCE_NEEDED');

    const licence = { ...shop.profile.licence, categories: ['Steel', 'cement TRADE'] };
    await as(api, shop.owner, 'put', '/supplier/profile', { ...shop.profile, licence });
    expect((await sell(shop.owner, input)).status).toBe(201);
    // Still not for sale: a changed licence has to be checked first.
    expect(await problem(shop)).toBe('UNAVAILABLE');
  });

  it('is possible before the approval, but not after a rejection', async () => {
    const admin = await person(api, 'admin');
    const { owner, id, locationId } = await completeSupplier(api);
    const categoryId = await makeCategory(api, admin);
    const early = await sell(owner, terms(await makeItem(api, admin, categoryId), locationId));
    expect(early.status).toBe(201);
    expect(await findOrderProblem(api.deps, early.body.id, 5000)).toBe('UNAVAILABLE');
    await as(api, owner, 'post', '/supplier/submit');
    await decide(api, admin, id, { decision: 'START_REVIEW' });
    await decide(api, admin, id, { decision: 'REJECT', reason: 'Test' });
    const late = await sell(owner, terms(await makeItem(api, admin, categoryId), locationId));
    expect(late.body.code).toBe('INVALID_STATUS');
  });
});

let unregistered: Promise<Shop> | undefined;
/** A shop without VAT registration, for tests that do not change it. */
const sharedShop = () =>
  (unregistered ??= openShop(api, { profile: { vatRegistered: false }, offer: { vatRateBp: 0 } }));

describe('price confirmation', () => {
  it('stops an expired price from being ordered until it is confirmed', async () => {
    const shop = await openShop(api);
    expect(await problem(shop)).toBeNull();
    api.advance(24 * HOUR - 5);
    expect(await problem(shop)).toBeNull();
    api.advance(6);
    expect(await problem(shop)).toBe('PRICE_EXPIRED');

    const list = async (state: string) =>
      (await as(api, shop.owner, 'get', `/supplier/offers?state=${state}`)).body.items.length;
    expect([await list('EXPIRED'), await list('VALID')]).toEqual([1, 0]);
    const { body } = await confirm(shop.owner, shop.locationId);
    expect(body.confirmed).toBe(1);
    expect(body.validUntilEarliest).toBe((await read(shop.owner, shop.offer.id)).validUntil);
    expect(await problem(shop)).toBeNull();
    expect([await list('EXPIRED'), await list('VALID')]).toEqual([0, 1]);
    api.advance(19 * HOUR);
    expect([await list('EXPIRING'), await list('VALID')]).toEqual([1, 0]);
  });

  it('gives each category its own limit, and confirms only what was chosen', async () => {
    const shop = await openShop(api);
    const week = await makeCategory(api, shop.admin, { priceValidHours: 168 });
    const second = await sell(
      shop.owner,
      terms(await makeItem(api, shop.admin, week), shop.locationId, { price: 50_000 }),
    );
    api.advance(200 * HOUR);
    const chosen = await confirm(shop.owner, shop.locationId, [second.body.id]);
    expect(chosen.body.confirmed).toBe(1);
    expect(await problem(shop)).toBe('PRICE_EXPIRED');
    const all = await confirm(shop.owner, shop.locationId);
    expect(all.body.confirmed).toBe(2);
    const [day, longer] = [await read(shop.owner, shop.offer.id), await read(shop.owner, second.body.id)];
    expect(Date.parse(longer.validUntil) - Date.parse(day.validUntil)).toBe(144 * HOUR * 1000);
    expect(all.body.validUntilEarliest).toBe(day.validUntil);
    expect(await PriceHistory.countDocuments({ offerId: shop.offer.id })).toBe(1);
  });

  it('answers with zero when a branch has nothing to confirm', async () => {
    const { owner, locationId } = await completeSupplier(api);
    expect((await confirm(owner, locationId)).body).toEqual({ confirmed: 0 });
  });

  it('keeps every price and who set it, also when two people change it at once', async () => {
    const shop = await openShop(api);
    const worker = await staffOf(api, shop.owner, [shop.locationId]);
    const change = (who: Person, price: number) => patchOffer(api, who, shop.offer.id, { price });
    const answers = await Promise.all([change(shop.owner, 205_000), change(worker, 210_000)]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200]);
    await change(shop.owner, (await read(shop.owner, shop.offer.id)).offer.price);
    const history = await PriceHistory.find({ offerId: shop.offer.id }).sort({ _id: 1 });
    expect(history.map((entry) => entry.priceSantim).sort()).toEqual([198_000, 205_000, 210_000]);
    expect(history.at(-1)?.priceSantim).toBe((await read(shop.owner, shop.offer.id)).offer.price);
    expect(new Set(history.map((entry) => String(entry.changedBy)))).toEqual(
      new Set([shop.owner.id, worker.id]),
    );
  });

  it('must be repeated after a suspension', async () => {
    const shop = await openShop(api);
    const step = (body: object) => decide(api, shop.admin, shop.id, body);
    await step({ decision: 'SUSPEND', reason: 'Test' });
    expect(await problem(shop)).toBe('UNAVAILABLE');
    await confirm(shop.owner, shop.locationId);
    await step({ decision: 'RESTORE', reason: 'Test over', checks: allChecks });
    expect(await problem(shop)).toBe('PRICE_EXPIRED');
    await confirm(shop.owner, shop.locationId);
    expect(await problem(shop)).toBeNull();
  });

  it('must be repeated after the VAT registration changed, and the rate follows it', async () => {
    const shop = await openShop(api);
    const register = (vatRegistered: boolean) =>
      as(api, shop.owner, 'put', '/supplier/profile', { ...shop.profile, vatRegistered });
    expect((await register(false)).body.status).toBe('APPROVED');
    expect((await read(shop.owner, shop.offer.id)).offer.vatRateBp).toBe(0);
    expect(await problem(shop)).toBe('PRICE_EXPIRED');
    expect((await patchOffer(api, shop.owner, shop.offer.id, { vatRateBp: 1500 })).status).toBe(400);
    await register(true);
    expect((await patchOffer(api, shop.owner, shop.offer.id, { vatRateBp: 1500 })).status).toBe(200);
    const rates = (await PriceHistory.find({ offerId: shop.offer.id }).sort({ _id: 1 })).map(
      (entry) => entry.vatRateBp,
    );
    expect(rates).toEqual([1500, 0, 1500]);
  });
});

describe('what customers can order', () => {
  it('follows minimum, step and stock', async () => {
    const shop = await openShop(api);
    expect(await problem(shop, 4000)).toBe('BELOW_MINIMUM');
    expect(await problem(shop, 5500)).toBe('BELOW_MINIMUM');
    expect(await problem(shop, 100_000)).toBeNull();
    expect(await problem(shop, 101_000)).toBe('OUT_OF_STOCK');
    await patchOffer(api, shop.owner, shop.offer.id, { stockMode: 'CONFIRM_ON_ORDER' });
    expect(await problem(shop, 101_000)).toBeNull();
  });

  it('ends when the shop, an administrator or a closed branch takes it away', async () => {
    const shop = await openShop(api);
    await patchOffer(api, shop.owner, shop.offer.id, { active: false });
    expect(await problem(shop)).toBe('UNAVAILABLE');
    await patchOffer(api, shop.owner, shop.offer.id, { active: true });
    expect(await problem(shop)).toBeNull();

    const visibility = (hidden: boolean) =>
      as(api, shop.admin, 'post', `/admin/offers/${shop.offer.id}/visibility`, { hidden, reason: 'Wrong' });
    expect((await visibility(true)).body).toMatchObject({ hidden: true, hiddenReason: 'Wrong' });
    expect(await problem(shop)).toBe('UNAVAILABLE');
    expect('hiddenReason' in (await visibility(false)).body).toBe(false);

    expect((await as(api, shop.owner, 'delete', `/supplier/locations/${shop.locationId}`)).status).toBe(204);
    expect((await read(shop.owner, shop.offer.id)).active).toBe(false);
    expect((await patchOffer(api, shop.owner, shop.offer.id, { active: true })).status).toBe(400);
  });

  it('keeps an item that is for sale from being removed', async () => {
    const shop = await openShop(api);
    const remove = () => as(api, shop.admin, 'delete', `/admin/products/${shop.productId}`);
    expect((await remove()).body.code).toBe('IN_USE');
    await patchOffer(api, shop.owner, shop.offer.id, { active: false });
    expect((await remove()).status).toBe(204);
    const back = await patchOffer(api, shop.owner, shop.offer.id, { active: true });
    expect(back.body.code).toBe('INVALID_STATUS');
  });

  it('lets a typing mistake in the weight be corrected, within the rules', async () => {
    const shop = await openShop(api);
    const kg = await makeCategory(api, shop.admin, { comparisonUnit: 'KG', sellingUnits: ['BAR'] });
    const bar = terms(await makeItem(api, shop.admin, kg), shop.locationId, {
      unit: 'BAR',
      weightGramsPerUnit: 1067,
      comparisonFactor: 1067,
    });
    const { body } = await sell(shop.owner, bar);
    // Nobody has half a bar for sale.
    expect((await adjust(api, shop.owner, body.id, 2500)).body.fields[0].path).toBe('onHandDelta');
    expect((await patchOffer(api, shop.owner, body.id, { lowStock: 500 })).body.fields[0].path).toBe(
      'lowStock',
    );
    const half = { ...bar, productId: await makeItem(api, shop.admin, kg), openingStock: 1500 };
    expect((await sell(shop.owner, half)).body.fields[0].path).toBe('openingStock');
    const wrong = await patchOffer(api, shop.owner, body.id, { weightGramsPerUnit: 10_667 });
    expect(wrong.body.fields[0].path).toBe('comparisonFactor');
    const right = { weightGramsPerUnit: 10_667, comparisonFactor: 10_667 };
    expect((await patchOffer(api, shop.owner, body.id, right)).status).toBe(200);
    expect((await patchOffer(api, shop.owner, body.id, { minQty: 1500 })).body.fields[0].path).toBe('minQty');
  });
});

describe('access to offers and stock', () => {
  it('ends at the own shop, and for staff at their branches', async () => {
    const shop = await openShop(api);
    const other = await openShop(api);
    const second = (await as(api, shop.owner, 'post', '/supplier/locations', branch({ name: 'Second' }))).body
      .id;
    const elsewhere = await staffOf(api, shop.owner, [second]);
    for (const stranger of [other.owner, elsewhere]) {
      expect((await as(api, stranger, 'get', `/supplier/offers/${shop.offer.id}`)).status).toBe(404);
      expect((await patchOffer(api, stranger, shop.offer.id, { price: 1 })).status).toBe(404);
      expect((await adjust(api, stranger, shop.offer.id, 1000)).status).toBe(404);
      const history = `/supplier/inventory/${shop.offer.id}/history`;
      expect((await as(api, stranger, 'get', history)).status).toBe(404);
      expect((await confirm(stranger, shop.locationId)).status).toBe(400);
      expect((await sell(stranger, terms(shop.productId, shop.locationId))).status).toBe(400);
      const list = await as(api, stranger, 'get', `/supplier/offers?locationId=${shop.locationId}`);
      expect(list.body.items).toEqual([]);
      const stock = await as(api, stranger, 'get', `/supplier/inventory?locationId=${shop.locationId}`);
      expect(stock.body.items).toEqual([]);
    }
    const chosen = await confirm(other.owner, other.locationId, [shop.offer.id]);
    expect(chosen.body).toEqual({ confirmed: 0 });
    expect((await read(shop.owner, shop.offer.id)).offer.price).toBe(198_000);

    const here = await staffOf(api, shop.owner, [shop.locationId]);
    expect((await patchOffer(api, here, shop.offer.id, { price: 200_000 })).status).toBe(200);
    expect((await confirm(here, shop.locationId)).body.confirmed).toBe(1);
  });
});
