import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve, type ServerType } from '@hono/node-server';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import type pg from 'pg';
import { createR2Presigner, type R2Presigner } from './assets/r2Presigner.js';
import { createAuth } from './auth/auth.js';
import type { AuthenticatedSession } from './auth/middleware.js';
import { createPgRepositories, type PgRepositories } from './db/repositories.js';
import { createPgDatabase } from './db/rls.js';
import {
  createLocalBlobStore,
  createLocalDevStore,
  type LocalBlobRoutesDeps,
  type LocalBlobStore,
} from './devStore.js';
import { createApiApp, type ApiCapabilities } from './index.js';
import type { AiRoutesDeps } from './routes/ai.js';
import type { GoogleRoutesDeps } from './routes/google.js';
import {
  DailyTokenBudgetTracker,
  GeminiStudyService,
  createDefaultGeminiClient,
} from './services/geminiStudy.js';
import type { StoredDriveBlobInput } from './services/googleDrive.js';
import { parseVaultKeysFromEnv } from './services/googleVault.js';
import { createHocuspocusServer } from './sync/hocuspocus.js';

export const DEFAULT_CORS_ORIGINS = [
  'http://127.0.0.1:5173',
  'http://localhost:5173',
  'tauri://localhost',
  'http://tauri.localhost',
] as const;

export interface RuntimeServer {
  app: ReturnType<typeof createApiApp>;
  hocuspocus: ReturnType<typeof createHocuspocusServer>;
  httpUrl: string;
  wsUrl: string;
  capabilities: ApiCapabilities;
  start(): Promise<void>;
  stop(): Promise<void>;
}

function parsePort(raw: string | undefined, fallback: number): number {
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
    throw new Error(`Invalid port value: "${raw}"`);
  }
  return parsed;
}

function parseOrigins(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return [...DEFAULT_CORS_ORIGINS];
  const parsed = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : [...DEFAULT_CORS_ORIGINS];
}

function normalizeBetterAuthSession(
  raw: {
    session?: { id: string; userId: string; expiresAt: Date | string };
    user?: { id: string; email: string; emailVerified: boolean };
  } | null,
): AuthenticatedSession | null {
  if (!raw?.session || !raw?.user) return null;
  return {
    userId: raw.user.id,
    email: raw.user.email,
    emailVerified: Boolean(raw.user.emailVerified),
    sessionId: raw.session.id,
    expiresAt: raw.session.expiresAt,
  };
}

/**
 * Constructs the runnable CiaNotes API + Hocuspocus WebSocket runtime.
 * Automatically falls back to the zero-config local devStore and HMAC-signed local blobs
 * when PostgreSQL/Better Auth or Cloudflare R2 environment variables are absent.
 */
export function createRuntimeServer(env: NodeJS.ProcessEnv = process.env): RuntimeServer {
  const host = env.HOST?.trim() || '127.0.0.1';
  const port = parsePort(env.PORT, 8787);
  const wsPort = parsePort(env.WS_PORT, 8788);
  const httpUrl = env.API_PUBLIC_URL?.trim() || `http://${host}:${port}`;
  const wsUrl = env.WS_PUBLIC_URL?.trim() || `ws://${host}:${wsPort}`;
  const corsOrigins = parseOrigins(env.CORS_ORIGINS ?? env.TRUSTED_ORIGINS);
  const blobBaseUrl = env.LOCAL_BLOB_BASE_URL?.trim() || 'http://127.0.0.1:5173';

  const localDataDir =
    env.CIANOTES_LOCAL_DATA_DIR === undefined
      ? '.cianotes-local-data'
      : env.CIANOTES_LOCAL_DATA_DIR.trim() || undefined;

  const databaseUrl = env.DATABASE_URL?.trim();
  const betterAuthSecret = env.BETTER_AUTH_SECRET?.trim();
  const usePostgresAndBetterAuth = Boolean(databaseUrl && betterAuthSecret);

  const googleClientId = env.GOOGLE_CLIENT_ID?.trim();
  const googleClientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const vaultKeys = parseVaultKeysFromEnv(env);
  const hasGoogleConfig = Boolean(googleClientId && googleClientSecret && vaultKeys[1]);

  let pool: pg.Pool | null = null;
  let repositories: PgRepositories;
  let authMode: ApiCapabilities['authMode'];
  let authHandler: (request: Request) => Promise<Response> | Response;
  let resolveSession: (request: Request) => Promise<AuthenticatedSession | null>;
  let resolveSessionFromToken: (
    request: Request,
    token: string,
  ) => Promise<AuthenticatedSession | null>;
  let defaultLocalBlobStore: LocalBlobStore | undefined;

  if (usePostgresAndBetterAuth && databaseUrl && betterAuthSecret) {
    const pgConn = createPgDatabase({
      connectionString: databaseUrl,
      sslRejectUnauthorized: env.DATABASE_SSL_REJECT_UNAUTHORIZED !== 'false',
    });
    pool = pgConn.pool;
    repositories = createPgRepositories(pgConn.db);

    const authBaseUrl = env.BETTER_AUTH_URL?.trim() || httpUrl;
    const auth = createAuth({
      baseURL: authBaseUrl,
      secret: betterAuthSecret,
      trustedOrigins: corsOrigins,
      database: drizzleAdapter(pgConn.db, { provider: 'pg' }),
      google:
        googleClientId && googleClientSecret
          ? { clientId: googleClientId, clientSecret: googleClientSecret }
          : undefined,
      useSecureCookies: authBaseUrl.startsWith('https:'),
    });

    authMode = 'better-auth';
    authHandler = (request) => auth.handler(request);
    resolveSession = async (request) => {
      const result = await auth.api.getSession({ headers: request.headers });
      return normalizeBetterAuthSession(result);
    };
    resolveSessionFromToken = async (request, token) => {
      const headers = new Headers(request.headers);
      if (token && token.trim().length > 0 && !headers.get('authorization')) {
        headers.set('authorization', `Bearer ${token.trim()}`);
      }
      const result = await auth.api.getSession({ headers });
      return normalizeBetterAuthSession(result);
    };
  } else {
    const devStore = createLocalDevStore({
      dataDir: localDataDir,
      blobBaseUrl,
      signingSecret: env.LOCAL_BLOB_SECRET,
    });
    repositories = devStore.repositories;
    authMode = 'local';
    authHandler = devStore.authHandler;
    resolveSession = devStore.resolveSession;
    resolveSessionFromToken = devStore.resolveSessionFromToken;
    defaultLocalBlobStore = devStore.blobStore;
  }

  const r2Endpoint = env.R2_ENDPOINT?.trim();
  const r2Bucket = env.R2_BUCKET?.trim();
  const r2AccessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const r2SecretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const useR2 = Boolean(r2Endpoint && r2Bucket && r2AccessKeyId && r2SecretAccessKey);

  let presigner: R2Presigner;
  let localBlobs: LocalBlobRoutesDeps | undefined;
  let localBlobStore: LocalBlobStore | undefined;
  let storage: ApiCapabilities['storage'];

  if (useR2 && r2Endpoint && r2Bucket && r2AccessKeyId && r2SecretAccessKey) {
    presigner = createR2Presigner({
      endpoint: r2Endpoint,
      bucket: r2Bucket,
      accessKeyId: r2AccessKeyId,
      secretAccessKey: r2SecretAccessKey,
      region: env.R2_REGION?.trim() || 'auto',
    });
    storage = 'r2';
  } else {
    localBlobStore =
      defaultLocalBlobStore ??
      createLocalBlobStore({
        dataDir: localDataDir,
        blobBaseUrl,
        signingSecret: env.LOCAL_BLOB_SECRET,
      });
    presigner = localBlobStore.presigner;
    localBlobs = localBlobStore.routesDeps;
    storage = 'local';
  }

  const geminiApiKey = env.GEMINI_API_KEY?.trim();
  let aiDeps: AiRoutesDeps | undefined;
  if (geminiApiKey) {
    const tokenBudget = new DailyTokenBudgetTracker({
      onRecord: (entry) => repositories.aiLedger.recordUsage(entry),
    });
    const service = new GeminiStudyService({
      client: createDefaultGeminiClient(geminiApiKey),
      tokenBudget,
    });
    aiDeps = { service };
  }

  let googleDeps: GoogleRoutesDeps | undefined;
  if (hasGoogleConfig && googleClientId && googleClientSecret) {
    const defaultRedirectUri =
      env.GOOGLE_REDIRECT_URI?.trim() || `${httpUrl}/api/integrations/google/callback`;

    const storeDriveBlob = async (blob: StoredDriveBlobInput): Promise<void> => {
      await repositories.assets.recordPendingAsset({
        userId: blob.userId,
        sha256: blob.sha256,
        objectKey: blob.objectKey,
        mimeType: blob.mimeType,
        byteSize: blob.byteSize,
      });

      if (localBlobStore) {
        await localBlobStore.putBlob({
          userId: blob.userId,
          sha256: blob.sha256,
          mimeType: blob.mimeType,
          bytes: blob.bytes,
        });
        return;
      }

      const presigned = await presigner.presignUpload({
        userId: blob.userId,
        sha256: blob.sha256,
        mimeType: blob.mimeType,
        byteSize: blob.byteSize,
      });
      const bodyCopy = new Uint8Array(blob.bytes.byteLength);
      bodyCopy.set(blob.bytes);
      const response = await fetch(presigned.uploadUrl, {
        method: 'PUT',
        headers: presigned.requiredHeaders,
        body: bodyCopy,
      });
      if (!response.ok) {
        throw new Error(`Failed to persist imported Drive blob (${response.status})`);
      }
    };

    googleDeps = {
      clientId: googleClientId,
      clientSecret: googleClientSecret,
      defaultRedirectUri,
      kekVersion: 1,
      keys: vaultKeys,
      store: repositories.googleOAuth,
      storeBlob: storeDriveBlob,
      getNotebookBackupFileId: repositories.library.getNotebookBackupFileId,
      saveNotebookBackupFileId: repositories.library.saveNotebookBackupFileId,
    };
  }

  const capabilities: ApiCapabilities = {
    gemini: Boolean(aiDeps),
    google: Boolean(googleDeps),
    storage,
    authMode,
    wsUrl,
  };

  const app = createApiApp({
    resolveSession,
    authHandler,
    assets: {
      presigner,
      findUserAsset: repositories.assets.findUserAsset,
      recordPendingAsset: repositories.assets.recordPendingAsset,
    },
    library: repositories.library,
    syncReviewCards: repositories.reviewCards.syncReviewCards,
    google: googleDeps,
    ai: aiDeps,
    localBlobs,
    corsOrigins,
    capabilities,
    csp: {
      apiOrigin: httpUrl,
      wsOrigin: wsUrl,
    },
  });

  const hocuspocus = createHocuspocusServer({
    port: wsPort,
    address: host,
    quiet: env.NODE_ENV === 'production',
    resolveSession: resolveSessionFromToken,
    verifyNotebookOwnership: repositories.library.verifyNotebookOwnership,
    loadDocumentSnapshot: repositories.yjsDocuments.loadDocumentSnapshot,
    storeDocumentSnapshot: repositories.yjsDocuments.storeDocumentSnapshot,
  });

  let httpServer: ServerType | null = null;
  let started = false;

  return {
    app,
    hocuspocus,
    httpUrl,
    wsUrl,
    capabilities,
    async start() {
      if (started) return;
      await new Promise<void>((resolve, reject) => {
        const server = serve(
          {
            fetch: app.fetch,
            hostname: host,
            port,
          },
          () => {
            resolve();
          },
        );
        server.once('error', reject);
        httpServer = server;
      });
      await hocuspocus.server.listen();
      started = true;
    },
    async stop() {
      const serverToClose = httpServer;
      httpServer = null;
      started = false;

      if (serverToClose) {
        await new Promise<void>((resolve, reject) => {
          serverToClose.close((err) => {
            if (err) reject(err);
            else resolve();
          });
        });
      }

      await hocuspocus.stop();

      if (pool) {
        await pool.end();
        pool = null;
      }
    },
  };
}

const isDirectExecution =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const runtime = createRuntimeServer(process.env);
  let shuttingDown = false;

  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    try {
      await runtime.stop();
      process.exit(0);
    } catch (err) {
      console.error('Error during shutdown:', err);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown();
  });
  process.on('SIGTERM', () => {
    void shutdown();
  });

  runtime
    .start()
    .then(() => {
      console.log(
        `[cianotes-api] HTTP ${runtime.httpUrl} | WS ${runtime.wsUrl} | capabilities=${JSON.stringify(runtime.capabilities)}`,
      );
    })
    .catch((err) => {
      console.error('Failed to start CiaNotes API runtime:', err);
      process.exit(1);
    });
}
