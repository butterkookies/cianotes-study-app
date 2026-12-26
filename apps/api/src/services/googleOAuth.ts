import crypto from 'node:crypto';
import { z } from 'zod';
import { UuidSchema } from '@cianotes/shared-types';
import {
  decryptTokenForUser,
  encryptTokenForUser,
  type EncryptedTokenPayload,
  type VaultKeyMap,
} from './googleVault.js';

export const GOOGLE_DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file' as const;
export const GOOGLE_DOCS_SCOPE = 'https://www.googleapis.com/auth/documents' as const;

export const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth' as const;
export const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token' as const;
export const GOOGLE_REVOKE_ENDPOINT = 'https://accounts.google.com/o/oauth2/revoke' as const;

export const MAX_PICKER_TTL_SECONDS = 300;
export const DEFAULT_PICKER_TTL_SECONDS = 300;
export const DEFAULT_PICKER_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.google-apps.document',
] as const;

/** Restricted Google Drive scopes prohibited by CiaNotes security/CASA policy. */
export const RESTRICTED_GOOGLE_SCOPES: ReadonlySet<string> = new Set([
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
]);

export const ALLOWED_GOOGLE_SCOPES: ReadonlySet<string> = new Set([
  'openid',
  'email',
  'profile',
  GOOGLE_DRIVE_FILE_SCOPE,
  GOOGLE_DOCS_SCOPE,
]);

export class RestrictedScopeError extends Error {
  readonly scope: string;

  constructor(scope: string, message?: string) {
    super(
      message ??
        `Google OAuth scope "${scope}" is restricted or disallowed; use incremental drive.file (and optional documents)`,
    );
    this.name = 'RestrictedScopeError';
    this.scope = scope;
  }
}

export class GoogleOAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 502) {
    super(message);
    this.name = 'GoogleOAuthError';
    this.code = code;
    this.status = status;
  }
}

export interface StoredGoogleVaultRow {
  userId: string;
  provider: 'google';
  providerAccountId: string;
  grantedScopes: string[];
  kekVersion: number;
  refreshToken: EncryptedTokenPayload | null;
  accessToken: EncryptedTokenPayload | null;
  accessTokenExpiresAt: string | null;
  updatedAt: string;
}

export interface GoogleOAuthAccountStore {
  getByUserId(userId: string): Promise<StoredGoogleVaultRow | null>;
  upsert(row: StoredGoogleVaultRow): Promise<void>;
  deleteByUserId(userId: string): Promise<void>;
}

export interface GoogleOAuthStatus {
  connected: boolean;
  grantedScopes: string[];
  updatedAt: string | null;
}

export interface PkcePair {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export interface PickerSession {
  pickerToken: string;
  expiresAt: string;
  ttlSeconds: number;
  allowedMimeTypes: readonly string[];
  scopes: string[];
}

const TokenExchangeResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().int().positive(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
});

function parseScopeList(rawScope: string | undefined, fallback: readonly string[]): string[] {
  if (!rawScope || rawScope.trim().length === 0) {
    return [...fallback];
  }
  return Array.from(new Set(rawScope.trim().split(/\s+/).filter(Boolean)));
}

/**
 * Enforces CiaNotes' least-privilege incremental scope allowlist and explicitly rejects
 * restricted full-Drive scopes (`drive`, `drive.readonly`, `drive.metadata.readonly`).
 */
export function assertAllowedGoogleScopes(scopes: readonly string[]): string[] {
  if (scopes.length === 0) {
    throw new RestrictedScopeError('', 'At least one Google OAuth scope is required');
  }

  const normalized: string[] = [];
  for (const raw of scopes) {
    const scope = raw.trim();
    if (!scope) continue;
    const lower = scope.toLowerCase();
    if (RESTRICTED_GOOGLE_SCOPES.has(lower)) {
      throw new RestrictedScopeError(scope);
    }
    if (!ALLOWED_GOOGLE_SCOPES.has(scope)) {
      throw new RestrictedScopeError(
        scope,
        `Google OAuth scope "${scope}" is not in the permitted incremental allowlist`,
      );
    }
    if (!normalized.includes(scope)) {
      normalized.push(scope);
    }
  }

  if (normalized.length === 0) {
    throw new RestrictedScopeError('', 'At least one valid Google OAuth scope is required');
  }
  return normalized;
}

/** Generates a cryptographically random RFC 7636 PKCE verifier/challenge pair (S256). */
export function generatePkcePair(): PkcePair {
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return {
    codeVerifier,
    codeChallenge,
    codeChallengeMethod: 'S256',
  };
}

/** Generates a cryptographically random single-use OAuth state nonce. */
export function generateOAuthState(): string {
  return crypto.randomBytes(32).toString('base64url');
}

/**
 * Builds an incremental non-restricted Google OAuth authorization URL enforcing:
 * - `include_granted_scopes=true`
 * - `access_type=offline`
 * - `code_challenge_method=S256`
 * - rejection of restricted full-Drive scopes.
 */
export function buildIncrementalAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  scopes: readonly string[];
  codeChallenge: string;
  state: string;
  loginHint?: string;
  prompt?: 'consent' | 'select_account';
}): string {
  if (!params.clientId.trim()) {
    throw new Error('Google OAuth clientId is required');
  }
  const parsedRedirect = new URL(params.redirectUri);
  if (
    parsedRedirect.protocol !== 'https:' &&
    !(parsedRedirect.protocol === 'http:' && parsedRedirect.hostname === '127.0.0.1')
  ) {
    throw new Error('Google OAuth redirectUri must use https:// (or http://127.0.0.1 loopback)');
  }
  if (!params.codeChallenge.trim()) {
    throw new Error('PKCE codeChallenge is required');
  }
  if (!params.state.trim()) {
    throw new Error('OAuth state nonce is required');
  }

  const allowedScopes = assertAllowedGoogleScopes(params.scopes);
  const url = new URL(GOOGLE_AUTH_ENDPOINT);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', allowedScopes.join(' '));
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('code_challenge', params.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', params.state);
  if (params.prompt) {
    url.searchParams.set('prompt', params.prompt);
  }
  if (params.loginHint) {
    url.searchParams.set('login_hint', params.loginHint);
  }

  return url.toString();
}

/**
 * Exchanges an authorization code server-side, verifies non-restricted granted scopes,
 * encrypts access/refresh tokens with AES-256-GCM bound to `userId` AAD, and stores the row.
 */
export async function exchangeAndEncryptAuthCode(params: {
  userId: string;
  code: string;
  codeVerifier: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  kekVersion: number;
  keys: VaultKeyMap;
  store: GoogleOAuthAccountStore;
  providerAccountId?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<GoogleOAuthStatus> {
  const userId = UuidSchema.parse(params.userId);
  const fetchFn = params.fetchImpl ?? fetch;
  const nowMs = (params.now ?? (() => Date.now()))();

  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code: params.code,
    code_verifier: params.codeVerifier,
    client_id: params.clientId,
    client_secret: params.clientSecret,
    redirect_uri: params.redirectUri,
  });

  const response = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      'oauth_exchange_failed',
      `Google token exchange failed with status ${response.status}`,
      502,
    );
  }

  const parsed = TokenExchangeResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new GoogleOAuthError(
      'oauth_invalid_token_response',
      'Google token endpoint returned an invalid payload',
      502,
    );
  }

  const grantedScopes = assertAllowedGoogleScopes(
    parseScopeList(parsed.data.scope, [GOOGLE_DRIVE_FILE_SCOPE]),
  );

  const existing = await params.store.getByUserId(userId);
  const encryptedAccess = encryptTokenForUser({
    userId,
    plaintext: parsed.data.access_token,
    kekVersion: params.kekVersion,
    keys: params.keys,
  });
  const encryptedRefresh = parsed.data.refresh_token
    ? encryptTokenForUser({
        userId,
        plaintext: parsed.data.refresh_token,
        kekVersion: params.kekVersion,
        keys: params.keys,
      })
    : existing?.refreshToken ?? null;

  const updatedAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + parsed.data.expires_in * 1000).toISOString();

  await params.store.upsert({
    userId,
    provider: 'google',
    providerAccountId: params.providerAccountId ?? existing?.providerAccountId ?? `google:${userId}`,
    grantedScopes,
    kekVersion: params.kekVersion,
    accessToken: encryptedAccess,
    refreshToken: encryptedRefresh,
    accessTokenExpiresAt: expiresAt,
    updatedAt,
  });

  return {
    connected: true,
    grantedScopes,
    updatedAt,
  };
}

/**
 * Returns a valid decrypted Google access token for the user, transparently refreshing
 * via the AES-256-GCM encrypted refresh token when expired or nearing expiry.
 */
export async function getValidAccessToken(params: {
  userId: string;
  clientId: string;
  clientSecret: string;
  kekVersion: number;
  keys: VaultKeyMap;
  store: GoogleOAuthAccountStore;
  fetchImpl?: typeof fetch;
  now?: () => number;
  minTtlSeconds?: number;
}): Promise<{ accessToken: string; expiresAt: string; grantedScopes: string[] }> {
  const userId = UuidSchema.parse(params.userId);
  const nowMs = (params.now ?? (() => Date.now()))();
  const minTtlMs = (params.minTtlSeconds ?? 60) * 1000;

  const row = await params.store.getByUserId(userId);
  if (!row) {
    throw new GoogleOAuthError('google_not_connected', 'Google Drive is not connected', 404);
  }

  const expiresMs = row.accessTokenExpiresAt ? Date.parse(row.accessTokenExpiresAt) : 0;
  if (row.accessToken && Number.isFinite(expiresMs) && expiresMs - nowMs > minTtlMs) {
    const accessToken = decryptTokenForUser({
      userId,
      encrypted: row.accessToken,
      keys: params.keys,
    });
    return {
      accessToken,
      expiresAt: row.accessTokenExpiresAt ?? new Date(expiresMs).toISOString(),
      grantedScopes: [...row.grantedScopes],
    };
  }

  if (!row.refreshToken) {
    throw new GoogleOAuthError(
      'google_refresh_missing',
      'Stored Google session expired and no refresh token is available',
      401,
    );
  }

  const refreshToken = decryptTokenForUser({
    userId,
    encrypted: row.refreshToken,
    keys: params.keys,
  });
  const fetchFn = params.fetchImpl ?? fetch;

  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: params.clientId,
    client_secret: params.clientSecret,
  });

  const response = await fetchFn(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });

  if (!response.ok) {
    throw new GoogleOAuthError(
      'oauth_refresh_failed',
      `Google token refresh failed with status ${response.status}`,
      401,
    );
  }

  const parsed = TokenExchangeResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new GoogleOAuthError(
      'oauth_invalid_token_response',
      'Google refresh endpoint returned an invalid payload',
      502,
    );
  }

  const grantedScopes = assertAllowedGoogleScopes(
    parseScopeList(parsed.data.scope, row.grantedScopes),
  );
  const newExpiresAt = new Date(nowMs + parsed.data.expires_in * 1000).toISOString();
  const updatedAt = new Date(nowMs).toISOString();

  await params.store.upsert({
    userId,
    provider: 'google',
    providerAccountId: row.providerAccountId,
    grantedScopes,
    kekVersion: params.kekVersion,
    accessToken: encryptTokenForUser({
      userId,
      plaintext: parsed.data.access_token,
      kekVersion: params.kekVersion,
      keys: params.keys,
    }),
    refreshToken: parsed.data.refresh_token
      ? encryptTokenForUser({
          userId,
          plaintext: parsed.data.refresh_token,
          kekVersion: params.kekVersion,
          keys: params.keys,
        })
      : row.refreshToken,
    accessTokenExpiresAt: newExpiresAt,
    updatedAt,
  });

  return {
    accessToken: parsed.data.access_token,
    expiresAt: newExpiresAt,
    grantedScopes,
  };
}

/**
 * Creates a short-lived Google Picker session returning a downscoped access token with
 * a strict TTL cap (<= 300s). Refresh tokens are never exposed to clients.
 */
export async function createPickerSession(params: {
  userId: string;
  clientId: string;
  clientSecret: string;
  kekVersion: number;
  keys: VaultKeyMap;
  store: GoogleOAuthAccountStore;
  ttlSeconds?: number;
  fetchImpl?: typeof fetch;
  now?: () => number;
}): Promise<PickerSession> {
  const nowMs = (params.now ?? (() => Date.now()))();
  const requestedTtl = params.ttlSeconds ?? DEFAULT_PICKER_TTL_SECONDS;
  if (!Number.isInteger(requestedTtl) || requestedTtl <= 0 || requestedTtl > MAX_PICKER_TTL_SECONDS) {
    throw new GoogleOAuthError(
      'invalid_picker_ttl',
      `Picker session TTL must be between 1 and ${MAX_PICKER_TTL_SECONDS} seconds`,
      400,
    );
  }

  const tokenInfo = await getValidAccessToken({
    userId: params.userId,
    clientId: params.clientId,
    clientSecret: params.clientSecret,
    kekVersion: params.kekVersion,
    keys: params.keys,
    store: params.store,
    fetchImpl: params.fetchImpl,
    now: params.now,
  });

  const tokenExpiresMs = Date.parse(tokenInfo.expiresAt);
  const cappedExpiresMs = Math.min(tokenExpiresMs, nowMs + requestedTtl * 1000);
  const effectiveTtlSec = Math.max(1, Math.floor((cappedExpiresMs - nowMs) / 1000));
  const downscopedScopes = tokenInfo.grantedScopes.filter((s) => s === GOOGLE_DRIVE_FILE_SCOPE);

  return {
    pickerToken: tokenInfo.accessToken,
    expiresAt: new Date(cappedExpiresMs).toISOString(),
    ttlSeconds: effectiveTtlSec,
    allowedMimeTypes: [...DEFAULT_PICKER_MIME_TYPES],
    scopes: downscopedScopes.length > 0 ? downscopedScopes : [GOOGLE_DRIVE_FILE_SCOPE],
  };
}

/**
 * Revokes the user's Google OAuth grant via `/o/oauth2/revoke` and always wipes
 * the encrypted vault row so local account disconnection completes cleanly.
 */
export async function revokeAndWipeGoogleAccount(params: {
  userId: string;
  keys: VaultKeyMap;
  store: GoogleOAuthAccountStore;
  fetchImpl?: typeof fetch;
}): Promise<{ revoked: boolean; wiped: boolean }> {
  const userId = UuidSchema.parse(params.userId);
  const row = await params.store.getByUserId(userId);
  if (!row) {
    return { revoked: false, wiped: false };
  }

  const fetchFn = params.fetchImpl ?? fetch;
  let revoked = false;

  try {
    let tokenToRevoke: string | null = null;
    if (row.refreshToken) {
      tokenToRevoke = decryptTokenForUser({
        userId,
        encrypted: row.refreshToken,
        keys: params.keys,
      });
    } else if (row.accessToken) {
      tokenToRevoke = decryptTokenForUser({
        userId,
        encrypted: row.accessToken,
        keys: params.keys,
      });
    }

    if (tokenToRevoke) {
      const response = await fetchFn(GOOGLE_REVOKE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: tokenToRevoke }).toString(),
      });
      revoked = response.ok;
    }
  } finally {
    await params.store.deleteByUserId(userId);
  }

  return { revoked, wiped: true };
}
