import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type ReviewCard,
} from '@cianotes/shared-types';
import type { CiaNotesDatabase } from '../db/rls.js';
import { createPgRepositories } from '../db/repositories.js';
import { createLocalDevStore } from '../devStore.js';
import { createApiApp } from '../index.js';
import { createRuntimeServer } from '../server.js';

const NOW_ISO = '2026-12-26T12:00:00.000Z';
const PDF_BYTES = new TextEncoder().encode('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF');
const PDF_SHA256 = crypto.createHash('sha256').update(PDF_BYTES).digest('hex');

function extractCookieHeader(response: Response): string {
  const setCookie = response.headers.get('set-cookie');
  if (!setCookie) {
    throw new Error('Expected Set-Cookie header');
  }
  return setCookie.split(';')[0] ?? '';
}

function makeFolder(userId: string, id: string): Folder {
  return {
    id,
    userId,
    parentId: null,
    name: 'Calculus',
    colorToken: 'stone',
    sortIndex: 'a0',
    deletedAt: null,
    updatedAt: NOW_ISO,
  };
}

function makeNotebook(userId: string, id: string, folderId: string | null): NotebookSummary {
  return {
    id,
    userId,
    folderId,
    title: 'Linear Algebra',
    coverSpec: {
      sizePreset: 'A4',
      binding: 'muji-cloth-tape',
      stock: 'kraft',
      colorToken: '#D8CFC2',
      label: {
        courseCode: 'MATH-201',
        title: 'Linear Algebra',
        position: 'middle-band',
        style: 'paper-label',
      },
      customArtAssetSha256: null,
      renderedCoverSha256: null,
    },
    defaultPageSpec: {
      sizePreset: 'A4',
      widthPt: 595.28,
      heightPt: 841.89,
      templateId: 'dot',
      paperStock: 'muji-ivory',
      grainIntensity: 'subtle',
    },
    lastOpenedPageId: null,
    pageCount: 1,
    driveBackupFileId: null,
    isBookmarked: false,
    dueReviewCount: 0,
    deletedAt: null,
    createdAt: NOW_ISO,
    updatedAt: NOW_ISO,
  };
}

function makePage(pageId: string): PageDescriptor {
  return {
    pageId,
    kind: 'paper',
    index: 'a0',
    templateId: 'ruled',
    paperStock: 'muji-ivory',
    grainIntensity: 'subtle',
    widthPt: 595.28,
    heightPt: 841.89,
    bookmarked: false,
    hasAnnotations: false,
    thumbRev: 0,
  };
}

function makeTestApp() {
  const store = createLocalDevStore({
    blobBaseUrl: 'http://127.0.0.1:8787',
  });
  const app = createApiApp({
    resolveSession: store.resolveSession,
    authHandler: store.authHandler,
    assets: {
      presigner: store.blobStore.presigner,
      findUserAsset: store.repositories.assets.findUserAsset,
      recordPendingAsset: store.repositories.assets.recordPendingAsset,
    },
    library: store.repositories.library,
    syncReviewCards: store.repositories.reviewCards.syncReviewCards,
    localBlobs: store.blobStore.routesDeps,
    corsOrigins: ['http://127.0.0.1:5173'],
    capabilities: {
      gemini: false,
      google: false,
      storage: 'local',
      authMode: 'local',
      wsUrl: 'ws://127.0.0.1:8788',
    },
  });
  return { store, app };
}

describe('local devStore auth & session lifecycle', () => {
  it('supports sign-up, duplicate 409, bad/good sign-in, session cookies, sign-out, and 401 guards', async () => {
    const { app } = makeTestApp();

    // Unauthenticated library requests fail with 401.
    const unauthLib = await app.request('http://127.0.0.1:8787/api/library');
    expect(unauthLib.status).toBe(401);

    const unauthSession = await app.request('http://127.0.0.1:8787/api/auth/get-session');
    expect(unauthSession.status).toBe(200);
    expect(await unauthSession.json()).toEqual({ user: null, session: null });

    // Sign-up succeeds with HttpOnly; SameSite=Lax cookie.
    const signUpRes = await app.request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'Alice@Example.edu',
        password: 'correct-horse-battery',
        name: 'Alice',
      }),
    });
    expect(signUpRes.status).toBe(200);
    const setCookie = signUpRes.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('cianotes_session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).not.toContain('Secure');

    const signUpJson = (await signUpRes.json()) as {
      user: { id: string; email: string; name: string; emailVerified: boolean };
      session: { id: string; userId: string; expiresAt: string };
    };
    expect(signUpJson.user.email).toBe('alice@example.edu');
    expect(signUpJson.user.name).toBe('Alice');
    expect(signUpJson.session.userId).toBe(signUpJson.user.id);

    const cookie = extractCookieHeader(signUpRes);

    // Duplicate sign-up returns 409.
    const dupRes = await app.request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.edu',
        password: 'another-valid-password',
      }),
    });
    expect(dupRes.status).toBe(409);

    // Bad password returns 401.
    const badLogin = await app.request('http://127.0.0.1:8787/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.edu',
        password: 'wrong-password-123',
      }),
    });
    expect(badLogin.status).toBe(401);

    // Valid sign-in over HTTPS sets Secure attribute.
    const goodLogin = await app.request('https://cianotes.local/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'alice@example.edu',
        password: 'correct-horse-battery',
      }),
    });
    expect(goodLogin.status).toBe(200);
    expect(goodLogin.headers.get('set-cookie')).toContain('Secure');

    // get-session resolves signed-in cookie.
    const sessRes = await app.request('http://127.0.0.1:8787/api/auth/get-session', {
      headers: { Cookie: cookie },
    });
    expect(sessRes.status).toBe(200);
    const sessJson = (await sessRes.json()) as {
      user: { id: string } | null;
      session: { userId: string } | null;
    };
    expect(sessJson.user?.id).toBe(signUpJson.user.id);
    expect(sessJson.session?.userId).toBe(signUpJson.user.id);

    // Sign-out invalidates the session.
    const signOutRes = await app.request('http://127.0.0.1:8787/api/auth/sign-out', {
      method: 'POST',
      headers: { Cookie: cookie },
    });
    expect(signOutRes.status).toBe(200);
    expect(signOutRes.headers.get('set-cookie')).toContain('Max-Age=0');

    const postSignOutSession = await app.request('http://127.0.0.1:8787/api/auth/get-session', {
      headers: { Cookie: cookie },
    });
    expect(await postSignOutSession.json()).toEqual({ user: null, session: null });

    const postSignOutLib = await app.request('http://127.0.0.1:8787/api/library', {
      headers: { Cookie: cookie },
    });
    expect(postSignOutLib.status).toBe(401);
  });

  it('persists hashed passwords and state atomically when dataDir is set', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cianotes-devstore-'));
    try {
      const store = createLocalDevStore({ dataDir: tmpDir });
      const res = await store.authHandler(
        new Request('http://127.0.0.1:8787/api/auth/sign-up/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'persist@example.edu',
            password: 'super-secret-password',
          }),
        }),
      );
      expect(res.status).toBe(200);
      await store.flush();

      const rawStore = await fs.readFile(path.join(tmpDir, 'store.json'), 'utf8');
      expect(rawStore).not.toContain('super-secret-password');

      const reloaded = createLocalDevStore({ dataDir: tmpDir });
      const login = await reloaded.authHandler(
        new Request('http://127.0.0.1:8787/api/auth/sign-in/email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: 'persist@example.edu',
            password: 'super-secret-password',
          }),
        }),
      );
      expect(login.status).toBe(200);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('/api/library tenant isolation', () => {
  it('isolates folders, notebooks, and pages per user and returns 403 on cross-tenant mutations', async () => {
    const { app } = makeTestApp();

    const signUpA = await app.request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@example.edu', password: 'password-a-123' }),
    });
    const cookieA = extractCookieHeader(signUpA);
    const userAId = ((await signUpA.json()) as { user: { id: string } }).user.id;

    const signUpB = await app.request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'b@example.edu', password: 'password-b-123' }),
    });
    const cookieB = extractCookieHeader(signUpB);
    const userBId = ((await signUpB.json()) as { user: { id: string } }).user.id;

    const folderId = '10000000-0000-4000-8000-000000000001';
    const notebookId = '20000000-0000-4000-8000-000000000001';
    const pageId = '30000000-0000-4000-8000-000000000001';

    const folderA = makeFolder(userAId, folderId);
    const notebookA = makeNotebook(userAId, notebookId, folderId);
    const pageA = makePage(pageId);

    const putFolder = await app.request(`http://127.0.0.1:8787/api/library/folders/${folderId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookieA },
      body: JSON.stringify(folderA),
    });
    expect(putFolder.status).toBe(200);

    const putNotebook = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify(notebookA),
      },
    );
    expect(putNotebook.status).toBe(200);

    const putPages = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}/pages`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieA },
        body: JSON.stringify({ pages: [pageA] }),
      },
    );
    expect(putPages.status).toBe(200);

    // User A sees their folder, notebook, and pages.
    const libA = await (
      await app.request('http://127.0.0.1:8787/api/library', { headers: { Cookie: cookieA } })
    ).json() as {
      folders: Folder[];
      notebooks: NotebookSummary[];
      pagesByNotebook: Record<string, PageDescriptor[]>;
    };
    expect(libA.folders).toHaveLength(1);
    expect(libA.notebooks).toHaveLength(1);
    expect(libA.pagesByNotebook[notebookId]).toHaveLength(1);

    // User B sees an empty library.
    const libB = await (
      await app.request('http://127.0.0.1:8787/api/library', { headers: { Cookie: cookieB } })
    ).json();
    expect(libB).toEqual({ folders: [], notebooks: [], pagesByNotebook: {} });

    // User B attempting to overwrite User A's notebook gets 403 (both direct and spoofed userId).
    const crossPutDirect = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({ ...notebookA, title: 'Hijacked' }),
      },
    );
    expect(crossPutDirect.status).toBe(403);

    const crossPutSpoofed = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({ ...notebookA, userId: userBId, title: 'Hijacked' }),
      },
    );
    expect(crossPutSpoofed.status).toBe(403);

    const crossPages = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}/pages`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Cookie: cookieB },
        body: JSON.stringify({ pages: [] }),
      },
    );
    expect(crossPages.status).toBe(403);

    const crossDelete = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}`,
      {
        method: 'DELETE',
        headers: { Cookie: cookieB },
      },
    );
    expect(crossDelete.status).toBe(403);

    // Owner delete succeeds.
    const ownerDelete = await app.request(
      `http://127.0.0.1:8787/api/library/notebooks/${notebookId}`,
      {
        method: 'DELETE',
        headers: { Cookie: cookieA },
      },
    );
    expect(ownerDelete.status).toBe(200);
    const libAAfter = (await (
      await app.request('http://127.0.0.1:8787/api/library', { headers: { Cookie: cookieA } })
    ).json()) as { notebooks: NotebookSummary[]; pagesByNotebook: Record<string, PageDescriptor[]> };
    expect(libAAfter.notebooks).toHaveLength(0);
    expect(libAAfter.pagesByNotebook[notebookId]).toBeUndefined();
  });
});

describe('local signed blob PUT/GET security', () => {
  it('round-trips valid PDF with nosniff and rejects raw SVG, SHA mismatch, and tampered HMAC', async () => {
    const { app } = makeTestApp();

    const signUp = await app.request('http://127.0.0.1:8787/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'blobs@example.edu', password: 'blob-password-123' }),
    });
    const cookie = extractCookieHeader(signUp);

    // Presign upload for valid PDF.
    const presignRes = await app.request('http://127.0.0.1:8787/api/assets/presign-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        sha256: PDF_SHA256,
        mimeType: 'application/pdf',
        byteSize: PDF_BYTES.byteLength,
      }),
    });
    expect(presignRes.status).toBe(200);
    const presign = (await presignRes.json()) as {
      uploadUrl: string;
      requiredHeaders: Record<string, string>;
    };

    // Tampered HMAC signature rejected with 403.
    const tamperedUrl = new URL(presign.uploadUrl);
    tamperedUrl.searchParams.set('sig', 'tampered-signature');
    const tamperedRes = await app.request(tamperedUrl.toString(), {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: PDF_BYTES,
    });
    expect(tamperedRes.status).toBe(403);

    // Raw SVG payload disguised as PDF rejected with 400.
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const svgSha = crypto.createHash('sha256').update(svgBytes).digest('hex');
    const svgPresignRes = await app.request('http://127.0.0.1:8787/api/assets/presign-upload', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        sha256: svgSha,
        mimeType: 'application/pdf',
        byteSize: svgBytes.byteLength,
      }),
    });
    const svgPresign = (await svgPresignRes.json()) as { uploadUrl: string };
    const svgPut = await app.request(svgPresign.uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: svgBytes,
    });
    expect(svgPut.status).toBe(400);

    // SHA mismatch rejected with 400 (same byte length, different bytes).
    const differentPdf = new TextEncoder().encode('%PDF-1.7\n2 0 obj<<>>endobj\n%%EOF');
    expect(differentPdf.byteLength).toBe(PDF_BYTES.byteLength);
    const mismatchPut = await app.request(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: differentPdf,
    });
    expect(mismatchPut.status).toBe(400);

    // Valid PDF upload succeeds.
    const putOk = await app.request(presign.uploadUrl, {
      method: 'PUT',
      headers: presign.requiredHeaders,
      body: PDF_BYTES,
    });
    expect(putOk.status).toBe(200);

    // Presign download and round-trip bytes with nosniff.
    const dlPresignRes = await app.request(
      `http://127.0.0.1:8787/api/assets/${PDF_SHA256}/presign-download`,
      { headers: { Cookie: cookie } },
    );
    expect(dlPresignRes.status).toBe(200);
    const dlPresign = (await dlPresignRes.json()) as { downloadUrl: string };

    const getRes = await app.request(dlPresign.downloadUrl);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toBe('application/pdf');
    expect(getRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(getRes.headers.get('content-disposition')).toBe('inline');
    expect(new Uint8Array(await getRes.arrayBuffer())).toEqual(PDF_BYTES);

    // Tampered GET signature fails with 403.
    const badGetUrl = new URL(dlPresign.downloadUrl);
    badGetUrl.searchParams.set('sig', 'invalid');
    const badGetRes = await app.request(badGetUrl.toString());
    expect(badGetRes.status).toBe(403);
  });
});

describe('createPgRepositories RLS wrapping', () => {
  it('executes set_config via withTenantContext before every query', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const notebookId = '22222222-2222-4222-8222-222222222222';
    const cardId = '33333333-3333-4333-8333-333333333333';
    const sha = 'b'.repeat(64);
    const events: string[] = [];

    function makeChain<T>(rows: T[]) {
      const promise = Promise.resolve(rows);
      const chain = {
        from() {
          events.push('from');
          return chain;
        },
        where() {
          events.push('where');
          return chain;
        },
        orderBy() {
          events.push('orderBy');
          return chain;
        },
        groupBy() {
          events.push('groupBy');
          return chain;
        },
        limit() {
          events.push('limit');
          return promise;
        },
        values() {
          events.push('values');
          return chain;
        },
        set() {
          events.push('set');
          return chain;
        },
        onConflictDoNothing() {
          events.push('onConflictDoNothing');
          return promise;
        },
        onConflictDoUpdate() {
          events.push('onConflictDoUpdate');
          return chain;
        },
        returning() {
          events.push('returning');
          return promise;
        },
        then: promise.then.bind(promise),
        catch: promise.catch.bind(promise),
        finally: promise.finally.bind(promise),
      };
      return chain;
    }

    const mockDb = {
      async transaction<T>(cb: (tx: unknown) => Promise<T>): Promise<T> {
        events.push('tx:begin');
        const tx = {
          async execute(query: unknown) {
            const sqlStr = JSON.stringify(query);
            expect(sqlStr).toContain('set_config');
            expect(sqlStr).toContain('app.current_user_id');
            events.push('tx:set_config');
            return [];
          },
          select() {
            events.push('tx:select');
            return makeChain([]);
          },
          insert() {
            events.push('tx:insert');
            return makeChain([]);
          },
          update() {
            events.push('tx:update');
            return makeChain([]);
          },
          delete() {
            events.push('tx:delete');
            return makeChain([]);
          },
        };
        return cb(tx);
      },
    } as unknown as CiaNotesDatabase;

    const repos = createPgRepositories(mockDb);

    // 1. assets
    events.length = 0;
    await repos.assets.findUserAsset(userId, sha);
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:select'));

    // 2. reviewCards
    events.length = 0;
    const card: ReviewCard = {
      id: cardId,
      userId,
      notebookId,
      sourcePageId: null,
      sourceRectPt: null,
      snippetAssetSha256: null,
      cardType: 'qa',
      frontMarkdown: 'Q',
      backMarkdown: 'A',
      tags: [],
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
    await repos.reviewCards.syncReviewCards(userId, { since: null, changes: [card] });
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:select'));

    // 3. library
    events.length = 0;
    await repos.library.getLibrary(userId);
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:select'));

    // 4. yjsDocuments
    events.length = 0;
    await repos.yjsDocuments.loadDocumentSnapshot(userId, `u:${userId}:nb:${notebookId}:meta`);
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:select'));

    // 5. googleOAuth
    events.length = 0;
    await repos.googleOAuth.getByUserId(userId);
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:select'));

    // 6. aiLedger
    events.length = 0;
    await repos.aiLedger.recordUsage({
      userId,
      action: 'transcribe',
      model: 'gemini-3-flash-preview',
      inputTokens: 100,
      outputTokens: 50,
      createdAt: NOW_ISO,
    });
    expect(events[0]).toBe('tx:begin');
    expect(events[1]).toBe('tx:set_config');
    expect(events.indexOf('tx:set_config')).toBeLessThan(events.indexOf('tx:insert'));
  });
});

describe('createRuntimeServer zero-config mode', () => {
  it('exposes capabilities on /api/health and enforces CORS allowlist', async () => {
    const runtime = createRuntimeServer({ CIANOTES_LOCAL_DATA_DIR: '' });
    const res = await runtime.app.request('http://127.0.0.1:8787/api/health', {
      headers: { Origin: 'http://127.0.0.1:5173' },
    });
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('http://127.0.0.1:5173');
    expect(res.headers.get('access-control-allow-credentials')).toBe('true');

    const json = (await res.json()) as {
      status: string;
      capabilities: {
        storage: string;
        authMode: string;
        gemini: boolean;
        google: boolean;
      };
    };
    expect(json.status).toBe('ok');
    expect(json.capabilities.storage).toBe('local');
    expect(json.capabilities.authMode).toBe('local');
    expect(json.capabilities.gemini).toBe(false);
    expect(json.capabilities.google).toBe(false);

    // Disallowed origin does not receive Access-Control-Allow-Origin.
    const evilRes = await runtime.app.request('http://127.0.0.1:8787/api/health', {
      headers: { Origin: 'https://evil.example' },
    });
    expect(evilRes.headers.get('access-control-allow-origin')).toBeNull();
  });
});
