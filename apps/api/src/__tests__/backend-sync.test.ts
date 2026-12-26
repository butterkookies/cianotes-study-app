import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import {
  buildYjsMetaDocKey,
  buildYjsPageDocKey,
  type ReviewCard,
} from '@cianotes/shared-types';
import { validateMagicBytes } from '../assets/magicBytes.js';
import {
  MAX_PRESIGN_TTL_SECONDS,
  buildTenantObjectKey,
  createR2Presigner,
} from '../assets/r2Presigner.js';
import { buildAuthOptions } from '../auth/auth.js';
import {
  requireAuth,
  securityHeaders,
  type AuthenticatedSession,
} from '../auth/middleware.js';
import { withTenantContext, type RlsDatabase } from '../db/rls.js';
import { TENANT_OWNED_TABLES } from '../db/schema.js';
import { createApiApp } from '../index.js';
import {
  MAX_YJS_SNAPSHOT_BYTES,
  MAX_YJS_UPDATE_BYTES,
  SESSION_RECHECK_MS,
  SessionRecheckRegistry,
  assertYjsSnapshotSize,
  assertYjsUpdateSize,
  createHocuspocusServer,
  validateRoomAccess,
  type HocuspocusAuthContext,
} from '../sync/hocuspocus.js';
import { Hono } from 'hono';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const NOTEBOOK_A = '33333333-3333-4333-8333-333333333333';
const PAGE_A = '44444444-4444-4444-8444-444444444444';
const CARD_A = '55555555-5555-4555-8555-555555555555';
const SHA_A = 'a'.repeat(64);
const NOW_ISO = '2026-12-26T06:00:00.000Z';

function makeSession(userId: string): AuthenticatedSession {
  return {
    userId,
    email: `${userId.slice(0, 8)}@example.com`,
    emailVerified: true,
    sessionId: 'sess-123',
    expiresAt: '2026-12-27T06:00:00.000Z',
  };
}

function makeReviewCard(userId: string): ReviewCard {
  return {
    id: CARD_A,
    userId,
    notebookId: NOTEBOOK_A,
    sourcePageId: PAGE_A,
    sourceRectPt: { x: 10, y: 20, w: 100, h: 40 },
    snippetAssetSha256: null,
    cardType: 'qa',
    frontMarkdown: 'What is the gradient?',
    backMarkdown: 'Vector of partial derivatives.',
    tags: ['math'],
    origin: 'manual',
    srsState: 'new',
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    lastRating: null,
    lastReviewedAt: null,
    nextReviewAt: NOW_ISO,
    deletedAt: null,
    updatedAt: NOW_ISO,
  };
}

function createTestApp(authenticatedUserId: string | null) {
  const presigner = createR2Presigner(
    {
      bucket: 'cianotes-private',
      endpoint: 'https://r2.example.invalid',
      accessKeyId: 'test-key',
      secretAccessKey: 'test-secret',
    },
    {
      signUrlFn: async (_client, cmd) => {
        const key = cmd.input.Key ?? '';
        return `https://signed.r2.cloudflarestorage.com/${key}?sig=test`;
      },
      now: () => Date.parse(NOW_ISO),
    },
  );

  const resolveSession = async () =>
    authenticatedUserId ? makeSession(authenticatedUserId) : null;

  const findUserAsset = vi.fn(async (userId: string, sha256: string) => {
    if (userId === USER_A && sha256 === SHA_A) {
      return { userId: USER_A, sha256: SHA_A, mimeType: 'application/pdf' as const, byteSize: 1024 };
    }
    return null;
  });

  const syncReviewCards = vi.fn(async (_userId: string, req) => ({
    serverCursor: NOW_ISO,
    cards: req.changes,
  }));

  return {
    app: createApiApp({
      resolveSession,
      assets: { presigner, findUserAsset },
      syncReviewCards,
    }),
    findUserAsset,
    syncReviewCards,
  };
}

describe('0001_initial_rls.sql migration', () => {
  const migrationPath = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../db/migrations/0001_initial_rls.sql',
  );
  const sqlText = fs.readFileSync(migrationPath, 'utf8');

  it('enables and forces RLS with app.current_user_id policy on all 8 tenant tables', () => {
    expect(TENANT_OWNED_TABLES).toHaveLength(8);
    for (const table of TENANT_OWNED_TABLES) {
      expect(sqlText).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
      expect(sqlText).toContain(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`);
      expect(sqlText).toContain(`CREATE POLICY tenant_isolation_${table} ON ${table}`);
    }
    const policyMatches = sqlText.match(/current_setting\('app\.current_user_id', true\)::uuid/g) ?? [];
    // USING + WITH CHECK for each of the 8 tenant tables = 16 occurrences
    expect(policyMatches.length).toBe(16);
  });

  it('enforces 16MB snapshot cap, GIN FTS index, and MIME allowlist excluding SVG', () => {
    expect(sqlText).toContain('octet_length(snapshot_blob) <= 16777216');
    expect(sqlText).toContain('USING GIN (search_tsv)');
    expect(sqlText).toContain(
      "mime_type IN ('application/pdf','image/png','image/jpeg','image/webp','image/gif')",
    );
    expect(sqlText.toLowerCase()).not.toContain("'image/svg+xml'");
  });
});

describe('withTenantContext RLS wrapper', () => {
  it('rejects non-UUID tenant identifiers before opening a transaction', async () => {
    const txSpy = vi.fn();
    const db: RlsDatabase = { transaction: txSpy };
    await expect(
      withTenantContext(db, "'; DROP TABLE notebooks; --", async () => 'nope'),
    ).rejects.toThrow();
    expect(txSpy).not.toHaveBeenCalled();
  });

  it('executes set_config with is_local = true inside a transaction', async () => {
    const executedQueries: unknown[] = [];
    const db: RlsDatabase = {
      async transaction(callback) {
        return callback({
          async execute(query) {
            executedQueries.push(query);
          },
        });
      },
    };

    const result = await withTenantContext(db, USER_A, async () => 'ok');
    expect(result).toBe('ok');
    expect(executedQueries).toHaveLength(1);

    const queryObj = executedQueries[0] as { queryChunks: Array<{ value?: string[] } | string> };
    const sqlChunks = queryObj.queryChunks
      .map((chunk) =>
        typeof chunk === 'string'
          ? chunk
          : Array.isArray(chunk?.value)
            ? chunk.value.join('')
            : '',
      )
      .join('');
    expect(sqlChunks).toContain("set_config('app.current_user_id',");
    expect(sqlChunks).toContain(', true)');
    expect(queryObj.queryChunks).toContain(USER_A);
  });
});

describe('auth config & middleware', () => {
  it('builds hardened Better Auth options without cookieCache or banned plugins', () => {
    const options = buildAuthOptions({
      baseURL: 'https://api.cianotes.app',
      secret: 's'.repeat(32),
      trustedOrigins: ['https://app.cianotes.app'],
      google: {
        clientId: 'google-client-id',
        clientSecret: 'google-client-secret',
      },
    });

    expect(options.emailAndPassword?.enabled).toBe(true);
    expect(options.session?.cookieCache?.enabled).toBe(false);
    expect(options.advanced?.useSecureCookies).toBe(true);
    expect(options.advanced?.defaultCookieAttributes).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
    });
    expect(options.account?.accountLinking?.requireLocalEmailVerified).toBe(true);
    expect(options.account?.accountLinking?.allowDifferentEmails).toBe(false);
    expect(options.plugins).toEqual([]);
    const googleProvider = options.socialProviders?.google;
    expect(typeof googleProvider).toBe('object');
    if (googleProvider && typeof googleProvider === 'object') {
      expect(googleProvider.scope).toEqual(['openid', 'email', 'profile']);
    }
  });

  it('emits unsafe-eval-free CSP, HSTS, and nosniff headers', async () => {
    const app = new Hono();
    app.use('*', securityHeaders());
    app.get('/ping', (c) => c.text('pong'));

    const res = await app.request('/ping');
    expect(res.status).toBe(200);
    const csp = res.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("'wasm-unsafe-eval'");
    expect(csp).not.toMatch(/['"]unsafe-eval['"]/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers.get('strict-transport-security')).toContain('max-age=63072000');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('permissions-policy')).toContain('camera=(self)');
  });

  it('requireAuth rejects unauthenticated requests with 401 and sets session context when valid', async () => {
    const app = new Hono<{ Variables: { session: AuthenticatedSession } }>();
    app.get(
      '/protected',
      requireAuth(async (req) =>
        req.headers.get('authorization') === 'Bearer valid' ? makeSession(USER_A) : null,
      ),
      (c) => c.json({ userId: c.get('session').userId }),
    );

    const unauth = await app.request('/protected');
    expect(unauth.status).toBe(401);

    const authed = await app.request('/protected', {
      headers: { authorization: 'Bearer valid' },
    });
    expect(authed.status).toBe(200);
    expect(await authed.json()).toEqual({ userId: USER_A });
  });
});

describe('magicBytes validator', () => {
  const enc = new TextEncoder();

  it('accepts valid PDF, PNG, JPEG, WebP, and GIF headers', () => {
    expect(validateMagicBytes(enc.encode('%PDF-1.7\n'), 'application/pdf')).toEqual({
      ok: true,
      mimeType: 'application/pdf',
    });
    expect(
      validateMagicBytes(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        'image/png',
      ),
    ).toEqual({ ok: true, mimeType: 'image/png' });
    expect(
      validateMagicBytes(new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00]), 'image/jpeg'),
    ).toEqual({ ok: true, mimeType: 'image/jpeg' });
    expect(validateMagicBytes(enc.encode('RIFF\x24\x00\x00\x00WEBPVP8 '), 'image/webp')).toEqual({
      ok: true,
      mimeType: 'image/webp',
    });
    expect(validateMagicBytes(enc.encode('GIF87a\x01\x00'), 'image/gif')).toEqual({
      ok: true,
      mimeType: 'image/gif',
    });
    expect(validateMagicBytes(enc.encode('GIF89a\x01\x00'), 'image/gif')).toEqual({
      ok: true,
      mimeType: 'image/gif',
    });
  });

  it('rejects raw SVG, BOM-prefixed SVG, HTML, XML, and spoofed MIME types', () => {
    const svg = enc.encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    expect(validateMagicBytes(svg, 'image/svg+xml').ok).toBe(false);
    expect(validateMagicBytes(svg, 'image/png').ok).toBe(false);

    const bomSvg = new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode('  <?xml version="1.0"?><svg/>')]);
    const bomRes = validateMagicBytes(bomSvg, 'image/png');
    expect(bomRes.ok).toBe(false);
    if (!bomRes.ok) expect(bomRes.code).toBe('forbidden_markup');

    const htmlRes = validateMagicBytes(enc.encode('<!DOCTYPE html><html><body>xss</body></html>'), 'image/jpeg');
    expect(htmlRes.ok).toBe(false);
    if (!htmlRes.ok) expect(htmlRes.code).toBe('forbidden_markup');

    const spoofRes = validateMagicBytes(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      'application/pdf',
    );
    expect(spoofRes.ok).toBe(false);
    if (!spoofRes.ok) expect(spoofRes.code).toBe('mime_mismatch');
  });
});

describe('r2Presigner', () => {
  it('enforces tenant key format, <=300s TTL, PUT headers, and GET attachment disposition', async () => {
    const commands: Array<{ cmd: PutObjectCommand | GetObjectCommand; expiresIn: number }> = [];
    const presigner = createR2Presigner(
      {
        bucket: 'cianotes-blobs',
        endpoint: 'https://r2.example.invalid',
        accessKeyId: 'ak',
        secretAccessKey: 'sk',
      },
      {
        signUrlFn: async (_client, cmd, options) => {
          commands.push({ cmd, expiresIn: options.expiresIn });
          return `https://signed.r2.cloudflarestorage.com/${cmd.input.Key}`;
        },
        now: () => Date.parse(NOW_ISO),
      },
    );

    expect(buildTenantObjectKey(USER_A, SHA_A)).toBe(`tenants/${USER_A}/blobs/${SHA_A}`);

    const upload = await presigner.presignUpload({
      userId: USER_A,
      sha256: SHA_A,
      mimeType: 'image/png',
      byteSize: 2048,
      ttlSeconds: MAX_PRESIGN_TTL_SECONDS,
    });
    expect(upload.objectKey).toBe(`tenants/${USER_A}/blobs/${SHA_A}`);
    expect(upload.requiredHeaders).toEqual({
      'Content-Type': 'image/png',
      'Content-Length': '2048',
    });

    const putCmd = commands[0]?.cmd as PutObjectCommand;
    expect(putCmd.input.ContentType).toBe('image/png');
    expect(putCmd.input.ContentLength).toBe(2048);
    expect(putCmd.input.Metadata?.['x-content-type-options']).toBe('nosniff');
    expect(commands[0]?.expiresIn).toBe(300);

    const download = await presigner.presignDownload({
      userId: USER_A,
      sha256: SHA_A,
      mimeType: 'application/pdf',
    });
    expect(download.contentType).toBe('application/pdf');
    const getCmd = commands[1]?.cmd as GetObjectCommand;
    expect(getCmd.input.ResponseContentDisposition).toBe('attachment');
    expect(getCmd.input.ResponseContentType).toBe('application/pdf');
    expect(commands[1]?.expiresIn).toBe(300);

    await expect(
      presigner.presignUpload({
        userId: USER_A,
        sha256: SHA_A,
        mimeType: 'image/png',
        byteSize: 100,
        ttlSeconds: 301,
      }),
    ).rejects.toThrow(/300/);
  });
});

describe('Hocuspocus room isolation & payload guards', () => {
  it('allows matching owner room and rejects cross-tenant, unowned, or malformed keys', async () => {
    const pageKeyA = buildYjsPageDocKey(USER_A, NOTEBOOK_A, PAGE_A);
    const metaKeyB = buildYjsMetaDocKey(USER_B, NOTEBOOK_A);

    const deps = {
      resolveSession: async (_req: Request, token: string) =>
        token === 'tok-a' ? makeSession(USER_A) : null,
      verifyNotebookOwnership: async (userId: string, nbId: string) =>
        userId === USER_A && nbId === NOTEBOOK_A,
    };

    const allowed = await validateRoomAccess({ token: 'tok-a', documentName: pageKeyA }, deps);
    expect(allowed.session.userId).toBe(USER_A);
    expect(allowed.parsedDocKey.kind).toBe('page');

    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: metaKeyB }, deps),
    ).rejects.toThrow(/cross-tenant/i);

    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: 'bad:doc:key' }, deps),
    ).rejects.toThrow(/invalid yjs doc key/i);

    await expect(
      validateRoomAccess({ token: 'invalid', documentName: pageKeyA }, deps),
    ).rejects.toThrow(/unauthorized/i);

    const otherNbKey = buildYjsMetaDocKey(USER_A, '99999999-9999-4999-8999-999999999999');
    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: otherNbKey }, deps),
    ).rejects.toThrow(/ownership/i);
  });

  it('enforces 2MB update cap, 16MB snapshot cap, and 5-minute session re-check disconnects', async () => {
    expect(() => assertYjsUpdateSize(new Uint8Array(MAX_YJS_UPDATE_BYTES))).not.toThrow();
    expect(() => assertYjsUpdateSize(new Uint8Array(MAX_YJS_UPDATE_BYTES + 1))).toThrow(/2097152/);

    expect(() => assertYjsSnapshotSize(new Uint8Array(MAX_YJS_SNAPSHOT_BYTES))).not.toThrow();
    expect(() => assertYjsSnapshotSize(new Uint8Array(MAX_YJS_SNAPSHOT_BYTES + 1))).toThrow(
      /16777216/,
    );

    expect(SESSION_RECHECK_MS).toBe(5 * 60 * 1000);

    let sessionValid = true;
    const registry = new SessionRecheckRegistry(async () =>
      sessionValid ? makeSession(USER_A) : null,
    );
    const closeSpy = vi.fn();
    const docKey = buildYjsMetaDocKey(USER_A, NOTEBOOK_A);
    const context: HocuspocusAuthContext = {
      session: makeSession(USER_A),
      docKey,
      parsedDocKey: { kind: 'meta', userId: USER_A, notebookId: NOTEBOOK_A },
      token: 'tok-a',
      requestHeaders: new Headers(),
    };
    const conn = {
      socketId: 'sock-1',
      context,
      request: new Request('http://127.0.0.1/sync'),
      close: closeSpy,
    };

    registry.register(conn);
    expect(registry.activeCount).toBe(1);
    expect(await registry.recheckOne(conn)).toBe(true);
    expect(closeSpy).not.toHaveBeenCalled();

    sessionValid = false;
    expect(await registry.recheckOne(conn)).toBe(false);
    expect(closeSpy).toHaveBeenCalledWith({ code: 4401, reason: 'Session expired or revoked' });
    expect(registry.activeCount).toBe(0);

    const storeSpy = vi.fn(async () => {});
    const hp = createHocuspocusServer({
      resolveSession: async () => makeSession(USER_A),
      verifyNotebookOwnership: async () => true,
      storeDocumentSnapshot: storeSpy,
    });
    const doc = new Y.Doc();
    doc.getMap('meta').set('title', 'Bio 204');
    await hp.hooks.onStoreDocument({
      document: doc as never,
      documentName: docKey,
      lastContext: context,
    } as never);
    expect(storeSpy).toHaveBeenCalledTimes(1);
    await hp.stop();
  });
});

describe('createApiApp HTTP endpoints', () => {
  it('serves /api/health publicly with security headers', async () => {
    const { app } = createTestApp(null);
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; service: string };
    expect(body.status).toBe('ok');
    expect(body.service).toBe('cianotes-api');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('protects /api/assets/presign-upload and rejects SVG', async () => {
    const unauth = createTestApp(null);
    const res401 = await unauth.app.request('/api/assets/presign-upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha256: SHA_A, mimeType: 'image/png', byteSize: 512 }),
    });
    expect(res401.status).toBe(401);

    const authed = createTestApp(USER_A);
    const resSvg = await authed.app.request('/api/assets/presign-upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha256: SHA_A, mimeType: 'image/svg+xml', byteSize: 512 }),
    });
    expect(resSvg.status).toBe(400);

    const res200 = await authed.app.request('/api/assets/presign-upload', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sha256: SHA_A, mimeType: 'image/png', byteSize: 512 }),
    });
    expect(res200.status).toBe(200);
    const payload = (await res200.json()) as { objectKey: string; requiredHeaders: Record<string, string> };
    expect(payload.objectKey).toBe(`tenants/${USER_A}/blobs/${SHA_A}`);
    expect(payload.requiredHeaders['Content-Type']).toBe('image/png');
  });

  it('checks ownership on /api/assets/:sha256/presign-download', async () => {
    const userA = createTestApp(USER_A);
    const okRes = await userA.app.request(`/api/assets/${SHA_A}/presign-download`);
    expect(okRes.status).toBe(200);

    const userB = createTestApp(USER_B);
    const missRes = await userB.app.request(`/api/assets/${SHA_A}/presign-download`);
    expect(missRes.status).toBe(404);
  });

  it('protects /api/sync/review-cards and blocks cross-tenant mutations', async () => {
    const unauth = createTestApp(null);
    const res401 = await unauth.app.request('/api/sync/review-cards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ since: null, changes: [] }),
    });
    expect(res401.status).toBe(401);

    const authed = createTestApp(USER_A);
    const res403 = await authed.app.request('/api/sync/review-cards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ since: null, changes: [makeReviewCard(USER_B)] }),
    });
    expect(res403.status).toBe(403);
    expect(authed.syncReviewCards).not.toHaveBeenCalled();

    const res200 = await authed.app.request('/api/sync/review-cards', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ since: null, changes: [makeReviewCard(USER_A)] }),
    });
    expect(res200.status).toBe(200);
    const body = (await res200.json()) as { serverCursor: string; cards: ReviewCard[] };
    expect(body.cards).toHaveLength(1);
    expect(body.cards[0]?.userId).toBe(USER_A);
  });
});
