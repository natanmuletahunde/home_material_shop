import type { ApiErrorBody, ErrorCode } from '@hm/shared';

/** The only error type services throw on purpose. Anything else becomes INTERNAL. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly extra: Pick<ApiErrorBody, 'fields' | 'details'> = {},
  ) {
    super(code);
    this.name = 'AppError';
  }
}

/** One wrong entry that only the service could notice. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError('VALIDATION', { fields: [{ path, message }] });

/** True when a unique index refused the write; `field` narrows it to the index on that field. */
export function isDuplicateKey(error: unknown, field?: string): boolean {
  const { code, keyPattern } = (error ?? {}) as { code?: unknown; keyPattern?: Record<string, unknown> };
  return code === 11_000 && (!field || field in (keyPattern ?? {}));
}
