import type { MiddlewareHandler } from 'hono';
import { UuidSchema } from '@cianotes/shared-types';

export interface AuthenticatedSession {
  userId: string;
  email: string;
  emailVerified: boolean;
  sessionId: string;
  expiresAt: Date | string;
}

export type SessionResolver = (request: Request) => Promise<AuthenticatedSession | null>;

export type ApiEnv = {
  Variables: {
    session: AuthenticatedSession;
  };
};

export interface CspOverrides {
  apiOrigin?: string;
  wsOrigin?: string;
}

/**
 * Builds CiaNotes' strict CSP header matching master plan §4.5.
 * Prohibits arbitrary JS eval (allows only wasm-unsafe-eval for WebAssembly runtimes).
 */
export function buildContentSecurityPolicy(overrides: CspOverrides = {}): string {
  const apiOrigin = overrides.apiOrigin ?? 'https://api.cianotes.app';
  const wsOrigin = overrides.wsOrigin ?? 'wss://api.cianotes.app';

  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://apis.google.com",
    "worker-src 'self' blob:",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' blob: data: https://*.r2.cloudflarestorage.com https://*.googleusercontent.com",
    `connect-src 'self' ${apiOrigin} ${wsOrigin} https://*.r2.cloudflarestorage.com https://www.googleapis.com`,
    'frame-src https://docs.google.com https://accounts.google.com',
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const CONTENT_SECURITY_POLICY = buildContentSecurityPolicy();

export const STRICT_TRANSPORT_SECURITY = 'max-age=63072000; includeSubDomains; preload';
export const PERMISSIONS_POLICY = 'camera=(self), microphone=(), geolocation=(), payment=()';

/**
 * Attaches hardened security response headers to every API response.
 */
export function securityHeaders(overrides?: CspOverrides): MiddlewareHandler {
  const csp = overrides ? buildContentSecurityPolicy(overrides) : CONTENT_SECURITY_POLICY;
  return async (c, next) => {
    await next();
    c.header('Content-Security-Policy', csp);
    c.header('Strict-Transport-Security', STRICT_TRANSPORT_SECURITY);
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin');
    c.header('Permissions-Policy', PERMISSIONS_POLICY);
  };
}

/**
 * Explicit authentication middleware to mount directly on protected Hono routes.
 * Never use Hono's `except()` middleware for authentication boundaries.
 */
export function requireAuth(resolveSession: SessionResolver): MiddlewareHandler<ApiEnv> {
  return async (c, next) => {
    let session: AuthenticatedSession | null = null;
    try {
      session = await resolveSession(c.req.raw);
    } catch {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    if (!session) {
      return c.json({ error: 'unauthorized', message: 'Authentication required' }, 401);
    }

    const parsedUserId = UuidSchema.safeParse(session.userId);
    if (!parsedUserId.success) {
      return c.json({ error: 'unauthorized', message: 'Invalid session identity' }, 401);
    }

    c.set('session', { ...session, userId: parsedUserId.data });
    await next();
  };
}
