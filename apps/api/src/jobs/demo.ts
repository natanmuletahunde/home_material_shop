import { Category, Product } from '../modules/catalogue/catalogue.models';
import { Offer } from '../modules/offers/offer.models';
import type { Deps } from '../platform/http';

/**
 * Job, demonstrations only: nobody confirms the made-up prices every morning, so they are kept valid here.
 * Without it, nothing could be ordered on the second day.
 */
export async function keepDemoPrices(deps: Deps): Promise<number> {
  if (!deps.config.DEMO_CODE) return 0;
  const now = deps.now();
  let kept = 0;
  for (const category of await Category.find()) {
    const items = await Product.find({ categoryId: category._id }).select('_id');
    const productId = { $in: items.map((item) => item._id) };
    const priceValidUntil = new Date(now.getTime() + category.priceValidHours * 3_600_000);
    const result = await Offer.updateMany(
      { productId, active: true },
      { $set: { priceConfirmedAt: now, priceValidUntil } },
    );
    kept += result.modifiedCount;
  }
  return kept;
}
