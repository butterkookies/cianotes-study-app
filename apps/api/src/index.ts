import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import {
  ReviewCardDeltaSyncRequestSchema,
  ReviewCardDeltaSyncResponseSchema,
  type ReviewCardDeltaSyncRequest,
  type ReviewCardDeltaSyncResponse,
} from '@cianotes/shared-types';
import { createAssetRoutes, type AssetRoutesDeps } from './assets/routes.js';
import {
  requireAuth,
  securityHeaders,
  type ApiEnv,
  type CspOverrides,
  type SessionResolver,
} from './auth/middleware.js';

export * from './db/schema.js';
export * from './db/rls.js';
export * from './auth/auth.js';
export * from './auth/middleware.js';
export * from './assets/magicBytes.js';
export * from './assets/r2Presigner.js';
export * from './assets/routes.js';
export * from './sync/hocuspocus.js';

export const MAX_API_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ApiAppDeps {
  resolveSession: SessionResolver;
  assets: AssetRoutesDeps;
  syncReviewCards: (
    userId: string,
    request: ReviewCardDeltaSyncRequest,
  ) => Promise<ReviewCardDeltaSyncResponse>;
  authHandler?: (request: Request) => Promise<Response> | Response;
  csp?: CspOverrides;
}

/**
 * Constructs the Hono v5 API app with global security headers, 10 MB API body cap,
 * public health/auth endpoints, and explicit `requireAuth` guards on all protected routes.
 */
export function createApiApp(deps: ApiAppDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.use('*', securityHeaders(deps.csp));
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: MAX_API_BODY_BYTES,
      onError: (c) =>
        c.json(
          { error: 'payload_too_large', message: 'Request body exceeds 10 MB limit' },
          413,
        ),
    }),
  );

  app.get('/api/health', (c) => {
    return c.json(
      {
        status: 'ok',
        service: 'cianotes-api',
        timestamp: new Date().toISOString(),
      },
      200,
    );
  });

  app.all('/api/auth/*', async (c) => {
    if (!deps.authHandler) {
      return c.json({ error: 'auth_unavailable', message: 'Auth handler is not configured' }, 503);
    }
    return deps.authHandler(c.req.raw);
  });

  // Explicit per-route authentication (never Hono `except()`).
  const authMiddleware = requireAuth(deps.resolveSession);
  app.use('/api/assets/*', authMiddleware);
  app.route('/api/assets', createAssetRoutes(deps.assets));

  app.post('/api/sync/review-cards', authMiddleware, async (c) => {
    const session = c.get('session');

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
    }

    const parsed = ReviewCardDeltaSyncRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: 'validation_error',
          message: 'Invalid review-card delta sync payload',
          issues: parsed.error.issues,
        },
        400,
      );
    }

    // Reject any cross-tenant card mutation attempt before invoking storage layer.
    const crossTenantCard = parsed.data.changes.find((card) => card.userId !== session.userId);
    if (crossTenantCard) {
      return c.json(
        { error: 'forbidden', message: 'Cross-tenant review card mutation denied' },
        403,
      );
    }

    const result = await deps.syncReviewCards(session.userId, parsed.data);
    return c.json(ReviewCardDeltaSyncResponseSchema.parse(result), 200);
  });

  app.onError((_err, c) => {
    return c.json({ error: 'internal_error', message: 'An unexpected error occurred' }, 500);
  });

  return app;
}
