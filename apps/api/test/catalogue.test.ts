import type { ProductView } from '@hm/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Offer } from '../src/modules/offers/offer.models';
import { category, item, makeCategory, makeItem, openShop, patchOffer } from './catalogue-helpers';
import { startApi, stopApi, type TestApi } from './helpers';
import { as, completeSupplier, JPEG, type Person, person, send } from './supplier-helpers';

let api: TestApi;
let admin: Person;
beforeAll(async () => {
  api = await startApi();
  admin = await person(api, 'admin');
});
afterAll(stopApi);

const put = (path: string, body: object) => as(api, admin, 'put', path, body);
const post = (path: string, body: object) => as(api, admin, 'post', path, body);

async function picture(who: Person, contentType = 'image/jpeg', content = JPEG): Promise<string> {
  const request = { purpose: 'PRODUCT', contentType, sizeBytes: content.length };
  const { body } = await as(api, who, 'post', '/uploads', request);
  expect((await send(api, body.url, content, contentType)).status).toBe(200);
  return body.uploadId;
}

describe('categories', () => {
  it('shows customers the active ones in their order, and administrators all', async () => {
    const late = await makeCategory(api, admin, { sortOrder: 9000 });
    const early = await makeCategory(api, admin, { sortOrder: 8000 });
    const off = await makeCategory(api, admin, { sortOrder: 8500 });
    expect((await as(api, admin, 'delete', `/admin/categories/${off}`)).status).toBe(204);
    const ids = (body: Array<{ id: string }>) =>
      body.map(({ id }) => id).filter((id) => [late, early, off].includes(id));
    expect(ids((await api.call('get', '/categories')).body)).toEqual([early, late]);
    expect(ids((await as(api, admin, 'get', '/admin/categories')).body)).toEqual([early, off, late]);
  });

  it('allows two levels, and refuses the same name twice', async () => {
    const parent = await makeCategory(api, admin);
    const child = await makeCategory(api, admin, { parentId: parent });
    expect((await post('/admin/categories', category({ parentId: child }))).status).toBe(400);
    expect((await put(`/admin/categories/${parent}`, category({ parentId: child }))).status).toBe(400);
    expect((await put(`/admin/categories/${child}`, category({ parentId: child }))).status).toBe(400);
    const same = category();
    expect((await post('/admin/categories', same)).status).toBe(201);
    expect((await post('/admin/categories', same)).body.code).toBe('ALREADY_EXISTS');
  });

  it('refuses units that cannot be compared', async () => {
    expect((await post('/admin/categories', category({ comparisonUnit: 'TRUCKLOAD' }))).status).toBe(400);
    const twice = category({ sellingUnits: ['KG', 'KG'] });
    expect((await post('/admin/categories', twice)).status).toBe(400);
  });

  it('cannot be deactivated while something is in it, in both ways of doing so', async () => {
    const parent = await makeCategory(api, admin);
    const id = await makeCategory(api, admin, { parentId: parent });
    const product = await makeItem(api, admin, id);
    for (const used of [parent, id]) {
      expect((await as(api, admin, 'delete', `/admin/categories/${used}`)).body.code).toBe('IN_USE');
      expect((await put(`/admin/categories/${used}`, category({ active: false }))).body.code).toBe('IN_USE');
    }
    expect((await as(api, admin, 'delete', `/admin/products/${product}`)).status).toBe(204);
    expect((await as(api, admin, 'delete', `/admin/categories/${id}`)).status).toBe(204);
    expect((await post('/admin/products', item(id))).status).toBe(400);
  });

  it('applies a shorter price limit at once, and a longer one from the next confirmation', async () => {
    const shop = await openShop(api);
    const until = async () => {
      const offer = await Offer.findById(shop.offer.id);
      return ((offer?.priceValidUntil.getTime() ?? 0) - (offer?.priceConfirmedAt.getTime() ?? 0)) / 3_600_000;
    };
    const change = (priceValidHours: number) =>
      put(`/admin/categories/${shop.categoryId}`, category({ priceValidHours }));
    expect((await change(6)).status).toBe(200);
    expect(await until()).toBe(6);
    expect((await change(168)).status).toBe(200);
    expect(await until()).toBe(6);
    await patchOffer(api, shop.owner, shop.offer.id, { price: 198_000 });
    expect(await until()).toBe(168);
  });

  it('keeps the comparison unit once offers depend on it', async () => {
    const shop = await openShop(api);
    const change = category({ comparisonUnit: 'KG' });
    expect((await put(`/admin/categories/${shop.categoryId}`, change)).body.code).toBe('IN_USE');
    const other = await makeCategory(api, admin, { comparisonUnit: 'PIECE', sellingUnits: ['PIECE'] });
    expect((await put(`/admin/products/${shop.productId}`, item(other))).body.code).toBe('IN_USE');
  });
});

describe('items', () => {
  it('finds an item by the beginnings of words, in every spelling', async () => {
    const id = await makeCategory(api, admin);
    const { owner } = await completeSupplier(api);
    const wanted = await makeItem(api, admin, id, {
      name: { en: 'Steelbar 12mm grade 75', am: 'ሐመር ብረት' },
      searchWords: ['ferro'],
    });
    await makeItem(api, admin, id, { name: { en: 'Steelbar 16 mm', am: 'ሌላ' } });
    const search = async (q: string) =>
      (
        await as(api, owner, 'get', `/supplier/products?categoryId=${id}&q=${encodeURIComponent(q)}`)
      ).body.items.map((found: ProductView) => found.id);
    for (const q of ['steel 12', '12 mm steelbar', 'FERRO', 'ሀመር', 'ሃመር']) {
      expect(await search(q), q).toEqual([wanted]);
    }
    expect(await search('steel')).toHaveLength(2);
    expect(await search('bar')).toEqual([]);
    expect(await search('.*')).toHaveLength(2);
  });

  it('refuses the same item twice, whatever the spelling', async () => {
    const id = await makeCategory(api, admin);
    const named = (en: string, brand?: string) =>
      item(id, { name: { en, am: 'x' }, ...(brand && { brand }) });
    expect((await post('/admin/products', named('Block 20x20x40'))).status).toBe(201);
    expect((await post('/admin/products', named('block  20X20X40'))).body.code).toBe('ALREADY_EXISTS');
    // Repeated numbers matter: this is another size.
    expect((await post('/admin/products', named('Block 20x40x40'))).status).toBe(201);
    expect((await post('/admin/products', named('Block 20x20x40', 'Other brand'))).status).toBe(201);
    const [first, second] = await Promise.all([1, 2].map(() => post('/admin/products', named('Race item'))));
    expect([first?.status, second?.status].sort()).toEqual([201, 409]);
  });

  it('takes pictures only, keeps them on a change, and uses each upload once', async () => {
    const id = await makeCategory(api, admin);
    const [one, two] = [await picture(admin), await picture(admin)];
    const pdf = await picture(admin, 'application/pdf', Buffer.from('%PDF-1.7 test'));
    expect((await post('/admin/products', item(id, { imageUploadIds: [pdf] }))).body.code).toBe(
      'UPLOAD_INVALID',
    );
    const product = await makeItem(api, admin, id, { imageUploadIds: [one] });
    expect((await post('/admin/products', item(id, { imageUploadIds: [one] }))).body.code).toBe(
      'UPLOAD_INVALID',
    );
    const changed = await put(`/admin/products/${product}`, item(id, { imageUploadIds: [two, one] }));
    expect(changed.body.product.imageUploadIds).toEqual([two, one]);
    const seen = await api.call('get', `/products/${product}`);
    expect(seen.body.imageUrls).toEqual(changed.body.imageUrls);
    expect(seen.body.imageUrls).toHaveLength(2);
  });
});

describe('proposals', () => {
  const propose = (who: Person, body: object) => as(api, who, 'post', '/supplier/products/proposals', body);
  const decide = (id: string, body: object) => post(`/admin/products/${id}/decision`, body);

  it('are seen only by their shop until an administrator approves them', async () => {
    const id = await makeCategory(api, admin);
    const { owner } = await completeSupplier(api);
    const other = await completeSupplier(api);
    const { body: made, status } = await propose(owner, item(id));
    expect([status, made.status]).toEqual([201, 'PROPOSED']);
    expect((await api.call('get', `/products/${made.id}`)).status).toBe(404);
    const mine = async (who: Person) =>
      (await as(api, who, 'get', '/supplier/products?mine=true')).body.items.length;
    expect([await mine(owner), await mine(other.owner)]).toEqual([1, 0]);
    const list = `/supplier/products?categoryId=${id}`;
    expect((await as(api, other.owner, 'get', list)).body.items).toEqual([]);
    const waiting = await as(api, admin, 'get', `/admin/products?status=PROPOSED&categoryId=${id}`);
    expect(waiting.body.items).toHaveLength(1);

    expect((await decide(made.id, { decision: 'APPROVE' })).body.status).toBe('ACTIVE');
    expect((await as(api, other.owner, 'get', list)).body.items).toHaveLength(1);
    expect((await decide(made.id, { decision: 'APPROVE' })).body.code).toBe('INVALID_STATUS');
  });

  it('are rejected with a reason or merged into an existing item', async () => {
    const id = await makeCategory(api, admin);
    const { owner } = await completeSupplier(api);
    const existing = await makeItem(api, admin, id);
    const first = (await propose(owner, item(id))).body.id;
    const second = (await propose(owner, item(id))).body.id;
    expect((await decide(first, { decision: 'REJECT' })).status).toBe(400);
    expect((await decide(first, { decision: 'MERGE' })).status).toBe(400);
    expect((await decide(first, { decision: 'MERGE', mergeIntoId: second })).status).toBe(400);
    const merged = await decide(first, { decision: 'MERGE', mergeIntoId: existing });
    expect(merged.body).toMatchObject({ status: 'RETIRED', mergedIntoId: existing });
    await decide(second, { decision: 'REJECT', reason: 'Not a building material' });
    const mine = await as(api, owner, 'get', '/supplier/products?mine=true');
    expect(mine.body.items[0]).toMatchObject({ status: 'RETIRED', reason: 'Not a building material' });
  });

  it('are limited in number for each shop', async () => {
    const id = await makeCategory(api, admin);
    const { owner } = await completeSupplier(api);
    for (let i = 0; i < 30; i++) expect((await propose(owner, item(id))).status).toBe(201);
    expect((await propose(owner, item(id))).status).toBe(429);
  });
});
