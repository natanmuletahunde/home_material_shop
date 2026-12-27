import type {
  ComplaintInput,
  ComplaintView,
  CountedItem,
  DeliveryView,
  DriverView,
  OrderGroup,
  OrderView,
  PaymentInput,
  PaymentView,
  RefundView,
  ReturnInput,
  ReviewInput,
  RevisionInput,
  SupplierOrderView,
} from '@hm/shared';
import { http } from '../../api/client';
import { useGet, usePages } from '../../api/queries';
import { type Photo, uploadPhotos } from '../../api/uploads';
import { useSession } from '../../stores/session';

/** Other people change orders all the time, so they are asked for again whenever a screen opens. */
const FRESH = { staleTime: 0 };

// ---- customer
export type OrderFilter = 'OPEN' | 'COMPLETED' | 'CANCELLED';
export const useOrders = (status: OrderFilter) => usePages<OrderView>('/orders', { status });
export const useOrder = (id: string) => useGet<OrderView>(`/orders/${id}`, undefined, FRESH);
export const reorder = (id: string) => http.post(`/orders/${id}/reorder`);
export const answerDelivery = ({ id, agree, note }: { id: string; agree: boolean; note?: string }) =>
  http.post(`/deliveries/${id}/customer-answer`, { agree, ...(note ? { note } : {}) });
export const sendReview = ({ partId, ...input }: ReviewInput & { partId: string }) =>
  http.post(`/supplier-orders/${partId}/review`, input);

// ---- one part of an order, for customers and shops
export const usePart = (id: string) => useGet<SupplierOrderView>(`/supplier-orders/${id}`, undefined, FRESH);
export const useParts = (state: OrderGroup) => usePages<SupplierOrderView>('/supplier-orders', { state });

type Step =
  | { action: 'accept' | 'prepare' | 'ready' }
  | { action: 'reject' | 'cancel'; reason: string }
  | { action: 'revision-answer'; accept: boolean }
  | ({ action: 'revise' } & Omit<RevisionInput, 'version'>)
  | { action: 'pickup'; code: string; items: CountedItem[] }
  | { action: 'return'; plan: Omit<ReturnInput, 'version'> };
/** The version says which state the person saw. When it is an old one, the server refuses. */
export function takeStep(part: SupplierOrderView, { action, ...body }: Step) {
  const input = 'plan' in body ? body.plan : body;
  return http.post(`/supplier-orders/${part.id}/${action}`, { version: part.version, ...input });
}
export const answerCancel = ({ id, ...body }: { id: string; approve: boolean; reason: string }) =>
  http.post(`/supplier-orders/${id}/cancel-answer`, body);

export const useDrivers = () => useGet<DriverView[]>('/supplier/drivers');
export const assignDriver = ({ id, ...body }: { id: string; driverId: string; vehicleId: string }) =>
  http.post(`/supplier-orders/${id}/delivery`, body);
export const useDelivery = (id: string | undefined) =>
  useGet<DeliveryView>(`/deliveries/${id}`, undefined, { enabled: id !== undefined, ...FRESH });

// ---- money
export const usePayments = (partId: string) =>
  useGet<PaymentView[]>(`/supplier-orders/${partId}/payments`, undefined, FRESH);
export const recordPayment = ({ partId, key, input }: { partId: string; key: string; input: PaymentInput }) =>
  http.post(`/supplier-orders/${partId}/payments`, input, { headers: { 'Idempotency-Key': key } });
export const answerPayment = ({ id, ...body }: { id: string; received: boolean; note?: string }) =>
  http.post(`/payments/${id}/confirmation`, body);

export const useIsShop = () => useSession((state) => state.activeRole.startsWith('supplier_'));
export const useRefunds = () => usePages<RefundView>(useIsShop() ? '/supplier/refunds' : '/refunds');
export async function proveRefund(input: { id: string; reference: string; photos: Photo[] }): Promise<void> {
  const [uploadId] = await uploadPhotos('REFUND', input.photos);
  const body = { reference: input.reference, ...(uploadId ? { uploadId } : {}) };
  await http.post(`/refunds/${input.id}/proof`, body);
}
export const answerRefund = ({ id, received }: { id: string; received: boolean }) =>
  http.post(`/refunds/${id}/confirmation`, { received });

// ---- complaints
export const useComplaints = () => usePages<ComplaintView>('/complaints');
export const useComplaint = (id: string) => useGet<ComplaintView>(`/complaints/${id}`, undefined, FRESH);
const withPhotos = async (photos: Photo[]) =>
  photos.length > 0 ? { photoUploadIds: await uploadPhotos('COMPLAINT', photos) } : {};
export const sendComplaint = async (input: Omit<ComplaintInput, 'photoUploadIds'>, photos: Photo[]) =>
  (await http.post<ComplaintView>('/complaints', { ...input, ...(await withPhotos(photos)) })).data;
export const sendMessage = async (input: { id: string; text: string; photos: Photo[] }) =>
  http.post(`/complaints/${input.id}/messages`, { text: input.text, ...(await withPhotos(input.photos)) });
