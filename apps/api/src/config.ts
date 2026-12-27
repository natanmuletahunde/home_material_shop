import { z } from 'zod';

const secret = z.string().min(32, 'must be at least 32 characters');

/** An empty line in an environment file counts as missing. */
const optional = <T extends z.ZodType>(type: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), type.optional());

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'staging', 'production']),
    PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
    LOG_LEVEL: z.enum(['silent', 'error', 'warn', 'info', 'debug']).default('info'),
    MONGODB_URI: z.string().startsWith('mongodb'),
    JWT_SECRET: secret,
    OTP_PEPPER: secret,
    /** 32 random bytes: 64 hexadecimal characters, or base64 as some hosting services create it. */
    FIELD_ENCRYPTION_KEY: z
      .string()
      .regex(/^([0-9a-f]{64}|[\w+/-]{43}=?)$/, 'must be 32 bytes as 64 hexadecimal characters or base64')
      .transform((value) => (value.length === 64 ? value : Buffer.from(value, 'base64').toString('hex'))),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean),
      ),
    /** Number of trusted proxies in front of the API. Wrong values let callers fake their address. */
    TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
    SMS_PROVIDER: z.enum(['fake', 'demo']),
    /** Login code for the made-up numbers of a demonstration. Only together with SMS_PROVIDER=demo. */
    DEMO_CODE: optional(z.string().regex(/^\d{6}$/, 'must be six digits')),
    PUSH_PROVIDER: z.enum(['none', 'expo']).default('none'),
    STORAGE_PROVIDER: z.enum(['local', 'database']),
    /** Without it, distances are estimated and marked as such. */
    GOOGLE_MAPS_API_KEY: optional(z.string().min(20)),
    /** True when this process also does the work of the worker. */
    RUN_JOBS: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** Folder with the built websites "app" and "admin", when this server also delivers them. */
    WEB_FOLDER: optional(z.string()),
    /** Address of this API as the phone sees it. Used in links to locally stored files. */
    PUBLIC_URL: z.url().default('http://localhost:4000'),
  })
  .superRefine((value, context) => {
    if (value.STORAGE_PROVIDER === 'local' && ['staging', 'production'].includes(value.NODE_ENV)) {
      context.addIssue({
        code: 'custom',
        path: ['STORAGE_PROVIDER'],
        message: 'local storage is for local use only',
      });
    }
    if (value.NODE_ENV === 'production' && !value.PUBLIC_URL.startsWith('https:')) {
      context.addIssue({
        code: 'custom',
        path: ['PUBLIC_URL'],
        message: 'must begin with https in production',
      });
    }
    if (value.SMS_PROVIDER === 'fake' && ['staging', 'production'].includes(value.NODE_ENV)) {
      context.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'the fake sender is for local use only',
      });
    }
    if ((value.SMS_PROVIDER === 'demo') !== (value.DEMO_CODE !== undefined)) {
      context.addIssue({
        code: 'custom',
        path: ['DEMO_CODE'],
        message: 'goes together with the demo sender',
      });
    }
    // A fixed code in production would let anybody in.
    if (value.SMS_PROVIDER === 'demo' && value.NODE_ENV === 'production') {
      context.addIssue({
        code: 'custom',
        path: ['SMS_PROVIDER'],
        message: 'the demo sender is for demonstrations only',
      });
    }
    if (value.JWT_SECRET === value.OTP_PEPPER) {
      context.addIssue({ code: 'custom', path: ['OTP_PEPPER'], message: 'must differ from JWT_SECRET' });
    }
  });

export type Config = z.output<typeof schema>;

/** Stops the server at startup when something is missing. Values are never printed. */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const result = schema.safeParse(env);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
    throw new Error(`Configuration is not valid:\n${problems.join('\n')}`);
  }
  return result.data;
}
