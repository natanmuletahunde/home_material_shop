import type { Language, Role, RoleGrant, UserView } from '@hm/shared';
import type { NextFunction, Request, RequestHandler, Response, Router } from 'express';
import type { ZodType } from 'zod';
import type { Config } from '../config';
import type { RoadDistance } from './distance';
import { AppError, invalidField } from './errors';
import type { PushSender } from './push';
import type { SmsSender } from './sms';
import type { FileStorage } from './storage';

/** Everything a service needs from outside. Tests pass fakes and a fixed clock. */
export interface Deps {
  config: Config;
  sms: SmsSender;
  storage: FileStorage;
  push: PushSender;
  roads: RoadDistance;
  now: () => Date;
}

export interface Actor {
  userId: string;
  sessionId: string;
  user: UserView;
  /** The role this request acts as, after checking that the account holds it. */
  role: RoleGrant;
  requestId?: string;
}

export interface RouteContext<Body, Query> {
  deps: Deps;
  body: Body;
  query: Query;
  /** A record ID from the address. Anything that is not an ID counts as not found. */
  id: (name: string) => string;
  language: Language;
  ip: string;
  req: Request;
  res: Response;
}

type Access = 'public' | 'any' | readonly Role[];
type ContextFor<A extends Access, B, Q> = RouteContext<B, Q> &
  (A extends 'public' ? unknown : { actor: Actor });

export interface Route {
  id: string;
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  access: Access;
  status: number;
  body?: ZodType;
  query?: ZodType;
  // biome-ignore lint/suspicious/noExplicitAny: route() below checks each handler against its own schemas
  handle: (context: any) => Promise<unknown>;
}

/** Declares one endpoint. Tests compare the id, path, access and status with the API design. */
export function route<const A extends Access, B = undefined, Q = undefined>(definition: {
  id: string;
  method: Route['method'];
  path: string;
  access: A;
  status?: number;
  body?: ZodType<B>;
  query?: ZodType<Q>;
  handle: (context: ContextFor<A, B, Q>) => Promise<unknown>;
}): Route {
  return { status: 200, ...definition };
}

function parse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value ?? {});
  if (result.success) return result.data;
  throw new AppError('VALIDATION', {
    fields: result.error.issues.map((issue) => ({
      path: issue.path.join('.') || (issue.code === 'unrecognized_keys' ? issue.keys.join(', ') : '(body)'),
      message: issue.message,
    })),
  });
}

export function requestLanguage(req: Request): Language {
  return req.acceptsLanguages('en', 'am') === 'am' ? 'am' : 'en';
}

/** Sent with actions that must not happen twice when a request is repeated. */
export function idempotencyKey(req: Request): string {
  const key = req.get('Idempotency-Key') ?? '';
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(key)) {
    throw invalidField('Idempotency-Key', 'must be a UUID');
  }
  return key.toLowerCase();
}

export type Authenticate = (req: Request, access: 'any' | readonly Role[]) => Promise<Actor>;

export function mountRoutes(
  router: Router,
  routes: readonly Route[],
  deps: Deps,
  authenticate: Authenticate,
) {
  for (const definition of routes) {
    const handler: RequestHandler = async (req: Request, res: Response, _next: NextFunction) => {
      // Access is decided before the input is read, so strangers learn nothing from validation messages.
      const actor = definition.access === 'public' ? undefined : await authenticate(req, definition.access);
      const context = {
        deps,
        actor,
        body: definition.body ? parse(definition.body, req.body) : undefined,
        query: definition.query ? parse(definition.query, req.query) : undefined,
        id: (name: string) => {
          const value = String(req.params[name]);
          if (!/^[0-9a-f]{24}$/.test(value)) throw new AppError('NOT_FOUND');
          return value;
        },
        language: actor?.user.language ?? requestLanguage(req),
        ip: req.ip ?? 'unknown',
        req,
        res,
      };
      const result = await definition.handle(context);
      if (result === undefined) res.status(definition.status === 200 ? 204 : definition.status).end();
      else res.status(definition.status).json(result);
    };
    router[definition.method](definition.path, handler);
  }
}
