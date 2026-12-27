import { type CategoryInput, type CategoryView, normaliseWords } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, invalidField, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { writeAudit } from '../audit/audit.model';
import { shortenPrices } from '../offers/offer.effects';
import { Offer } from '../offers/offer.models';
import { Category, type CategoryDocument, categoryView, Product } from './catalogue.models';

export async function listCategories(filter: { active?: boolean } = {}): Promise<CategoryView[]> {
  return (await Category.find(filter).sort({ sortOrder: 1, _id: 1 })).map(categoryView);
}

/**
 * Loads an active category for a change to its items. Touching the record makes MongoDB repeat one of
 * the two transactions if the category is deactivated at the same moment.
 */
export async function lockCategory(id: string, session: ClientSession): Promise<CategoryDocument> {
  const category = await Category.findOneAndUpdate(
    { _id: id, active: true },
    { $currentDate: { updatedAt: true } },
    { session, returnDocument: 'after' },
  );
  if (!category) throw invalidField('categoryId', 'is not an active category');
  return category;
}

/** Two levels only: a parent has no parent, and a category with children cannot get one. */
async function checkParent(parentId: string, ownId: string | undefined, session: ClientSession) {
  const parent = await Category.findOne({ _id: parentId, active: true }).session(session);
  const hasChildren = ownId && (await Category.exists({ parentId: ownId }).session(session));
  if (!parent || parent.parentId || hasChildren || parentId === ownId) {
    throw invalidField('parentId', 'must be an active main category');
  }
}

/** Nothing for sale may stay behind in a category that customers cannot see. */
async function refuseIfUsed(id: string, session: ClientSession): Promise<void> {
  const items = await Product.exists({ categoryId: id, status: { $ne: 'RETIRED' } }).session(session);
  const children = await Category.exists({ parentId: id, active: true }).session(session);
  if (items || children) throw new AppError('IN_USE');
}

async function productIds(categoryId: string, session: ClientSession) {
  return (await Product.find({ categoryId }, '_id').session(session)).map((product) => product._id);
}

export async function createCategory(deps: Deps, actor: Actor, input: CategoryInput): Promise<CategoryView> {
  const slug = normaliseWords(input.name.en).join('-').slice(0, 80);
  if (!slug) throw invalidField('name.en', 'needs letters or digits');
  return inTransaction(async (session) => {
    if (input.parentId) await checkParent(input.parentId, undefined, session);
    const [category] = await Category.create([{ requiredLicence: [], ...input, slug }], { session });
    if (!category) throw new Error('Category was not created');
    const view = categoryView(category);
    const target = { type: 'category', id: category.id };
    await writeAudit(deps, actor, 'CATEGORY_CREATED', target, { after: view.category }, session);
    return view;
  }).catch((error: unknown) => {
    throw isDuplicateKey(error, 'slug') ? new AppError('ALREADY_EXISTS') : error;
  });
}

export async function updateCategory(
  deps: Deps,
  actor: Actor,
  id: string,
  input: CategoryInput,
): Promise<CategoryView> {
  return inTransaction(async (session) => {
    const category = await Category.findById(id).session(session);
    if (!category) throw new AppError('NOT_FOUND');
    const before = categoryView(category).category;
    if (input.parentId) await checkParent(input.parentId, id, session);
    if (before.active && !input.active) await refuseIfUsed(id, session);

    const items = await productIds(id, session);
    if (before.comparisonUnit !== input.comparisonUnit) {
      // Every offer states how much of the old unit it holds.
      if (await Offer.exists({ productId: { $in: items } }).session(session)) throw new AppError('IN_USE');
    }
    if (input.priceValidHours < before.priceValidHours) {
      await shortenPrices(items, input.priceValidHours, session);
    }
    category.set({ parentId: undefined, requiredLicence: [], ...input });
    await category.save({ session });
    const view = categoryView(category);
    const change = { before, after: view.category };
    await writeAudit(deps, actor, 'CATEGORY_CHANGED', { type: 'category', id }, change, session);
    return view;
  });
}

export async function retireCategory(deps: Deps, actor: Actor, id: string): Promise<void> {
  await inTransaction(async (session) => {
    const category = await Category.findOne({ _id: id, active: true }).session(session);
    if (!category) throw new AppError('NOT_FOUND');
    await refuseIfUsed(id, session);
    category.active = false;
    await category.save({ session });
    await writeAudit(deps, actor, 'CATEGORY_RETIRED', { type: 'category', id }, {}, session);
  });
}
