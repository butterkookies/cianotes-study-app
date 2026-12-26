import 'fake-indexeddb/auto';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createApiApp,
  decryptTokenForUser,
  encryptTokenForUser,
  validateRoomAccess,
  withTenantContext,
  type AuthenticatedSession,
  type R2Presigner,
  type RlsDatabase,
  type RlsTransaction,
} from '@cianotes/api';
import {
  buildYjsMetaDocKey,
  buildYjsPageDocKey,
  type ReviewCard,
} from '@cianotes/shared-types';
import {
  DexieYjsStore,
  OpfsBlobVault,
  wipeUserLocalData,
} from '@cianotes/sync-client';
import { describe, expect, it, vi } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';
const NOTEBOOK_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const NOTEBOOK_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PAGE_A = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const CARD_A = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

const TENANT_TABLES = [
  'oauth_accounts',
  'folders',
  'notebooks',
  'yjs_documents',
  'assets',
  'user_stickers',
  'review_cards',
  'ai_usage_ledger',
] as const;

function makeMockPresigner(): R2Presigner {
  return {
    presignUpload: async ({ userId, sha256, mimeType }) => ({
      objectKey: `tenants/${userId}/blobs/${sha256}`,
      uploadUrl: `https://r2.example.invalid/tenants/${userId}/blobs/${sha256}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      requiredHeaders: { 'content-type': mimeType },
    }),
    presignDownload: async ({ userId, sha256, mimeType }) => ({
      downloadUrl: `https://r2.example.invalid/tenants/${userId}/blobs/${sha256}`,
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      contentType: mimeType,
    }),
  };
}

function makeReviewCard(userId: string): ReviewCard {
  const now = '2026-12-26T00:00:00.000Z';
  return {
    id: CARD_A,
    userId,
    notebookId: NOTEBOOK_A,
    sourcePageId: PAGE_A,
    sourceRectPt: null,
    snippetAssetSha256: null,
    cardType: 'qa',
    frontMarkdown: 'What is Force RLS?',
    backMarkdown: 'Row-level security enforced even for table owners.',
    tags: ['security'],
    origin: 'manual',
    srsState: 'new',
    easeFactor: 2.5,
    intervalDays: 0,
    repetitions: 0,
    lapses: 0,
    lastRating: null,
    lastReviewedAt: null,
    nextReviewAt: now,
    deletedAt: null,
    updatedAt: now,
  };
}

function makeSession(userId: string): AuthenticatedSession {
  return {
    userId,
    email: `${userId.slice(0, 8)}@example.edu`,
    emailVerified: true,
    sessionId: `sess-${userId.slice(0, 8)}`,
    expiresAt: '2027-01-01T00:00:00.000Z',
  };
}

describe('Phase 3 E2E — Multi-tenant isolation & RLS', () => {
  it('enables and forces RLS with transaction-local tenant setting on all 8 tenant tables', () => {
    const sqlPath = path.join(REPO_ROOT, 'apps/api/src/db/migrations/0001_initial_rls.sql');
    const migrationSql = fs.readFileSync(sqlPath, 'utf8');

    for (const table of TENANT_TABLES) {
      expect(migrationSql).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY;`);
      expect(migrationSql).toContain(`CREATE POLICY tenant_isolation_${table} ON ${table}`);
    }

    const settingMatches =
      migrationSql.match(/current_setting\('app\.current_user_id',\s*true\)::uuid/g) ?? [];
    expect(settingMatches.length).toBeGreaterThanOrEqual(TENANT_TABLES.length * 2);
  });

  it('rejects non-UUID / SQL injection inputs in withTenantContext and executes set_config(..., true)', async () => {
    const executedQueries: unknown[] = [];
    const tx: RlsTransaction = {
      execute: vi.fn(async (query) => {
        executedQueries.push(query);
      }),
    };
    const db: RlsDatabase<RlsTransaction> = {
      transaction: vi.fn(async (cb) => cb(tx)),
    };

    await expect(
      withTenantContext(db, "'; DROP TABLE notebooks; --", async () => 'bad'),
    ).rejects.toThrow();
    await expect(withTenantContext(db, 'not-a-uuid', async () => 'bad')).rejects.toThrow();
    expect(db.transaction).not.toHaveBeenCalled();

    const result = await withTenantContext(db, USER_A, async () => 'ok');
    expect(result).toBe('ok');
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(executedQueries).toHaveLength(1);

    const queryText = JSON.stringify(executedQueries[0]);
    expect(queryText).toContain('set_config');
    expect(queryText).toContain('app.current_user_id');
    expect(queryText).toContain('true');
    expect(queryText).toContain(USER_A);
  });

  it('enforces canonical Yjs room ownership and rejects cross-tenant or malformed keys', async () => {
    const sessionA = makeSession(USER_A);
    const deps = {
      resolveSession: vi.fn(async (_req: Request, token: string) =>
        token === 'tok-a' ? sessionA : null,
      ),
      verifyNotebookOwnership: vi.fn(
        async (userId: string, notebookId: string) => userId === USER_A && notebookId === NOTEBOOK_A,
      ),
    };

    const metaKey = buildYjsMetaDocKey(USER_A, NOTEBOOK_A);
    const pageKey = buildYjsPageDocKey(USER_A, NOTEBOOK_A, PAGE_A);

    const metaAccess = await validateRoomAccess({ token: 'tok-a', documentName: metaKey }, deps);
    expect(metaAccess.parsedDocKey.userId).toBe(USER_A);

    const pageAccess = await validateRoomAccess({ token: 'tok-a', documentName: pageKey }, deps);
    expect(pageAccess.parsedDocKey.kind).toBe('page');

    const crossTenantKey = buildYjsMetaDocKey(USER_B, NOTEBOOK_B);
    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: crossTenantKey }, deps),
    ).rejects.toThrow(/cross-tenant/i);

    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: 'notebooks/bad-key' }, deps),
    ).rejects.toThrow();

    await expect(
      validateRoomAccess({ token: 'tok-a', documentName: '' }, deps),
    ).rejects.toThrow();
  });

  it('binds AES-256-GCM OAuth tokens to userId AAD and rejects cross-tenant transplants', () => {
    const keys = { 1: crypto.randomBytes(32) };
    const encrypted = encryptTokenForUser({
      userId: USER_A,
      plaintext: '1//refresh-token-secret',
      kekVersion: 1,
      keys,
    });

    expect(
      decryptTokenForUser({ userId: USER_A, encrypted, keys }),
    ).toBe('1//refresh-token-secret');

    expect(() =>
      decryptTokenForUser({ userId: USER_B, encrypted, keys }),
    ).toThrow();
  });

  it('returns 401 unauthenticated across protected routes and 403 on cross-tenant review-card mutation', async () => {
    const app = createApiApp({
      resolveSession: async (req) => {
        const auth = req.headers.get('authorization');
        if (auth === 'Bearer user-a') return makeSession(USER_A);
        return null;
      },
      assets: {
        presigner: makeMockPresigner(),
        findUserAsset: async () => null,
      },
      syncReviewCards: async (_userId, req) => ({
        serverCursor: '2026-12-26T00:00:00.000Z',
        cards: req.changes,
      }),
    });

    const unauthChecks: Array<[string, RequestInit?]> = [
      ['/api/assets/presign-upload', { method: 'POST', body: '{}' }],
      [`/api/assets/${'a'.repeat(64)}/presign-download`],
      ['/api/sync/review-cards', { method: 'POST', body: '{}' }],
      ['/api/integrations/google/status'],
      ['/api/ai/explain', { method: 'POST', body: '{}' }],
    ];

    for (const [url, init] of unauthChecks) {
      const res = await app.request(url, init);
      expect(res.status, `${url} should require auth`).toBe(401);
    }

    const crossTenantRes = await app.request('/api/sync/review-cards', {
      method: 'POST',
      headers: {
        authorization: 'Bearer user-a',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        since: null,
        changes: [makeReviewCard(USER_B)],
      }),
    });
    expect(crossTenantRes.status).toBe(403);
  });

  it('isolates per-user DexieYjsStore and OpfsBlobVault partitions and purges only the signed-out user', async () => {
    const storeA = new DexieYjsStore(USER_A);
    const storeB = new DexieYjsStore(USER_B);
    const vaultA = new OpfsBlobVault(USER_A);
    const vaultB = new OpfsBlobVault(USER_B);
    const shaA = 'a'.repeat(64);
    const shaB = 'b'.repeat(64);

    try {
      const docKeyA = buildYjsPageDocKey(USER_A, NOTEBOOK_A, PAGE_A);
      const docKeyB = buildYjsPageDocKey(USER_B, NOTEBOOK_B, PAGE_A);

      // Cross-tenant local write rejected immediately.
      await expect(storeA.appendUpdate(docKeyB, new Uint8Array([0x00, 0x00]))).rejects.toThrow(
        /Cross-tenant/i,
      );

      await storeA.appendUpdate(docKeyA, new Uint8Array([0x00, 0x00]));
      await storeB.appendUpdate(docKeyB, new Uint8Array([0x00, 0x00]));
      await vaultA.put(shaA, new Uint8Array([1, 2, 3]));
      await vaultB.put(shaB, new Uint8Array([4, 5, 6]));

      expect(await storeA.getPendingUpdateCount(docKeyA)).toBe(1);
      expect(await storeB.getPendingUpdateCount(docKeyB)).toBe(1);
      expect(await vaultA.has(shaA)).toBe(true);
      expect(await vaultB.has(shaB)).toBe(true);

      // Sign-out wipe closes User A handles first, then removes ONLY User A partitions.
      storeA.close();
      vaultA.close();
      await wipeUserLocalData(USER_A);

      const reopenedA = new DexieYjsStore(USER_A);
      try {
        expect(await reopenedA.getPendingUpdateCount(docKeyA)).toBe(0);
      } finally {
        reopenedA.close();
      }
      expect(await vaultA.has(shaA)).toBe(false);

      // User B remains untouched.
      expect(await storeB.getPendingUpdateCount(docKeyB)).toBe(1);
      expect(await vaultB.has(shaB)).toBe(true);
    } finally {
      storeA.close();
      storeB.close();
      vaultA.close();
      vaultB.close();
      await wipeUserLocalData(USER_A);
      await wipeUserLocalData(USER_B);
    }
  });
});
