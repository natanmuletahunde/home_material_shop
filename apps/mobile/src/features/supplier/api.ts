import type {
  DocumentType,
  InvitationView,
  LinkView,
  LocationInput,
  LocationView,
  MemberView,
  SupplierInput,
  SupplierStatus,
  SupplierView,
  staffInviteSchema,
  UserView,
  VehicleInput,
  VehicleView,
} from '@hm/shared';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { http } from '../../api/client';
import { get, useKey } from '../../api/queries';
import { queryClient } from '../../api/query-client';
import { type Photo, uploadPhoto } from '../../api/uploads';
import { useSession } from '../../stores/session';

export const useSupplier = (enabled = true) =>
  useQuery({
    enabled,
    queryKey: useKey('profile'),
    queryFn: () => get<SupplierView>('/supplier/profile'),
    // Our staff change the status, so it is asked for again whenever a screen opens.
    staleTime: 0,
  });
export const useBranches = () =>
  useQuery({
    queryKey: useKey('locations'),
    queryFn: () => get<LocationView[]>('/supplier/locations'),
  });
export const useVehicles = () =>
  useQuery({ queryKey: useKey('vehicles'), queryFn: () => get<VehicleView[]>('/supplier/vehicles') });
export const useMembers = () =>
  useQuery({ queryKey: useKey('members'), queryFn: () => get<MemberView[]>('/supplier/members') });
export const useInvitations = (enabled: boolean) =>
  useQuery({
    queryKey: ['invitations'],
    queryFn: () => get<InvitationView[]>('/me/invitations'),
    enabled,
  });

/** The same rule as on the server, so that the app does not offer what will be refused. */
export const canEdit = (status: SupplierStatus) => status !== 'UNDER_REVIEW' && status !== 'REJECTED';

export async function registerSupplier(input: SupplierInput): Promise<void> {
  await http.post('/supplier/profile', input);
  await useSession.getState().setUser(await get<UserView>('/me'), 'supplier_owner');
}
export const saveSupplier = (input: SupplierInput) => http.put('/supplier/profile', input);
export const submitSupplier = () => http.post('/supplier/submit');

export const saveBranch = (id: string | undefined, input: LocationInput) =>
  id ? http.put(`/supplier/locations/${id}`, input) : http.post('/supplier/locations', input);
export const removeBranch = (id: string) => http.delete(`/supplier/locations/${id}`);

export const addVehicle = (input: VehicleInput) => http.post('/supplier/vehicles', input);
export const removeVehicle = (id: string) => http.delete(`/supplier/vehicles/${id}`);

export const inviteMember = (input: z.output<typeof staffInviteSchema>) =>
  http.post('/supplier/members', input);
export const removeMember = (id: string) => http.delete(`/supplier/members/${id}`);

export async function answerInvitation(id: string, accept: boolean): Promise<void> {
  const { data } = await http.post<UserView>(`/me/invitations/${id}`, { accept });
  await useSession.getState().setUser(data);
  await queryClient.invalidateQueries({ queryKey: ['invitations'] });
}

export const sendDocument = async (type: DocumentType, photo: Photo) =>
  http.post('/supplier/documents', { type, uploadId: await uploadPhoto('DOCUMENT', photo) });
export const documentLink = async (id: string) => (await get<LinkView>(`/supplier/documents/${id}`)).url;
