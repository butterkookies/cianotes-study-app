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
import { createAiRoutes, type AiRoutesDeps } from './routes/ai.js';
import { createGoogleRoutes, type GoogleRoutesDeps } from './routes/google.js';
import { createLibraryRoutes, type LibraryRoutesDeps } from './routes/library.js';
import { createLocalBlobRoutes, type LocalBlobRoutesDeps } from './devStore.js';

export * from './db/schema.js';
export * from './db/rls.js';
export * from './db/repositories.js';
export * from './auth/auth.js';
export * from './auth/middleware.js';
export * from './assets/magicBytes.js';
export * from './assets/r2Presigner.js';
export * from './assets/routes.js';
export * from './sync/hocuspocus.js';
export * from './services/googleVault.js';
export * from './services/googleOAuth.js';
export * from './services/googleDrive.js';
export * from './services/googleDocs.js';
export * from './services/geminiStudy.js';
export * from './routes/google.js';
export * from './routes/ai.js';
export * from './routes/library.js';
export * from './devStore.js';

export const MAX_API_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

export interface ApiCapabilities {
  gemini: boolean;
  google: boolean;
  storage: 'r2' | 'local';
  authMode: 'better-auth' | 'local';
  wsUrl?: string;
}

export interface ApiAppDeps {
  resolveSession: SessionResolver;
  assets: AssetRoutesDeps;
  syncReviewCards: (
    userId: string,
    request: ReviewCardDeltaSyncRequest,
  ) => Promise<ReviewCardDeltaSyncResponse>;
  authHandler?: (request: Request) => Promise<Response> | Response;
  csp?: CspOverrides;
  google?: GoogleRoutesDeps;
  ai?: AiRoutesDeps;
  library?: LibraryRoutesDeps;
  localBlobs?: LocalBlobRoutesDeps;
  corsOrigins?: string[];
  capabilities?: ApiCapabilities;
}

/**
 * Constructs the Hono v5 API app with global security headers, explicit allowlist CORS,
 * 10 MB API body cap (local blob PUT enforces its own per-MIME limits), public health/auth
 * endpoints, and explicit `requireAuth` guards on all protected routes.
 */
export function createApiApp(deps: ApiAppDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();
  const allowedOrigins = new Set((deps.corsOrigins ?? []).map((origin) => origin.trim()).filter(Boolean));
  const apiBodyLimit = bodyLimit({
    maxSize: MAX_API_BODY_BYTES,
    onError: (c) =>
      c.json(
        { error: 'payload_too_large', message: 'Request body exceeds 10 MB limit' },
        413,
      ),
  });

  app.use('*', securityHeaders(deps.csp));

  if (allowedOrigins.size > 0) {
    app.use('/api/*', async (c, next) => {
      const origin = c.req.header('origin');
      const allowOrigin = origin && allowedOrigins.has(origin) ? origin : null;
      if (c.req.method === 'OPTIONS') {
        if (allowOrigin) {
          c.header('Access-Control-Allow-Origin', allowOrigin);
          c.header('Vary', 'Origin');
          c.header('Access-Control-Allow-Credentials', 'true');
          c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
          c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
        }
        return c.body(null, 204);
      }
      await next();
      if (allowOrigin) {
        c.header('Access-Control-Allow-Origin', allowOrigin);
        c.header('Vary', 'Origin');
        c.header('Access-Control-Allow-Credentials', 'true');
        c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        c.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
      }
    });
  }

  app.use('/api/*', async (c, next) => {
    if (c.req.path.startsWith('/api/local-blobs/')) {
      return next();
    }
    return apiBodyLimit(c, next);
  });

  app.get('/api/health', (c) => {
    return c.json(
      {
        status: 'ok',
        service: 'cianotes-api',
        timestamp: new Date().toISOString(),
        ...(deps.capabilities ? { capabilities: deps.capabilities } : {}),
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

  if (deps.localBlobs) {
    app.route('/api/local-blobs', createLocalBlobRoutes(deps.localBlobs));
  }

  // Explicit per-route authentication (never Hono `except()`).
  const authMiddleware = requireAuth(deps.resolveSession);
  app.use('/api/assets/*', authMiddleware);
  app.route('/api/assets', createAssetRoutes(deps.assets));

  app.use('/api/library', authMiddleware);
  app.use('/api/library/*', authMiddleware);
  if (deps.library) {
    app.route('/api/library', createLibraryRoutes(deps.library));
  } else {
    app.all('/api/library', (c) =>
      c.json({ error: 'library_unavailable', message: 'Library store is not configured' }, 503),
    );
    app.all('/api/library/*', (c) =>
      c.json({ error: 'library_unavailable', message: 'Library store is not configured' }, 503),
    );
  }

  app.use('/api/integrations/google/*', authMiddleware);
  if (deps.google) {
    app.route('/api/integrations/google', createGoogleRoutes(deps.google));
  } else {
    app.all('/api/integrations/google/*', (c) =>
      c.json(
        { error: 'google_integrations_unavailable', message: 'Google integrations are not configured' },
        503,
      ),
    );
  }

  app.use('/api/ai/*', authMiddleware);
  if (deps.ai) {
    app.route('/api/ai', createAiRoutes(deps.ai));
  } else {
    app.all('/api/ai/*', (c) =>
      c.json({ error: 'ai_unavailable', message: 'AI study service is not configured' }, 503),
    );
  }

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
