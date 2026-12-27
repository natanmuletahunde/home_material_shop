import { type ApiErrorBody, ERROR_STATUS, type ErrorCode } from '@hm/shared';
import { isAxiosError } from 'axios';
import type { Text } from '../i18n';

export function errorCode(error: unknown): ErrorCode | null {
  const code = isAxiosError<ApiErrorBody>(error) ? error.response?.data?.code : undefined;
  return code && code in ERROR_STATUS ? code : null;
}

/** The entries the server did not accept, by name. */
export function refusedFields(error: unknown): string[] {
  const fields = isAxiosError<ApiErrorBody>(error) ? error.response?.data?.fields : undefined;
  return fields?.map((field) => field.path) ?? [];
}

/** Facts the server adds to a refusal, such as the amount that is still allowed. */
export const errorDetails = (error: unknown): Record<string, unknown> =>
  (isAxiosError<ApiErrorBody>(error) ? error.response?.data?.details : undefined) ?? {};

export const isOffline = (error: unknown): boolean => isAxiosError(error) && !error.response;

/** Plain words for any failure, in the language the person is using. */
export function errorText(error: unknown, text: Text): string {
  const code = errorCode(error);
  if (code) return text(`error.${code}`);
  if (isAxiosError(error) && !error.response) return text('common.offline');
  return text('error.INTERNAL');
}
