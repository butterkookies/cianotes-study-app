import { betterAuth, type BetterAuthOptions } from 'better-auth';

export interface AuthConfig {
  baseURL: string;
  secret: string;
  trustedOrigins: string[];
  database?: BetterAuthOptions['database'];
  google?: {
    clientId: string;
    clientSecret: string;
  };
  /** Defaults to true (HttpOnly; Secure; SameSite=Lax). Override only for plain-HTTP local dev tests. */
  useSecureCookies?: boolean;
}

/**
 * Pure configuration builder for Better Auth (`>= 1.7.30 < 1.8.0`).
 *
 * Security invariants:
 * - Enables ONLY `emailAndPassword` (uses Better Auth's built-in salted scrypt KDF by default;
 *   never installs banned plugins: magicLink, emailOTP, oauthProxy, electron, or sso).
 * - Enables `socialProviders.google` with minimal sign-in scopes (`openid email profile`) and
 *   strict verified-email account linking (`requireLocalEmailVerified: true`, `allowDifferentEmails: false`).
 * - Disables stateless `cookieCache` (`enabled: false`) so revocations take effect immediately.
 * - Enforces `HttpOnly; Secure; SameSite=Lax` cookies and explicit `trustedOrigins`.
 */
export function buildAuthOptions(config: AuthConfig): BetterAuthOptions {
  if (!config.secret || config.secret.length < 32) {
    throw new Error('Auth secret must be at least 32 characters long');
  }
  if (config.trustedOrigins.length === 0) {
    throw new Error('At least one trustedOrigin must be configured');
  }

  const useSecureCookies = config.useSecureCookies ?? true;

  const options: BetterAuthOptions = {
    appName: 'CiaNotes',
    baseURL: config.baseURL,
    basePath: '/api/auth',
    secret: config.secret,
    trustedOrigins: [...config.trustedOrigins],
    database: config.database,
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    socialProviders: config.google
      ? {
          google: {
            clientId: config.google.clientId,
            clientSecret: config.google.clientSecret,
            scope: ['openid', 'email', 'profile'],
            disableImplicitSignUp: false,
          },
        }
      : {},
    account: {
      accountLinking: {
        enabled: true,
        // Require verified local email before implicit linking with OAuth provider.
        requireLocalEmailVerified: true,
        allowDifferentEmails: false,
      },
    },
    session: {
      cookieCache: {
        enabled: false,
      },
    },
    advanced: {
      useSecureCookies,
      defaultCookieAttributes: {
        httpOnly: true,
        secure: useSecureCookies,
        sameSite: 'lax',
      },
    },
    plugins: [],
  };

  return options;
}

export function createAuth(config: AuthConfig) {
  return betterAuth(buildAuthOptions(config));
}

export type AuthInstance = ReturnType<typeof createAuth>;
