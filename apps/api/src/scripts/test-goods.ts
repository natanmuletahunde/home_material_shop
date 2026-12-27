import type { CategoryInput } from '@hm/shared';
import { SYSTEM } from '../modules/audit/audit.model';
import { Category, Product } from '../modules/catalogue/catalogue.models';
import { createCategory } from '../modules/catalogue/category.service';
import { createProduct } from '../modules/catalogue/product.service';
import { AppError } from '../platform/errors';
import type { Actor, Deps } from '../platform/http';

type Rules = Pick<CategoryInput, 'comparisonUnit' | 'sellingUnits' | 'priceValidHours'>;
interface Goods extends Rules {
  name: [en: string, am: string];
  items: Array<[en: string, am: string, words: string[]]>;
}
/** Every name begins with TEST, so that nobody takes these for real goods. They are not a proposed catalogue. */
const GOODS: Goods[] = [
  {
    name: ['TEST cement', 'የሙከራ ሲሚንቶ'],
    comparisonUnit: 'QUINTAL',
    sellingUnits: ['QUINTAL', 'BAG_50KG'],
    priceValidHours: 24,
    items: [
      ['TEST cement grade A', 'የሙከራ ሲሚንቶ ሀ', ['siminto']],
      ['TEST cement grade B', 'የሙከራ ሲሚንቶ ለ', []],
    ],
  },
  {
    name: ['TEST steel bars', 'የሙከራ ብረት'],
    comparisonUnit: 'KG',
    sellingUnits: ['BAR', 'KG', 'QUINTAL'],
    priceValidHours: 24,
    items: [
      ['TEST bar 12 mm', 'የሙከራ ዘንግ 12 ሚሜ', ['ferro']],
      ['TEST bar 16 mm', 'የሙከራ ዘንግ 16 ሚሜ', ['ferro']],
    ],
  },
  {
    name: ['TEST sand', 'የሙከራ አሸዋ'],
    comparisonUnit: 'M3',
    sellingUnits: ['M3', 'TRUCKLOAD'],
    priceValidHours: 24,
    items: [['TEST washed sand', 'የሙከራ የታጠበ አሸዋ', []]],
  },
  {
    name: ['TEST paint', 'የሙከራ ቀለም'],
    comparisonUnit: 'LITRE',
    sellingUnits: ['PIECE'],
    priceValidHours: 168,
    items: [['TEST white paint, 4 litre can', 'የሙከራ ነጭ ቀለም 4 ሊትር', []]],
  },
];

/** Adds the test goods that are missing. Returns the ID of each item by its English name. */
export async function addTestGoods(deps: Deps): Promise<Map<string, string>> {
  // The audit log names the system, not a person. The user details of an actor are only needed for pictures.
  const actor = SYSTEM as Actor;
  const ifNew = (error: unknown) => {
    if (!(error instanceof AppError && error.code === 'ALREADY_EXISTS')) throw error;
  };
  const ids = new Map<string, string>();
  for (const [index, { name, items, ...rules }] of GOODS.entries()) {
    const names = { en: name[0], am: name[1] };
    const input = { name: names, ...rules, nonCashOnly: false, sortOrder: 9000 + index, active: true };
    await createCategory(deps, actor, input).catch(ifNew);
    const category = await Category.findOne({ 'name.en': names.en });
    if (!category) throw new Error(`${names.en} was not found`);
    for (const [en, am, searchWords] of items) {
      const product = { categoryId: category.id, name: { en, am }, attributes: {}, searchWords };
      await createProduct(deps, actor, product).catch(ifNew);
      const saved = await Product.findOne({ categoryId: category._id, 'name.en': en });
      if (saved) ids.set(en, saved.id);
    }
  }
  return ids;
}
