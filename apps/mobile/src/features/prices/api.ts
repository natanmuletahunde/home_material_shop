import type {
  CategoryView,
  ConfirmPrices,
  ConfirmResult,
  OfferInput,
  OfferPatch,
  OfferState,
  OfferView,
  ProductInput,
  ProductView,
  StockAdjust,
  StockChangeView,
  StockView,
} from '@hm/shared';
import { useQuery } from '@tanstack/react-query';
import { http } from '../../api/client';
import { get, useKey, usePages } from '../../api/queries';

export const useOffers = (params: { locationId?: string; state?: OfferState }, enabled = true) =>
  usePages<OfferView>('/supplier/offers', params, enabled);
export const useOffer = (id: string) =>
  useQuery({ queryKey: useKey('offer', id), queryFn: () => get<OfferView>(`/supplier/offers/${id}`) });
export const useLowStock = () => usePages<StockView>('/supplier/inventory', { lowOnly: 'true' });
export const useStockHistory = (offerId: string) =>
  usePages<StockChangeView>(`/supplier/inventory/${offerId}/history`);
export const useCatalogue = (q: string) => usePages<ProductView>('/supplier/products', q ? { q } : {});
export const useProposals = () => usePages<ProductView>('/supplier/products', { mine: 'true' });

export const useCategories = () =>
  useQuery({ queryKey: ['categories'], queryFn: () => get<CategoryView[]>('/categories') });
export const useProduct = (id: string) =>
  useQuery({ queryKey: ['product', id], queryFn: () => get<ProductView>(`/products/${id}`) });

export const createOffer = (input: OfferInput) => http.post('/supplier/offers', input);
export const updateOffer = ({ id, patch }: { id: string; patch: OfferPatch }) =>
  http.patch(`/supplier/offers/${id}`, patch);
export const confirmPrices = async (input: ConfirmPrices) =>
  (await http.post<ConfirmResult>('/supplier/offers/confirm-prices', input)).data;
export const proposeProduct = (input: ProductInput) => http.post('/supplier/products/proposals', input);

/** The key belongs to one action of the person: sending it again cannot change the stock twice. */
export const adjustStock = (offerId: string, input: StockAdjust, key: string) =>
  http.post(`/supplier/inventory/${offerId}/adjustments`, input, { headers: { 'Idempotency-Key': key } });
