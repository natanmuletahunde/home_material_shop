import { UPLOAD_TYPES, type UploadTicket, type UploadType } from '@hm/shared';
import { AxiosError } from 'axios';
import { File, Paths } from 'expo-file-system';
import {
  type ImagePickerOptions,
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  UIImagePickerPreferredAssetRepresentationMode,
} from 'expo-image-picker';
import { Platform } from 'react-native';
import { http } from './client';
import { newKey } from './queries';

export type Purpose = 'DOCUMENT' | 'PROOF' | 'COMPLAINT' | 'REFUND';
export interface Photo {
  uri: string;
  contentType: UploadType;
}

const options: ImagePickerOptions = {
  mediaTypes: ['images'],
  // Small enough for a slow connection, and text on a licence stays readable.
  quality: 0.7,
  exif: false,
  // iPhones otherwise hand over HEIC photos, which the server does not accept.
  preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible,
};

/** Null when the person changed their mind, 'refused' when the camera is not allowed. */
export async function pickPhoto(source: 'camera' | 'library'): Promise<Photo | 'refused' | null> {
  if (source === 'camera' && !(await requestCameraPermissionsAsync()).granted) return 'refused';
  const result =
    source === 'camera' ? await launchCameraAsync(options) : await launchImageLibraryAsync(options);
  const asset = result.assets?.[0];
  if (!asset) return null;
  const contentType = UPLOAD_TYPES.find((type) => type === asset.mimeType) ?? 'image/jpeg';
  return { uri: asset.uri, contentType };
}

/** The file goes straight to storage; the server then checks it when it is used. */
export async function uploadPhoto(purpose: Purpose, photo: Photo): Promise<string> {
  const content = await (await fetch(photo.uri)).blob();
  const { data: ticket } = await http.post<UploadTicket>('/uploads', {
    purpose,
    contentType: photo.contentType,
    sizeBytes: content.size,
  });
  const headers = { 'Content-Type': photo.contentType };
  const sent = await fetch(ticket.url, { method: 'PUT', headers, body: content }).catch(() => {
    throw new AxiosError('Upload failed', AxiosError.ERR_NETWORK);
  });
  if (!sent.ok) throw new Error(`Upload answered ${sent.status}`);
  return ticket.uploadId;
}
export const uploadPhotos = (purpose: Purpose, photos: readonly Photo[]) =>
  Promise.all(photos.map((photo) => uploadPhoto(purpose, photo)));

/** The phone may empty the folder of the camera at any time, so photos that must wait are copied. */
export async function keepPhoto(photo: Photo): Promise<Photo> {
  if (Platform.OS === 'web') return photo;
  const copy = new File(Paths.document, `${newKey()}.jpg`);
  await new File(photo.uri).copy(copy);
  return { ...photo, uri: copy.uri };
}
export function forgetPhoto(photo: Photo): void {
  if (Platform.OS === 'web') return;
  const file = new File(photo.uri);
  if (file.exists) file.delete();
}
