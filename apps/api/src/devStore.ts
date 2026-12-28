import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';
import {
  AllowedUploadMimeSchema,
  Sha256Schema,
  UPLOAD_LIMITS,
  UuidSchema,
  type AllowedUploadMime,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type PresignDownloadResponse,
  type PresignUploadResponse,
  type ReviewCard,
  type ReviewCardDeltaSyncRequest,
  type ReviewCardDeltaSyncResponse,
} from '@cianotes/shared-types';
import { validateMagicBytes } from './assets/magicBytes.js';
import {
  DEFAULT_PRESIGN_TTL_SECONDS,
  assertPresignTtl,
  buildTenantObjectKey,
  type PresignDownloadParams,
  type PresignUploadParams,
  type R2Presigner,
} from './assets/r2Presigner.js';
import type { StoredAssetRecord } from './assets/routes.js';
import type { ApiEnv, AuthenticatedSession } from './auth/middleware.js';
import type {
  PgRepositories,
  RecordPendingAssetInput,
  StoreDocumentSnapshotInput,
} from './db/repositories.js';
import { LibraryAccessError, type LibraryPayload } from './routes/library.js';
import type { AiUsageLedgerEntry } from './services/geminiStudy.js';
import type { StoredGoogleVaultRow } from './services/googleOAuth.js';
import {
  deserializeEncryptedToken,
  serializeEncryptedToken,
  type SerializedEncryptedToken,
} from './services/googleVault.js';

export const LOCAL_SESSION_COOKIE_NAME = 'cianotes_session';
export const DEFAULT_LOCAL_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const DEFAULT_LOCAL_BLOB_BASE_URL = 'http://127.0.0.1:8787';

const SCRYPT_KEY_BYTES = 64;
const DUMMY_SALT_HEX = '00000000000000000000000000000000';
const DUMMY_HASH_BUF = crypto.scryptSync('dummy-password-placeholder', DUMMY_SALT_HEX, SCRYPT_KEY_BYTES);

const SignUpBodySchema = z.object({
  email: z.email().max(320),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(120).optional(),
});

const SignInBodySchema = z.object({
  email: z.email().max(320),
  password: z.string().min(1).max(128),
});

interface LocalUserRecord {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  passwordSalt: string;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
}

interface LocalSessionRecord {
  id: string;
  tokenHash: string;
  userId: string;
  expiresAt: string;
  createdAt: string;
}

interface LocalAssetRow extends StoredAssetRecord {
  objectKey: string;
  widthPx: number | null;
  heightPx: number | null;
  pageCount: number | null;
  frameCount: number | null;
  verifiedAt: string | null;
  createdAt: string;
}

interface SerializedYjsDocRow {
  docKey: string;
  userId: string;
  notebookId: string;
  pageId: string | null;
  stateVectorB64: string;
  snapshotBlobB64: string;
  updatedAt: string;
}

interface SerializedGoogleVaultRecord {
  userId: string;
  provider: 'google';
  providerAccountId: string;
  grantedScopes: string[];
  kekVersion: number;
  refreshToken: SerializedEncryptedToken | null;
  accessToken: SerializedEncryptedToken | null;
  accessTokenExpiresAt: string | null;
  updatedAt: string;
}

interface PersistedDevStoreState {
  version: 1;
  blobSigningSecret: string;
  users: LocalUserRecord[];
  sessions: LocalSessionRecord[];
  folders: Folder[];
  notebooks: NotebookSummary[];
  pagesByNotebook: Record<string, { userId: string; pages: PageDescriptor[] }>;
  assets: LocalAssetRow[];
  reviewCards: ReviewCard[];
  yjsDocuments: SerializedYjsDocRow[];
  googleOAuth: SerializedGoogleVaultRecord[];
  aiLedger: AiUsageLedgerEntry[];
}

export interface LocalBlobRoutesDeps {
  verifySignature(params: {
    op: 'put' | 'get';
    userId: string;
    sha256: string;
    exp: string;
    sig: string;
    mime?: string;
    size?: string;
  }): boolean;
  putBlob(params: {
    userId: string;
    sha256: string;
    mimeType: AllowedUploadMime;
    bytes: Uint8Array;
  }): Promise<void>;
  getBlob(
    userId: string,
    sha256: string,
  ): Promise<{ bytes: Uint8Array; mimeType: AllowedUploadMime | null } | null>;
  now?: () => number;
}

export interface LocalBlobStore {
  presigner: R2Presigner;
  routesDeps: LocalBlobRoutesDeps;
  putBlob: LocalBlobRoutesDeps['putBlob'];
  getBlob: LocalBlobRoutesDeps['getBlob'];
}

export interface LocalBlobStoreOptions {
  dataDir?: string;
  blobBaseUrl?: string;
  signingSecret?: string;
  onAssetVerified?: (params: {
    userId: string;
    sha256: string;
    mimeType: AllowedUploadMime;
    byteSize: number;
  }) => Promise<void> | void;
  getAssetMime?: (userId: string, sha256: string) => Promise<AllowedUploadMime | null>;
  now?: () => number;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

function hashPassword(password: string, saltHex: string): Buffer {
  return crypto.scryptSync(password, saltHex, SCRYPT_KEY_BYTES);
}

function verifyPasswordHash(password: string, user: LocalUserRecord | undefined): boolean {
  if (!user) {
    const candidate = hashPassword(password, DUMMY_SALT_HEX);
    crypto.timingSafeEqual(candidate, DUMMY_HASH_BUF);
    return false;
  }
  const expected = Buffer.from(user.passwordHash, 'hex');
  const candidate = hashPassword(password, user.passwordSalt);
  if (expected.byteLength !== candidate.byteLength) {
    return false;
  }
  return crypto.timingSafeEqual(candidate, expected);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get('x-forwarded-proto');
  if (forwardedProto) {
    return forwardedProto.split(',')[0]?.trim().toLowerCase() === 'https';
  }
  try {
    return new URL(request.url).protocol === 'https:';
  } catch {
    return false;
  }
}

function buildSessionCookie(token: string, maxAgeSec: number, secure: boolean): string {
  const parts = [
    `${LOCAL_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (secure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function extractCookieToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const segment of cookieHeader.split(';')) {
    const eqIndex = segment.indexOf('=');
    if (eqIndex === -1) continue;
    const key = segment.slice(0, eqIndex).trim();
    if (key !== LOCAL_SESSION_COOKIE_NAME) continue;
    const rawValue = segment.slice(eqIndex + 1).trim();
    if (!rawValue) return null;
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }
  return null;
}

function extractBearerToken(request: Request): string | null {
  const authHeader = request.headers.get('authorization');
  if (!authHeader) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match?.[1]?.trim() || null;
}

function maxBytesForMime(mimeType: string): number {
  const lower = mimeType.toLowerCase();
  if (lower === 'application/pdf') return UPLOAD_LIMITS.pdfMaxBytes;
  if (lower === 'image/gif') return UPLOAD_LIMITS.gifMaxBytes;
  return UPLOAD_LIMITS.rasterMaxBytes;
}

function assertUploadByteLimit(mimeType: AllowedUploadMime, byteSize: number): void {
  if (!Number.isInteger(byteSize) || byteSize <= 0) {
    throw new Error(`Asset byteSize must be a positive integer (received ${byteSize})`);
  }
  const limit = maxBytesForMime(mimeType);
  if (byteSize > limit) {
    throw new Error(`Asset byteSize ${byteSize} exceeds ${limit} limit for ${mimeType}`);
  }
}

function signBlobRequest(
  secret: string,
  params: {
    op: 'put' | 'get';
    userId: string;
    sha256: string;
    exp: string;
    mime?: string;
    size?: string;
  },
): string {
  const canonical =
    params.op === 'put'
      ? `put\n${params.userId}\n${params.sha256}\n${params.exp}\n${params.mime ?? ''}\n${params.size ?? ''}`
      : `get\n${params.userId}\n${params.sha256}\n${params.exp}\n${params.mime ?? ''}`;
  return crypto.createHmac('sha256', secret).update(canonical, 'utf8').digest('base64url');
}

function verifyBlobSignature(
  secret: string,
  nowMs: number,
  params: {
    op: 'put' | 'get';
    userId: string;
    sha256: string;
    exp: string;
    sig: string;
    mime?: string;
    size?: string;
  },
): boolean {
  if (!/^\d+$/.test(params.exp) || !params.sig) {
    return false;
  }
  const expSec = Number.parseInt(params.exp, 10);
  if (!Number.isSafeInteger(expSec) || expSec < Math.floor(nowMs / 1000)) {
    return false;
  }

  const expectedSig = signBlobRequest(secret, params);
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  const providedBuf = Buffer.from(params.sig, 'utf8');
  if (expectedBuf.byteLength !== providedBuf.byteLength) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

async function writeFileAtomically(filePath: string, data: Uint8Array | string): Promise<void> {
  const dir = path.dirname(filePath);
  await fsp.mkdir(dir, { recursive: true });
  const tempPath = path.join(
    dir,
    `.tmp-${path.basename(filePath)}-${process.pid}-${crypto.randomBytes(6).toString('hex')}`,
  );
  await fsp.writeFile(tempPath, data);
  await fsp.rename(tempPath, filePath);
}

async function readRequestBytesWithLimit(
  request: Request,
  limitBytes: number,
): Promise<Uint8Array | null> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > limitBytes) {
      return null;
    }
  }

  if (request.body && typeof request.body.getReader === 'function') {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limitBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }

    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }

  const buffer = new Uint8Array(await request.arrayBuffer());
  if (buffer.byteLength > limitBytes) {
    return null;
  }
  return buffer;
}

/**
 * Creates a local HMAC-signed blob store matching `R2Presigner`, storing blobs either
 * atomically under `dataDir/blobs/{userId}/{sha256}` or purely in memory when `dataDir` is omitted.
 */
export function createLocalBlobStore(options: LocalBlobStoreOptions = {}): LocalBlobStore {
  const dataDir = options.dataDir?.trim() || undefined;
  const blobBaseUrl = (options.blobBaseUrl ?? DEFAULT_LOCAL_BLOB_BASE_URL).trim();
  const secret = options.signingSecret?.trim() || crypto.randomBytes(32).toString('base64url');
  const now = options.now ?? (() => Date.now());

  const memoryBlobs = new Map<string, { bytes: Uint8Array; mimeType: AllowedUploadMime }>();
  const memoryMimes = new Map<string, AllowedUploadMime>();

  function blobKey(userId: string, sha256: string): string {
    return `${UuidSchema.parse(userId)}/${Sha256Schema.parse(sha256)}`;
  }

  function blobDiskPath(userId: string, sha256: string): string {
    const validUserId = UuidSchema.parse(userId);
    const validSha = Sha256Schema.parse(sha256);
    if (!dataDir) {
      throw new Error('dataDir is not configured');
    }
    return path.join(dataDir, 'blobs', validUserId, validSha);
  }

  const putBlob: LocalBlobRoutesDeps['putBlob'] = async (params) => {
    const validUserId = UuidSchema.parse(params.userId);
    const validSha = Sha256Schema.parse(params.sha256);
    const validMime = AllowedUploadMimeSchema.parse(params.mimeType);
    const copy = new Uint8Array(params.bytes.byteLength);
    copy.set(params.bytes);

    if (dataDir) {
      await writeFileAtomically(blobDiskPath(validUserId, validSha), copy);
      memoryMimes.set(blobKey(validUserId, validSha), validMime);
    } else {
      memoryBlobs.set(blobKey(validUserId, validSha), { bytes: copy, mimeType: validMime });
    }

    if (options.onAssetVerified) {
      await options.onAssetVerified({
        userId: validUserId,
        sha256: validSha,
        mimeType: validMime,
        byteSize: copy.byteLength,
      });
    }
  };

  const getBlob: LocalBlobRoutesDeps['getBlob'] = async (userId, sha256) => {
    const validUserId = UuidSchema.parse(userId);
    const validSha = Sha256Schema.parse(sha256);
    const key = blobKey(validUserId, validSha);

    if (dataDir) {
      try {
        const buf = await fsp.readFile(blobDiskPath(validUserId, validSha));
        const mime =
          memoryMimes.get(key) ??
          (options.getAssetMime ? await options.getAssetMime(validUserId, validSha) : null);
        return {
          bytes: new Uint8Array(buf),
          mimeType: mime,
        };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return null;
        }
        throw err;
      }
    }

    const entry = memoryBlobs.get(key);
    if (!entry) return null;
    const copy = new Uint8Array(entry.bytes.byteLength);
    copy.set(entry.bytes);
    return { bytes: copy, mimeType: entry.mimeType };
  };

  const presigner: R2Presigner = {
    async presignUpload(params: PresignUploadParams): Promise<PresignUploadResponse> {
      const mimeType = AllowedUploadMimeSchema.parse(params.mimeType);
      assertUploadByteLimit(mimeType, params.byteSize);
      const ttl = assertPresignTtl(params.ttlSeconds ?? DEFAULT_PRESIGN_TTL_SECONDS);
      const validUserId = UuidSchema.parse(params.userId);
      const validSha = Sha256Schema.parse(params.sha256);
      const objectKey = buildTenantObjectKey(validUserId, validSha);

      const nowMs = now();
      const exp = String(Math.floor(nowMs / 1000) + ttl);
      const size = String(params.byteSize);
      const sig = signBlobRequest(secret, {
        op: 'put',
        userId: validUserId,
        sha256: validSha,
        exp,
        mime: mimeType,
        size,
      });

      const url = new URL(`/api/local-blobs/${validUserId}/${validSha}`, blobBaseUrl);
      url.searchParams.set('op', 'put');
      url.searchParams.set('exp', exp);
      url.searchParams.set('mime', mimeType);
      url.searchParams.set('size', size);
      url.searchParams.set('sig', sig);

      return {
        objectKey,
        uploadUrl: url.toString(),
        expiresAt: new Date(nowMs + ttl * 1000).toISOString(),
        requiredHeaders: {
          'Content-Type': mimeType,
          'Content-Length': size,
        },
      };
    },

    async presignDownload(params: PresignDownloadParams): Promise<PresignDownloadResponse> {
      const mimeType = AllowedUploadMimeSchema.parse(params.mimeType);
      const ttl = assertPresignTtl(params.ttlSeconds ?? DEFAULT_PRESIGN_TTL_SECONDS);
      const validUserId = UuidSchema.parse(params.userId);
      const validSha = Sha256Schema.parse(params.sha256);

      const nowMs = now();
      const exp = String(Math.floor(nowMs / 1000) + ttl);
      const sig = signBlobRequest(secret, {
        op: 'get',
        userId: validUserId,
        sha256: validSha,
        exp,
        mime: mimeType,
      });

      const url = new URL(`/api/local-blobs/${validUserId}/${validSha}`, blobBaseUrl);
      url.searchParams.set('op', 'get');
      url.searchParams.set('exp', exp);
      url.searchParams.set('mime', mimeType);
      url.searchParams.set('sig', sig);

      return {
        downloadUrl: url.toString(),
        expiresAt: new Date(nowMs + ttl * 1000).toISOString(),
        contentType: mimeType,
      };
    },
  };

  return {
    presigner,
    putBlob,
    getBlob,
    routesDeps: {
      verifySignature(params) {
        return verifyBlobSignature(secret, now(), params);
      },
      putBlob,
      getBlob,
      now,
    },
  };
}

/**
 * Local HMAC-signed blob upload/download routes (`/api/local-blobs/:userId/:sha256`).
 * Authorization is enforced per-request via expiring HMAC-SHA256 signatures, magic-byte
 * inspection, and SHA-256 content-address verification.
 */
export function createLocalBlobRoutes(deps: LocalBlobRoutesDeps): Hono<ApiEnv> {
  const app = new Hono<ApiEnv>();

  app.put('/:userId/:sha256', async (c) => {
    const parsedUserId = UuidSchema.safeParse(c.req.param('userId'));
    const parsedSha = Sha256Schema.safeParse(c.req.param('sha256'));
    if (!parsedUserId.success || !parsedSha.success) {
      return c.json({ error: 'validation_error', message: 'Invalid blob path parameters' }, 400);
    }

    const op = c.req.query('op') ?? '';
    const exp = c.req.query('exp') ?? '';
    const sig = c.req.query('sig') ?? '';
    const mimeParam = c.req.query('mime');
    const sizeParam = c.req.query('size');

    if (
      op !== 'put' ||
      !deps.verifySignature({
        op: 'put',
        userId: parsedUserId.data,
        sha256: parsedSha.data,
        exp,
        sig,
        mime: mimeParam,
        size: sizeParam,
      })
    ) {
      return c.json({ error: 'forbidden', message: 'Invalid or expired upload signature' }, 403);
    }

    const rawContentType = c.req.header('content-type') ?? mimeParam ?? '';
    const declaredMime = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
    const maxBytes = maxBytesForMime(declaredMime || 'application/pdf');

    const bytes = await readRequestBytesWithLimit(c.req.raw, maxBytes);
    if (bytes === null) {
      return c.json(
        { error: 'payload_too_large', message: `Blob exceeds ${maxBytes} byte limit` },
        413,
      );
    }

    const validation = validateMagicBytes(bytes, declaredMime);
    if (!validation.ok) {
      return c.json({ error: validation.code, message: validation.reason }, 400);
    }

    if (mimeParam && validation.mimeType !== mimeParam.toLowerCase()) {
      return c.json(
        { error: 'mime_mismatch', message: 'Uploaded MIME type does not match signed MIME type' },
        400,
      );
    }

    if (sizeParam !== undefined) {
      const expectedSize = Number.parseInt(sizeParam, 10);
      if (!Number.isSafeInteger(expectedSize) || bytes.byteLength !== expectedSize) {
        return c.json(
          { error: 'size_mismatch', message: 'Uploaded byte size does not match signed size' },
          400,
        );
      }
    }

    const actualSha = crypto.createHash('sha256').update(bytes).digest('hex');
    if (actualSha !== parsedSha.data) {
      return c.json(
        { error: 'sha256_mismatch', message: 'Uploaded bytes SHA-256 digest does not match path' },
        400,
      );
    }

    await deps.putBlob({
      userId: parsedUserId.data,
      sha256: parsedSha.data,
      mimeType: validation.mimeType,
      bytes,
    });

    return c.json(
      {
        ok: true,
        objectKey: buildTenantObjectKey(parsedUserId.data, parsedSha.data),
        sha256: parsedSha.data,
        mimeType: validation.mimeType,
        byteSize: bytes.byteLength,
      },
      200,
    );
  });

  app.get('/:userId/:sha256', async (c) => {
    const parsedUserId = UuidSchema.safeParse(c.req.param('userId'));
    const parsedSha = Sha256Schema.safeParse(c.req.param('sha256'));
    if (!parsedUserId.success || !parsedSha.success) {
      return c.json({ error: 'validation_error', message: 'Invalid blob path parameters' }, 400);
    }

    const op = c.req.query('op') ?? '';
    const exp = c.req.query('exp') ?? '';
    const sig = c.req.query('sig') ?? '';
    const mimeParam = c.req.query('mime');

    if (
      op !== 'get' ||
      !deps.verifySignature({
        op: 'get',
        userId: parsedUserId.data,
        sha256: parsedSha.data,
        exp,
        sig,
        mime: mimeParam,
      })
    ) {
      return c.json({ error: 'forbidden', message: 'Invalid or expired download signature' }, 403);
    }

    const found = await deps.getBlob(parsedUserId.data, parsedSha.data);
    if (!found) {
      return c.json({ error: 'not_found', message: 'Blob not found' }, 404);
    }

    const parsedQueryMime = mimeParam ? AllowedUploadMimeSchema.safeParse(mimeParam) : null;
    const contentType =
      found.mimeType ?? (parsedQueryMime?.success ? parsedQueryMime.data : 'application/octet-stream');

    const bodyCopy = new Uint8Array(found.bytes.byteLength);
    bodyCopy.set(found.bytes);

    return new Response(bodyCopy, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(bodyCopy.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': 'inline',
        'Cache-Control': 'private, max-age=300',
      },
    });
  });

  return app;
}

export interface LocalDevStoreOptions {
  dataDir?: string;
  blobBaseUrl?: string;
  signingSecret?: string;
  sessionTtlMs?: number;
  now?: () => number;
}

export interface LocalDevStore {
  authHandler(request: Request): Promise<Response>;
  resolveSession(request: Request): Promise<AuthenticatedSession | null>;
  resolveSessionFromToken(request: Request, token: string): Promise<AuthenticatedSession | null>;
  repositories: PgRepositories;
  blobStore: LocalBlobStore;
  flush(): Promise<void>;
}

/**
 * Zero-config local runtime store (atomic JSON file under `dataDir`, or pure in-memory when
 * omitted) mirroring PostgreSQL `FORCE RLS` tenant isolation and Better Auth's HTTP JSON contract.
 */
export function createLocalDevStore(options: LocalDevStoreOptions = {}): LocalDevStore {
  const dataDir = options.dataDir?.trim() || undefined;
  const statePath = dataDir ? path.join(dataDir, 'store.json') : undefined;
  const sessionTtlMs = options.sessionTtlMs ?? DEFAULT_LOCAL_SESSION_TTL_MS;
  const now = options.now ?? (() => Date.now());

  const usersById = new Map<string, LocalUserRecord>();
  const userIdsByEmail = new Map<string, string>();
  const sessionsByTokenHash = new Map<string, LocalSessionRecord>();
  const foldersById = new Map<string, Folder>();
  const notebooksById = new Map<string, NotebookSummary>();
  const pagesByNotebook = new Map<string, { userId: string; pages: PageDescriptor[] }>();
  const assetsByKey = new Map<string, LocalAssetRow>();
  const reviewCardsById = new Map<string, ReviewCard>();
  const yjsDocsByKey = new Map<string, {
    docKey: string;
    userId: string;
    notebookId: string;
    pageId: string | null;
    stateVector: Uint8Array;
    snapshotBlob: Uint8Array;
    updatedAt: string;
  }>();
  const googleOAuthByUser = new Map<string, StoredGoogleVaultRow>();
  const aiLedgerRows: AiUsageLedgerEntry[] = [];

  let blobSigningSecret = options.signingSecret?.trim() || crypto.randomBytes(32).toString('base64url');

  if (statePath && fs.existsSync(statePath)) {
    const raw = JSON.parse(fs.readFileSync(statePath, 'utf8')) as Partial<PersistedDevStoreState>;
    if (!options.signingSecret?.trim() && typeof raw.blobSigningSecret === 'string' && raw.blobSigningSecret) {
      blobSigningSecret = raw.blobSigningSecret;
    }
    for (const user of raw.users ?? []) {
      usersById.set(user.id, user);
      userIdsByEmail.set(normalizeEmail(user.email), user.id);
    }
    for (const session of raw.sessions ?? []) {
      sessionsByTokenHash.set(session.tokenHash, session);
    }
    for (const folder of raw.folders ?? []) {
      foldersById.set(folder.id, folder);
    }
    for (const notebook of raw.notebooks ?? []) {
      notebooksById.set(notebook.id, notebook);
    }
    for (const [nbId, entry] of Object.entries(raw.pagesByNotebook ?? {})) {
      pagesByNotebook.set(nbId, { userId: entry.userId, pages: [...entry.pages] });
    }
    for (const asset of raw.assets ?? []) {
      assetsByKey.set(`${asset.userId}\0${asset.sha256}`, asset);
    }
    for (const card of raw.reviewCards ?? []) {
      reviewCardsById.set(card.id, card);
    }
    for (const doc of raw.yjsDocuments ?? []) {
      yjsDocsByKey.set(doc.docKey, {
        docKey: doc.docKey,
        userId: doc.userId,
        notebookId: doc.notebookId,
        pageId: doc.pageId,
        stateVector: new Uint8Array(Buffer.from(doc.stateVectorB64, 'base64')),
        snapshotBlob: new Uint8Array(Buffer.from(doc.snapshotBlobB64, 'base64')),
        updatedAt: doc.updatedAt,
      });
    }
    for (const row of raw.googleOAuth ?? []) {
      googleOAuthByUser.set(row.userId, {
        userId: row.userId,
        provider: 'google',
        providerAccountId: row.providerAccountId,
        grantedScopes: [...row.grantedScopes],
        kekVersion: row.kekVersion,
        refreshToken: row.refreshToken ? deserializeEncryptedToken(row.refreshToken) : null,
        accessToken: row.accessToken ? deserializeEncryptedToken(row.accessToken) : null,
        accessTokenExpiresAt: row.accessTokenExpiresAt,
        updatedAt: row.updatedAt,
      });
    }
    for (const entry of raw.aiLedger ?? []) {
      aiLedgerRows.push(entry);
    }
  }

  let persistChain: Promise<void> = Promise.resolve();

  function serializeState(): PersistedDevStoreState {
    const pagesObj: PersistedDevStoreState['pagesByNotebook'] = {};
    for (const [nbId, entry] of pagesByNotebook.entries()) {
      pagesObj[nbId] = { userId: entry.userId, pages: entry.pages };
    }

    return {
      version: 1,
      blobSigningSecret,
      users: Array.from(usersById.values()),
      sessions: Array.from(sessionsByTokenHash.values()),
      folders: Array.from(foldersById.values()),
      notebooks: Array.from(notebooksById.values()),
      pagesByNotebook: pagesObj,
      assets: Array.from(assetsByKey.values()),
      reviewCards: Array.from(reviewCardsById.values()),
      yjsDocuments: Array.from(yjsDocsByKey.values()).map((doc) => ({
        docKey: doc.docKey,
        userId: doc.userId,
        notebookId: doc.notebookId,
        pageId: doc.pageId,
        stateVectorB64: Buffer.from(doc.stateVector).toString('base64'),
        snapshotBlobB64: Buffer.from(doc.snapshotBlob).toString('base64'),
        updatedAt: doc.updatedAt,
      })),
      googleOAuth: Array.from(googleOAuthByUser.values()).map((row) => ({
        userId: row.userId,
        provider: 'google',
        providerAccountId: row.providerAccountId,
        grantedScopes: [...row.grantedScopes],
        kekVersion: row.kekVersion,
        refreshToken: row.refreshToken ? serializeEncryptedToken(row.refreshToken) : null,
        accessToken: row.accessToken ? serializeEncryptedToken(row.accessToken) : null,
        accessTokenExpiresAt: row.accessTokenExpiresAt,
        updatedAt: row.updatedAt,
      })),
      aiLedger: [...aiLedgerRows],
    };
  }

  function schedulePersist(): Promise<void> {
    if (!statePath) return Promise.resolve();
    const snapshot = JSON.stringify(serializeState());
    persistChain = persistChain.then(
      () => writeFileAtomically(statePath, snapshot),
      () => writeFileAtomically(statePath, snapshot),
    );
    return persistChain;
  }

  async function lookupSessionByRawToken(rawToken: string | null): Promise<AuthenticatedSession | null> {
    if (!rawToken) return null;
    const tokenHash = hashToken(rawToken);
    const session = sessionsByTokenHash.get(tokenHash);
    if (!session) return null;

    const expiresMs = Date.parse(session.expiresAt);
    if (!Number.isFinite(expiresMs) || expiresMs <= now()) {
      sessionsByTokenHash.delete(tokenHash);
      await schedulePersist();
      return null;
    }

    const user = usersById.get(session.userId);
    if (!user) {
      sessionsByTokenHash.delete(tokenHash);
      await schedulePersist();
      return null;
    }

    return {
      userId: user.id,
      email: user.email,
      emailVerified: user.emailVerified,
      sessionId: session.id,
      expiresAt: session.expiresAt,
    };
  }

  async function resolveSession(request: Request): Promise<AuthenticatedSession | null> {
    const token = extractCookieToken(request) ?? extractBearerToken(request);
    return lookupSessionByRawToken(token);
  }

  async function resolveSessionFromToken(
    request: Request,
    token: string,
  ): Promise<AuthenticatedSession | null> {
    if (token && token.trim().length > 0) {
      return lookupSessionByRawToken(token.trim());
    }
    return resolveSession(request);
  }

  function jsonResponse(body: unknown, status: number, extraHeaders?: Record<string, string>): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        ...extraHeaders,
      },
    });
  }

  async function issueSession(user: LocalUserRecord, request: Request): Promise<Response> {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = hashToken(rawToken);
    const nowMs = now();
    const createdAt = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + sessionTtlMs).toISOString();
    const session: LocalSessionRecord = {
      id: crypto.randomUUID(),
      tokenHash,
      userId: user.id,
      expiresAt,
      createdAt,
    };
    sessionsByTokenHash.set(tokenHash, session);
    await schedulePersist();

    const cookie = buildSessionCookie(rawToken, sessionTtlMs / 1000, isHttpsRequest(request));
    return jsonResponse(
      {
        token: rawToken,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          emailVerified: user.emailVerified,
        },
        session: {
          id: session.id,
          userId: session.userId,
          expiresAt: session.expiresAt,
        },
      },
      200,
      { 'Set-Cookie': cookie },
    );
  }

  async function authHandler(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '');
    const method = request.method.toUpperCase();

    if (method === 'POST' && pathname === '/api/auth/sign-up/email') {
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
      }

      const parsed = SignUpBodySchema.safeParse(rawBody);
      if (!parsed.success) {
        return jsonResponse(
          { error: 'validation_error', message: 'Invalid sign-up payload', issues: parsed.error.issues },
          400,
        );
      }

      const email = normalizeEmail(parsed.data.email);
      if (userIdsByEmail.has(email)) {
        return jsonResponse(
          { error: 'user_already_exists', message: 'An account with this email already exists' },
          409,
        );
      }

      const nowIso = new Date(now()).toISOString();
      const salt = crypto.randomBytes(16).toString('hex');
      const passwordHash = hashPassword(parsed.data.password, salt).toString('hex');
      const userId = crypto.randomUUID();
      const defaultName = email.split('@')[0]?.slice(0, 120) || 'Student';
      const user: LocalUserRecord = {
        id: userId,
        email,
        name: parsed.data.name ?? defaultName,
        emailVerified: false,
        passwordSalt: salt,
        passwordHash,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      usersById.set(userId, user);
      userIdsByEmail.set(email, userId);

      return issueSession(user, request);
    }

    if (method === 'POST' && pathname === '/api/auth/sign-in/email') {
      let rawBody: unknown;
      try {
        rawBody = await request.json();
      } catch {
        return jsonResponse({ error: 'invalid_json', message: 'Request body must be valid JSON' }, 400);
      }

      const parsed = SignInBodySchema.safeParse(rawBody);
      if (!parsed.success) {
        return jsonResponse(
          { error: 'validation_error', message: 'Invalid sign-in payload', issues: parsed.error.issues },
          400,
        );
      }

      const email = normalizeEmail(parsed.data.email);
      const userId = userIdsByEmail.get(email);
      const user = userId ? usersById.get(userId) : undefined;
      if (!verifyPasswordHash(parsed.data.password, user) || !user) {
        return jsonResponse(
          { error: 'invalid_credentials', message: 'Invalid email or password' },
          401,
        );
      }

      return issueSession(user, request);
    }

    if (method === 'POST' && pathname === '/api/auth/sign-out') {
      const token = extractCookieToken(request) ?? extractBearerToken(request);
      if (token) {
        sessionsByTokenHash.delete(hashToken(token));
        await schedulePersist();
      }
      return jsonResponse(
        { success: true },
        200,
        { 'Set-Cookie': buildSessionCookie('', 0, isHttpsRequest(request)) },
      );
    }

    if (method === 'GET' && pathname === '/api/auth/get-session') {
      const session = await resolveSession(request);
      if (!session) {
        return jsonResponse({ user: null, session: null }, 200);
      }
      const user = usersById.get(session.userId);
      if (!user) {
        return jsonResponse({ user: null, session: null }, 200);
      }
      return jsonResponse(
        {
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            emailVerified: user.emailVerified,
          },
          session: {
            id: session.sessionId,
            userId: session.userId,
            expiresAt:
              session.expiresAt instanceof Date ? session.expiresAt.toISOString() : session.expiresAt,
          },
        },
        200,
      );
    }

    return jsonResponse({ error: 'not_found', message: 'Auth endpoint not found' }, 404);
  }

  const blobStore = createLocalBlobStore({
    dataDir,
    blobBaseUrl: options.blobBaseUrl ?? DEFAULT_LOCAL_BLOB_BASE_URL,
    signingSecret: blobSigningSecret,
    now,
    async getAssetMime(userId, sha256) {
      return assetsByKey.get(`${userId}\0${sha256}`)?.mimeType ?? null;
    },
    async onAssetVerified({ userId, sha256, mimeType, byteSize }) {
      const key = `${userId}\0${sha256}`;
      const existing = assetsByKey.get(key);
      const nowIso = new Date(now()).toISOString();
      assetsByKey.set(key, {
        userId,
        sha256,
        objectKey: buildTenantObjectKey(userId, sha256),
        mimeType,
        byteSize,
        widthPx: existing?.widthPx ?? null,
        heightPx: existing?.heightPx ?? null,
        pageCount: existing?.pageCount ?? null,
        frameCount: existing?.frameCount ?? null,
        verifiedAt: nowIso,
        createdAt: existing?.createdAt ?? nowIso,
      });
      await schedulePersist();
    },
  });

  const repositories: PgRepositories = {
    assets: {
      async findUserAsset(userId: string, sha256: string): Promise<StoredAssetRecord | null> {
        const validUserId = UuidSchema.parse(userId);
        const validSha = Sha256Schema.parse(sha256);
        const row = assetsByKey.get(`${validUserId}\0${validSha}`);
        if (!row || row.userId !== validUserId) return null;
        return {
          userId: row.userId,
          sha256: row.sha256,
          mimeType: row.mimeType,
          byteSize: row.byteSize,
        };
      },

      async recordPendingAsset(input: RecordPendingAssetInput): Promise<void> {
        const validUserId = UuidSchema.parse(input.userId);
        const validSha = Sha256Schema.parse(input.sha256);
        const key = `${validUserId}\0${validSha}`;
        if (assetsByKey.has(key)) return;
        assetsByKey.set(key, {
          userId: validUserId,
          sha256: validSha,
          objectKey: input.objectKey,
          mimeType: input.mimeType,
          byteSize: input.byteSize,
          widthPx: input.widthPx ?? null,
          heightPx: input.heightPx ?? null,
          pageCount: input.pageCount ?? null,
          frameCount: input.frameCount ?? null,
          verifiedAt: null,
          createdAt: new Date(now()).toISOString(),
        });
        await schedulePersist();
      },
    },

    reviewCards: {
      async syncReviewCards(
        userId: string,
        request: ReviewCardDeltaSyncRequest,
      ): Promise<ReviewCardDeltaSyncResponse> {
        const validUserId = UuidSchema.parse(userId);
        for (const card of request.changes) {
          if (card.userId !== validUserId) {
            throw new LibraryAccessError(
              'forbidden',
              'Cross-tenant review card mutation denied',
              403,
            );
          }
          const existing = reviewCardsById.get(card.id);
          if (existing && existing.userId !== validUserId) {
            throw new LibraryAccessError(
              'forbidden',
              'Cross-tenant review card mutation denied',
              403,
            );
          }
          if (!existing || Date.parse(existing.updatedAt) <= Date.parse(card.updatedAt)) {
            reviewCardsById.set(card.id, structuredClone(card));
          }
        }
        if (request.changes.length > 0) {
          await schedulePersist();
        }

        const sinceMs = request.since ? Date.parse(request.since) : null;
        const cards = Array.from(reviewCardsById.values())
          .filter((card) => {
            if (card.userId !== validUserId) return false;
            if (request.notebookId && card.notebookId !== request.notebookId) return false;
            if (sinceMs !== null && Date.parse(card.updatedAt) <= sinceMs) return false;
            return true;
          })
          .sort((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt))
          .map((card) => structuredClone(card));

        let cursorMs = now();
        for (const card of cards) {
          const updatedMs = Date.parse(card.updatedAt);
          if (Number.isFinite(updatedMs) && updatedMs > cursorMs) {
            cursorMs = updatedMs;
          }
        }

        return {
          serverCursor: new Date(cursorMs).toISOString(),
          cards,
        };
      },
    },

    library: {
      async getLibrary(userId: string): Promise<LibraryPayload> {
        const validUserId = UuidSchema.parse(userId);
        const nowMs = now();

        const dueCounts = new Map<string, number>();
        for (const card of reviewCardsById.values()) {
          if (card.userId !== validUserId || card.deletedAt !== null) continue;
          if (Date.parse(card.nextReviewAt) <= nowMs) {
            dueCounts.set(card.notebookId, (dueCounts.get(card.notebookId) ?? 0) + 1);
          }
        }

        const userFolders = Array.from(foldersById.values())
          .filter((f) => f.userId === validUserId && f.deletedAt === null)
          .sort((a, b) => (a.sortIndex < b.sortIndex ? -1 : a.sortIndex > b.sortIndex ? 1 : 0))
          .map((f) => structuredClone(f));

        const userNotebooks = Array.from(notebooksById.values())
          .filter((nb) => nb.userId === validUserId && nb.deletedAt === null)
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .map((nb) => ({
            ...structuredClone(nb),
            dueReviewCount: dueCounts.get(nb.id) ?? 0,
          }));

        const pagesResult: Record<string, PageDescriptor[]> = {};
        for (const nb of userNotebooks) {
          const entry = pagesByNotebook.get(nb.id);
          if (entry && entry.userId === validUserId) {
            pagesResult[nb.id] = structuredClone(entry.pages);
          }
        }

        return {
          folders: userFolders,
          notebooks: userNotebooks,
          pagesByNotebook: pagesResult,
        };
      },

      async upsertFolder(userId: string, folder: Folder): Promise<Folder> {
        const validUserId = UuidSchema.parse(userId);
        if (folder.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant folder mutation denied', 403);
        }
        const existing = foldersById.get(folder.id);
        if (existing && existing.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant folder mutation denied', 403);
        }
        const saved = structuredClone(folder);
        foldersById.set(saved.id, saved);
        await schedulePersist();
        return structuredClone(saved);
      },

      async upsertNotebook(userId: string, notebook: NotebookSummary): Promise<NotebookSummary> {
        const validUserId = UuidSchema.parse(userId);
        if (notebook.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant notebook mutation denied', 403);
        }
        const existing = notebooksById.get(notebook.id);
        if (existing && existing.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant notebook mutation denied', 403);
        }
        const saved = structuredClone(notebook);
        notebooksById.set(saved.id, saved);
        await schedulePersist();
        return structuredClone(saved);
      },

      async saveNotebookPages(
        userId: string,
        notebookId: string,
        pages: PageDescriptor[],
      ): Promise<PageDescriptor[]> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const notebook = notebooksById.get(validNotebookId);
        if (!notebook || notebook.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Notebook ownership check failed', 403);
        }
        const savedPages = structuredClone(pages);
        pagesByNotebook.set(validNotebookId, { userId: validUserId, pages: savedPages });
        notebooksById.set(validNotebookId, {
          ...notebook,
          pageCount: savedPages.length,
          updatedAt: new Date(now()).toISOString(),
        });
        await schedulePersist();
        return structuredClone(savedPages);
      },

      async deleteNotebook(userId: string, notebookId: string): Promise<boolean> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const notebook = notebooksById.get(validNotebookId);
        if (!notebook || notebook.userId !== validUserId) {
          return false;
        }
        notebooksById.delete(validNotebookId);
        pagesByNotebook.delete(validNotebookId);
        for (const [cardId, card] of reviewCardsById.entries()) {
          if (card.userId === validUserId && card.notebookId === validNotebookId) {
            reviewCardsById.delete(cardId);
          }
        }
        for (const [docKey, doc] of yjsDocsByKey.entries()) {
          if (doc.userId === validUserId && doc.notebookId === validNotebookId) {
            yjsDocsByKey.delete(docKey);
          }
        }
        await schedulePersist();
        return true;
      },

      async verifyNotebookOwnership(userId: string, notebookId: string): Promise<boolean> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const notebook = notebooksById.get(validNotebookId);
        return Boolean(notebook && notebook.userId === validUserId && notebook.deletedAt === null);
      },

      async getNotebookBackupFileId(userId: string, notebookId: string): Promise<string | null> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const notebook = notebooksById.get(validNotebookId);
        if (!notebook || notebook.userId !== validUserId) return null;
        return notebook.driveBackupFileId;
      },

      async saveNotebookBackupFileId(
        userId: string,
        notebookId: string,
        driveFileId: string,
      ): Promise<void> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const notebook = notebooksById.get(validNotebookId);
        if (!notebook || notebook.userId !== validUserId) return;
        notebooksById.set(validNotebookId, {
          ...notebook,
          driveBackupFileId: driveFileId,
          updatedAt: new Date(now()).toISOString(),
        });
        await schedulePersist();
      },
    },

    yjsDocuments: {
      async loadDocumentSnapshot(userId: string, docKey: string): Promise<Uint8Array | null> {
        const validUserId = UuidSchema.parse(userId);
        const doc = yjsDocsByKey.get(docKey);
        if (!doc || doc.userId !== validUserId) return null;
        const copy = new Uint8Array(doc.snapshotBlob.byteLength);
        copy.set(doc.snapshotBlob);
        return copy;
      },

      async storeDocumentSnapshot(payload: StoreDocumentSnapshotInput): Promise<void> {
        const validUserId = UuidSchema.parse(payload.userId);
        const validNotebookId = UuidSchema.parse(payload.notebookId);
        if (payload.snapshotBlob.byteLength > UPLOAD_LIMITS.yjsSnapshotMaxBytes) {
          throw new Error(
            `Yjs snapshot size ${payload.snapshotBlob.byteLength} exceeds maximum ${UPLOAD_LIMITS.yjsSnapshotMaxBytes} bytes`,
          );
        }
        const existing = yjsDocsByKey.get(payload.docKey);
        if (existing && existing.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant Yjs document store denied', 403);
        }
        const stateCopy = new Uint8Array(payload.stateVector.byteLength);
        stateCopy.set(payload.stateVector);
        const snapCopy = new Uint8Array(payload.snapshotBlob.byteLength);
        snapCopy.set(payload.snapshotBlob);
        yjsDocsByKey.set(payload.docKey, {
          docKey: payload.docKey,
          userId: validUserId,
          notebookId: validNotebookId,
          pageId: payload.pageId,
          stateVector: stateCopy,
          snapshotBlob: snapCopy,
          updatedAt: new Date(now()).toISOString(),
        });
        await schedulePersist();
      },
    },

    googleOAuth: {
      async getByUserId(userId: string): Promise<StoredGoogleVaultRow | null> {
        const validUserId = UuidSchema.parse(userId);
        const row = googleOAuthByUser.get(validUserId);
        return row ? structuredClone(row) : null;
      },

      async upsert(row: StoredGoogleVaultRow): Promise<void> {
        const validUserId = UuidSchema.parse(row.userId);
        googleOAuthByUser.set(validUserId, structuredClone({ ...row, userId: validUserId }));
        await schedulePersist();
      },

      async deleteByUserId(userId: string): Promise<void> {
        const validUserId = UuidSchema.parse(userId);
        googleOAuthByUser.delete(validUserId);
        await schedulePersist();
      },
    },

    aiLedger: {
      async recordUsage(entry: AiUsageLedgerEntry): Promise<void> {
        UuidSchema.parse(entry.userId);
        aiLedgerRows.push({ ...entry });
        await schedulePersist();
      },
    },
  };

  return {
    authHandler,
    resolveSession,
    resolveSessionFromToken,
    repositories,
    blobStore,
    async flush() {
      await persistChain;
    },
  };
}
