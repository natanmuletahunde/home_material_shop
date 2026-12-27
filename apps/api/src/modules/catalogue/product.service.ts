import {
  normaliseWords,
  type Page,
  type ProductDecision,
  type ProductInput,
  type ProductStatus,
  type ProductView,
  searchTokens,
} from '@hm/shared';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, escapeRegex, toPage } from '../../platform/paging';
import { countUse, type Limit } from '../../platform/rate-limit';
import { writeAudit } from '../audit/audit.model';
import { shortenPrices } from '../offers/offer.effects';
import { Offer } from '../offers/offer.models';
import { ownSupplierId } from '../suppliers/supplier.service';
import { checkUpload, markUploadUsed, type StoredFile } from '../uploads/upload.service';
import { Category, Product, type ProductDocument, productInput } from './catalogue.models';
import { lockCategory } from './category.service';

const PROPOSALS: Limit = { name: 'proposal', max: 30, windowSeconds: 24 * 3600 };
const DAY_MS = 24 * 60 * 60_000;

/** Pictures are public. Their links stay the same for a whole day, so phones can keep the pictures. */
export async function productView(deps: Deps, product: ProductDocument): Promise<ProductView> {
  const expiresAt = new Date((Math.floor(deps.now().getTime() / DAY_MS) + 2) * DAY_MS);
  const link = (image: StoredFile) =>
    deps.storage.downloadLink(image.storageKey, image.contentType, expiresAt);
  return {
    id: product.id,
    product: productInput(product),
    status: product.status,
    imageUrls: await Promise.all(product.images.map(link)),
    ...(product.decisionReason ? { reason: product.decisionReason } : {}),
    ...(product.mergedIntoId ? { mergedIntoId: String(product.mergedIntoId) } : {}),
  };
}

const reportSameItem = (error: unknown): never => {
  throw isDuplicateKey(error, 'nameKey') ? new AppError('ALREADY_EXISTS') : error;
};

function searchable({ name, brand, searchWords = [] }: ProductInput) {
  const all = [name.en, name.am, name.om, brand, ...searchWords].filter(Boolean).join(' ');
  return {
    searchTokens: searchTokens(all),
    nameKey: `${normaliseWords(name.en).join(' ')}|${normaliseWords(brand ?? '').join(' ')}`,
  };
}

/** Keeps pictures the product already has, and checks the new ones. */
async function readImages(deps: Deps, actor: Actor, uploadIds: string[], existing?: ProductDocument) {
  const kept = new Map(
    existing?.images.map(({ uploadId, storageKey, contentType }) => [
      String(uploadId),
      { storageKey, contentType },
    ]),
  );
  const images: Array<StoredFile & { uploadId: string }> = [];
  const added: string[] = [];
  for (const uploadId of new Set(uploadIds)) {
    const file = kept.get(uploadId) ?? (await checkUpload(deps, actor, uploadId, 'PRODUCT'));
    if (!file.contentType.startsWith('image/')) throw new AppError('UPLOAD_INVALID');
    if (!kept.has(uploadId)) added.push(uploadId);
    images.push({ uploadId, ...file });
  }
  return { images, added };
}

async function addProduct(
  deps: Deps,
  actor: Actor,
  input: ProductInput,
  origin: { status: ProductStatus; proposedBySupplierId?: string },
): Promise<ProductView> {
  const { imageUploadIds = [], ...fields } = input;
  const { images, added } = await readImages(deps, actor, imageUploadIds);
  return inTransaction(async (session) => {
    await lockCategory(input.categoryId, session);
    for (const uploadId of added) await markUploadUsed(deps, uploadId, session);
    const [product] = await Product.create(
      [{ searchWords: [], ...fields, ...searchable(input), images, ...origin }],
      { session },
    );
    if (!product) throw new Error('Product was not created');
    const action = origin.status === 'PROPOSED' ? 'PRODUCT_PROPOSED' : 'PRODUCT_CREATED';
    const change = { after: { name: input.name.en } };
    await writeAudit(deps, actor, action, { type: 'product', id: product.id }, change, session);
    return productView(deps, product);
  }).catch(reportSameItem);
}

export const createProduct = (deps: Deps, actor: Actor, input: ProductInput) =>
  addProduct(deps, actor, input, { status: 'ACTIVE' });

export async function proposeProduct(deps: Deps, actor: Actor, input: ProductInput): Promise<ProductView> {
  const proposedBySupplierId = ownSupplierId(actor);
  await countUse(PROPOSALS, proposedBySupplierId, deps.now().getTime());
  return addProduct(deps, actor, input, { status: 'PROPOSED', proposedBySupplierId });
}

export async function updateProduct(
  deps: Deps,
  actor: Actor,
  id: string,
  input: ProductInput,
): Promise<ProductView> {
  const current = await Product.findById(id);
  if (!current) throw new AppError('NOT_FOUND');
  const { imageUploadIds = [], ...fields } = input;
  const { images, added } = await readImages(deps, actor, imageUploadIds, current);
  return inTransaction(async (session) => {
    const category = await lockCategory(input.categoryId, session);
    const product = await Product.findById(id).session(session);
    if (!product) throw new AppError('NOT_FOUND');
    if (product.status === 'RETIRED') throw new AppError('INVALID_STATUS');
    const before = productInput(product);
    if (before.categoryId !== input.categoryId) {
      const old = await Category.findById(before.categoryId).session(session);
      const offered = await Offer.exists({ productId: id }).session(session);
      if (offered && old?.comparisonUnit !== category.comparisonUnit) throw new AppError('IN_USE');
      await shortenPrices([product._id], category.priceValidHours, session);
    }
    for (const uploadId of added) await markUploadUsed(deps, uploadId, session);
    product.set({ description: undefined, brand: undefined, searchWords: [], ...fields });
    product.set({ ...searchable(input), images });
    await product.save({ session });
    const change = { before, after: productInput(product) };
    await writeAudit(deps, actor, 'PRODUCT_CHANGED', { type: 'product', id }, change, session);
    return productView(deps, product);
  }).catch(reportSameItem);
}

export async function retireProduct(deps: Deps, actor: Actor, id: string): Promise<void> {
  await inTransaction(async (session) => {
    const product = await Product.findOne({ _id: id, status: 'ACTIVE' }).session(session);
    if (!product) throw new AppError('NOT_FOUND');
    if (await Offer.exists({ productId: id, active: true }).session(session)) throw new AppError('IN_USE');
    product.status = 'RETIRED';
    await product.save({ session });
    await writeAudit(deps, actor, 'PRODUCT_RETIRED', { type: 'product', id }, {}, session);
  });
}

export async function decideProduct(
  deps: Deps,
  actor: Actor,
  id: string,
  { decision, reason, mergeIntoId }: ProductDecision,
): Promise<ProductView> {
  return inTransaction(async (session) => {
    const product = await Product.findById(id).session(session);
    if (!product) throw new AppError('NOT_FOUND');
    if (product.status !== 'PROPOSED') throw new AppError('INVALID_STATUS');
    if (mergeIntoId) {
      const target = await Product.exists({ _id: mergeIntoId, status: 'ACTIVE' }).session(session);
      if (!target) throw invalidField('mergeIntoId', 'is not an active item');
    }
    product.set({
      status: decision === 'APPROVE' ? 'ACTIVE' : 'RETIRED',
      decisionReason: reason,
      mergedIntoId: mergeIntoId,
    });
    await product.save({ session });
    const change = { after: { decision, reason, mergeIntoId } };
    await writeAudit(deps, actor, `PRODUCT_${decision}`, { type: 'product', id }, change, session);
    return productView(deps, product);
  });
}

export async function getProduct(deps: Deps, id: string): Promise<ProductView> {
  const product = await Product.findOne({ _id: id, status: 'ACTIVE' });
  if (!product) throw new AppError('NOT_FOUND');
  return productView(deps, product);
}

interface ProductQuery {
  q?: string | undefined;
  categoryId?: string | undefined;
  cursor?: string | undefined;
  limit: number;
}

/** Every typed word must begin a word of the item, so "cem 42" finds "Cement OPC 42.5". */
async function findProducts(
  deps: Deps,
  { q = '', categoryId, cursor, limit }: ProductQuery,
  only: Record<string, unknown>,
): Promise<Page<ProductView>> {
  const words = searchTokens(q).map((word) => ({ searchTokens: { $regex: `^${escapeRegex(word)}` } }));
  const products = await Product.find({
    ...beforeCursor(cursor),
    ...(categoryId ? { categoryId } : {}),
    ...(words.length > 0 ? { $and: words } : {}),
    ...only,
  })
    .sort({ _id: -1 })
    .limit(limit + 1);
  const page = toPage(products, limit, (product) => product);
  return { ...page, items: await Promise.all(page.items.map((product) => productView(deps, product))) };
}

/** Shops see active items, and their own proposals when they ask for them. */
export const searchCatalogue = (deps: Deps, actor: Actor, query: ProductQuery & { mine?: 'true' }) =>
  findProducts(
    deps,
    query,
    query.mine ? { proposedBySupplierId: ownSupplierId(actor) } : { status: 'ACTIVE' },
  );

export const adminListProducts = (deps: Deps, query: ProductQuery & { status?: ProductStatus }) =>
  findProducts(deps, query, query.status ? { status: query.status } : {});
