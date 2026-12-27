/**
 * Options for every schema: an unknown field is an error instead of being dropped silently.
 * Set on each schema, because a global setting comes too late for schemas created during import.
 */
export const STRICT = { strict: 'throw', strictQuery: 'throw' } as const;
