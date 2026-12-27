import type {
  AddressInput,
  AddressView,
  CartView,
  CategoryView,
  GroupChoice,
  OfferComparison,
  OrderView,
  ProductCard,
  PublicLocation,
  PublicSupplier,
  QuoteRequest,
  QuoteView,
  ReviewView,
  Unit,
} from '@hm/shared';
import { useQuery } from '@tanstack/react-query';
import { http } from '../../api/client';
import { useGet, useKey, usePages } from '../../api/queries';
import { usePlace } from '../../stores/place';
import { useSession } from '../../stores/session';

/** Adds the delivery place to a search, when there is one. */
function useHere() {
  const place = usePlace((state) => state.place);
  return place ? { lat: place.pin.lat, lng: place.pin.lng } : {};
}
export const useLoggedIn = () => useSession((state) => state.user !== null);

export const useMarketCategories = () =>
  useGet<CategoryView[]>('/categories', undefined, { staleTime: 600_000 });
export interface Search {
  q?: string;
  categoryId?: string;
  supplierId?: string;
  sort?: string;
  availableOnly?: string;
}
export const useProducts = (search: Search) =>
  usePages<ProductCard>('/products', { ...search, ...useHere() });
export const useComparison = (productId: string, qty: number, unit: Unit | undefined) =>
  usePages<OfferComparison>(
    `/products/${productId}/offers`,
    { qty, unit, ...useHere() },
    unit !== undefined && qty > 0,
  );
export const useShops = (categoryId?: string) =>
  usePages<PublicLocation>('/suppliers', { categoryId, ...useHere() });
export const useShop = (id: string) => useGet<PublicSupplier>(`/suppliers/${id}`);
export const useReviews = (id: string, enabled = true) =>
  usePages<ReviewView>(`/suppliers/${id}/reviews`, {}, enabled);

export const useCart = () => useGet<CartView>('/cart', undefined, { enabled: useLoggedIn(), staleTime: 0 });
export const addToCart = (input: { offerId: string; qty: number }) => http.post('/cart/items', input);
export const setCartQty = ({ itemId, qty }: { itemId: string; qty: number }) =>
  http.patch(`/cart/items/${itemId}`, { qty });
export const removeFromCart = (itemId: string) => http.delete(`/cart/items/${itemId}`);

export const useAddresses = () =>
  useGet<AddressView[]>('/me/addresses', undefined, { enabled: useLoggedIn() });
export const saveAddress = async (id: string | undefined, input: AddressInput) =>
  (
    await (id
      ? http.put<AddressView>(`/me/addresses/${id}`, input)
      : http.post<AddressView>('/me/addresses', input))
  ).data;
export const removeAddress = (id: string) => http.delete(`/me/addresses/${id}`);

/** The server calculates every amount. Asked again after each change of the choices. */
export const useQuote = (request: QuoteRequest | null) =>
  useQuery({
    queryKey: useKey('quote', JSON.stringify(request)),
    queryFn: async () => (await http.post<QuoteView>('/checkout/quote', request)).data,
    enabled: request !== null,
    staleTime: 0,
    retry: false,
  });
export const placeOrder = async (input: { request: QuoteRequest; quoteHash: string; key: string }) => {
  const { key, ...body } = input;
  return (await http.post<OrderView>('/checkout', body, { headers: { 'Idempotency-Key': key } })).data;
};
export type { GroupChoice };
