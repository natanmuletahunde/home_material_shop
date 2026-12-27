import { randomUUID } from 'node:crypto';
import { type ApiErrorBody, ERROR_STATUS, translate } from '@hm/shared';
import cors from 'cors';
import express, { type ErrorRequestHandler, type Express, Router } from 'express';
import helmet from 'helmet';
import type { Logger } from 'pino';
import { pinoHttp } from 'pino-http';
import { workerIsRunning } from './jobs/runner';
import { addressRoutes } from './modules/addresses/address.routes';
import { adminRoutes } from './modules/admin/admin.routes';
import { auditRoutes } from './modules/audit/audit.routes';
import { authRoutes } from './modules/auth/auth.routes';
import { createAuthenticate } from './modules/auth/session.service';
import { cartRoutes } from './modules/cart/cart.routes';
import { catalogueRoutes } from './modules/catalogue/catalogue.routes';
import { checkoutRoutes } from './modules/checkout/checkout.routes';
import { complaintRoutes } from './modules/complaints/complaint.routes';
import { deliveryRoutes } from './modules/deliveries/delivery.routes';
import { inventoryRoutes } from './modules/inventory/inventory.routes';
import { marketRoutes } from './modules/market/market.routes';
import { notificationRoutes } from './modules/notifications/notification.routes';
import { offerRoutes } from './modules/offers/offer.routes';
import { orderRoutes } from './modules/orders/order.routes';
import { paymentRoutes } from './modules/payments/payment.routes';
import { reviewRoutes } from './modules/reviews/review.routes';
import { settingsRoutes } from './modules/settings/settings.routes';
import { supplierRoutes } from './modules/suppliers/supplier.routes';
import { uploadRoutes } from './modules/uploads/upload.routes';
import { userRoutes } from './modules/users/user.routes';
import { databaseIsReady } from './platform/database';
import { AppError } from './platform/errors';
import { type Deps, mountRoutes, type Route, requestLanguage, route } from './platform/http';
import { SignedFileStorage } from './platform/storage';
import { serveWebsites } from './platform/websites';

const systemRoutes = [
  route({
    id: 'health',
    method: 'get',
    path: '/health',
    access: 'public',
    handle: async ({ deps }) => {
      if (!databaseIsReady()) return { status: 'degraded', database: false };
      return { status: 'ok', database: true, worker: await workerIsRunning(deps.now()) };
    },
  }),
];

export const ROUTES: readonly Route[] = [
  ...authRoutes,
  ...userRoutes,
  ...uploadRoutes,
  ...supplierRoutes,
  ...catalogueRoutes,
  ...offerRoutes,
  ...inventoryRoutes,
  ...marketRoutes,
  ...addressRoutes,
  ...cartRoutes,
  ...checkoutRoutes,
  ...orderRoutes,
  ...deliveryRoutes,
  ...paymentRoutes,
  ...complaintRoutes,
  ...reviewRoutes,
  ...notificationRoutes,
  ...settingsRoutes,
  ...adminRoutes,
  ...auditRoutes,
  ...systemRoutes,
];

/** Input the JSON reader refuses: broken JSON, too large, or a wrong character set. */
function isBadInput(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

export function createApp(deps: Deps, logger: Logger, files?: SignedFileStorage): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', deps.config.TRUST_PROXY);
  const isPublic = deps.config.PUBLIC_URL.startsWith('https:');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Pictures come from this server and from the phone itself before they are sent.
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'", 'data:', 'blob:'],
          ...(isPublic ? {} : { 'upgrade-insecure-requests': null }),
        },
      },
    }),
  );
  app.use(
    cors({
      origin: deps.config.CORS_ORIGINS,
      credentials: true,
      allowedHeaders: [
        'Authorization',
        'Content-Type',
        'Accept-Language',
        'X-Active-Role',
        'X-CSRF-Token',
        'Idempotency-Key',
      ],
      exposedHeaders: ['X-Request-Id'],
    }),
  );
  // The address of a file link is a key to that file, so it is handled before requests are logged.
  if (files) app.use(SignedFileStorage.PATH, files.router());
  app.use(
    pinoHttp({
      logger,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      serializers: {
        req: (req) => ({ id: req.id, method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  const router = Router();
  mountRoutes(router, ROUTES, deps, createAuthenticate(deps));
  app.use('/api/v1', router);
  if (deps.config.WEB_FOLDER) serveWebsites(app, deps.config.WEB_FOLDER);
  app.use(() => {
    throw new AppError('NOT_FOUND');
  });

  const onError: ErrorRequestHandler = (error, req, res, next) => {
    if (res.headersSent) return next(error);
    const known =
      error instanceof AppError ? error : new AppError(isBadInput(error) ? 'VALIDATION' : 'INTERNAL');
    if (known.code === 'INTERNAL') logger.error({ err: error, requestId: req.id }, 'Unexpected error');
    const body: ApiErrorBody = {
      code: known.code,
      message: translate(requestLanguage(req), `error.${known.code}`),
      ...known.extra,
      requestId: String(req.id ?? '-'),
    };
    const wait = known.extra.details?.retryAfterSeconds;
    if (typeof wait === 'number') res.setHeader('Retry-After', String(wait));
    res.status(ERROR_STATUS[known.code]).json(body);
  };
  app.use(onError);
  return app;
}
