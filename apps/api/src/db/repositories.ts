import crypto from 'node:crypto';
import { and, asc, desc, eq, gt, isNull, lte, sql } from 'drizzle-orm';
import {
  AllowedUploadMimeSchema,
  PageDescriptorSchema,
  ReviewCardOriginSchema,
  ReviewCardTypeSchema,
  ReviewRatingSchema,
  Sha256Schema,
  SrsStateSchema,
  UPLOAD_LIMITS,
  UuidSchema,
  type AllowedUploadMime,
  type Folder,
  type NotebookSummary,
  type PageDescriptor,
  type ReviewCard,
  type ReviewCardDeltaSyncRequest,
  type ReviewCardDeltaSyncResponse,
} from '@cianotes/shared-types';
import { z } from 'zod';
import type { StoredAssetRecord } from '../assets/routes.js';
import { LibraryAccessError, type LibraryPayload, type LibraryRoutesDeps } from '../routes/library.js';
import type { AiUsageLedgerEntry } from '../services/geminiStudy.js';
import type { GoogleOAuthAccountStore, StoredGoogleVaultRow } from '../services/googleOAuth.js';
import { withTenantContext, type CiaNotesDatabase } from './rls.js';
import {
  aiUsageLedger,
  assets,
  folders,
  notebooks,
  oauthAccounts,
  reviewCards,
  yjsDocuments,
  type FolderRow,
  type NotebookRow,
  type OAuthAccountRow,
  type ReviewCardRow,
} from './schema.js';

const PageListJsonSchema = z.array(PageDescriptorSchema);
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function buildNotebookPagesDocKey(userId: string, notebookId: string): string {
  const validUserId = UuidSchema.parse(userId);
  const validNotebookId = UuidSchema.parse(notebookId);
  return `u:${validUserId}:nb:${validNotebookId}:pages`;
}

export interface RecordPendingAssetInput {
  userId: string;
  sha256: string;
  objectKey: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
  widthPx?: number;
  heightPx?: number;
  pageCount?: number;
  frameCount?: number;
}

export interface StoreDocumentSnapshotInput {
  userId: string;
  notebookId: string;
  pageId: string | null;
  docKey: string;
  stateVector: Uint8Array;
  snapshotBlob: Uint8Array;
}

export interface PgRepositories {
  assets: {
    findUserAsset(userId: string, sha256: string): Promise<StoredAssetRecord | null>;
    recordPendingAsset(asset: RecordPendingAssetInput): Promise<void>;
  };
  reviewCards: {
    syncReviewCards(
      userId: string,
      request: ReviewCardDeltaSyncRequest,
    ): Promise<ReviewCardDeltaSyncResponse>;
  };
  library: LibraryRoutesDeps & {
    getNotebookBackupFileId(userId: string, notebookId: string): Promise<string | null>;
    saveNotebookBackupFileId(
      userId: string,
      notebookId: string,
      driveFileId: string,
    ): Promise<void>;
  };
  yjsDocuments: {
    loadDocumentSnapshot(userId: string, docKey: string): Promise<Uint8Array | null>;
    storeDocumentSnapshot(payload: StoreDocumentSnapshotInput): Promise<void>;
  };
  googleOAuth: GoogleOAuthAccountStore;
  aiLedger: {
    recordUsage(entry: AiUsageLedgerEntry): Promise<void>;
  };
}

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapFolderRow(row: FolderRow): Folder {
  return {
    id: row.id,
    userId: row.userId,
    parentId: row.parentId ?? null,
    name: row.name,
    colorToken: row.colorToken,
    sortIndex: row.sortIndex,
    deletedAt: row.deletedAt ? toIso(row.deletedAt) : null,
    updatedAt: toIso(row.updatedAt),
  };
}

function mapNotebookRow(row: NotebookRow, dueReviewCount: number): NotebookSummary {
  return {
    id: row.id,
    userId: row.userId,
    folderId: row.folderId ?? null,
    title: row.title,
    coverSpec: row.coverSpec,
    defaultPageSpec: row.defaultPageSpec,
    lastOpenedPageId: row.lastOpenedPageId ?? null,
    pageCount: row.pageCount,
    driveBackupFileId: row.driveBackupFileId ?? null,
    isBookmarked: row.isBookmarked,
    dueReviewCount,
    deletedAt: row.deletedAt ? toIso(row.deletedAt) : null,
    createdAt: toIso(row.createdAt),
    updatedAt: toIso(row.updatedAt),
  };
}

function mapReviewCardRow(row: ReviewCardRow): ReviewCard {
  return {
    id: row.id,
    userId: row.userId,
    notebookId: row.notebookId,
    sourcePageId: row.sourcePageId ?? null,
    sourceRectPt: row.sourceRectPt ?? null,
    snippetAssetSha256: row.snippetAssetSha256 ? row.snippetAssetSha256.trim() : null,
    cardType: ReviewCardTypeSchema.parse(row.cardType),
    frontMarkdown: row.frontMarkdown,
    backMarkdown: row.backMarkdown,
    tags: [...row.tags],
    origin: ReviewCardOriginSchema.parse(row.origin),
    srsState: SrsStateSchema.parse(row.srsState),
    easeFactor: row.easeFactor,
    intervalDays: row.intervalDays,
    repetitions: row.repetitions,
    lapses: row.lapses,
    lastRating: row.lastRating ? ReviewRatingSchema.parse(row.lastRating) : null,
    lastReviewedAt: row.lastReviewedAt ? toIso(row.lastReviewedAt) : null,
    nextReviewAt: toIso(row.nextReviewAt),
    deletedAt: row.deletedAt ? toIso(row.deletedAt) : null,
    updatedAt: toIso(row.updatedAt),
  };
}

function mapOAuthRow(row: OAuthAccountRow): StoredGoogleVaultRow {
  const refreshToken =
    row.refreshTokenIv && row.refreshTokenCt && row.refreshTokenTag
      ? {
          kekVersion: row.kekVersion,
          iv: row.refreshTokenIv,
          ciphertext: row.refreshTokenCt,
          authTag: row.refreshTokenTag,
        }
      : null;

  const accessToken =
    row.accessTokenIv && row.accessTokenCt && row.accessTokenTag
      ? {
          kekVersion: row.kekVersion,
          iv: row.accessTokenIv,
          ciphertext: row.accessTokenCt,
          authTag: row.accessTokenTag,
        }
      : null;

  return {
    userId: row.userId,
    provider: 'google',
    providerAccountId: row.providerAccountId,
    grantedScopes: [...row.grantedScopes],
    kekVersion: row.kekVersion,
    refreshToken,
    accessToken,
    accessTokenExpiresAt: row.accessTokenExpiresAt ? toIso(row.accessTokenExpiresAt) : null,
    updatedAt: toIso(row.updatedAt),
  };
}

function extractPgErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const candidate = err as { code?: unknown; cause?: { code?: unknown } };
  if (typeof candidate.code === 'string') return candidate.code;
  if (candidate.cause && typeof candidate.cause.code === 'string') return candidate.cause.code;
  return undefined;
}

function decodePageListBlob(blob: Uint8Array): PageDescriptor[] {
  try {
    const parsedJson: unknown = JSON.parse(textDecoder.decode(blob));
    const validated = PageListJsonSchema.safeParse(parsedJson);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}

/**
 * Creates PostgreSQL repositories backed by Drizzle ORM where EVERY query against
 * tenant-owned tables executes strictly inside `withTenantContext(db, userId, ...)`.
 */
export function createPgRepositories(db: CiaNotesDatabase): PgRepositories {
  return {
    assets: {
      async findUserAsset(userId: string, sha256: string): Promise<StoredAssetRecord | null> {
        const validUserId = UuidSchema.parse(userId);
        const validSha = Sha256Schema.parse(sha256);

        return withTenantContext(db, validUserId, async (tx) => {
          const rows = await tx
            .select()
            .from(assets)
            .where(and(eq(assets.userId, validUserId), eq(assets.sha256, validSha)))
            .limit(1);

          const row = rows[0];
          if (!row) return null;
          return {
            userId: row.userId,
            sha256: row.sha256.trim(),
            mimeType: AllowedUploadMimeSchema.parse(row.mimeType),
            byteSize: row.byteSize,
          };
        });
      },

      async recordPendingAsset(input: RecordPendingAssetInput): Promise<void> {
        const validUserId = UuidSchema.parse(input.userId);
        const validSha = Sha256Schema.parse(input.sha256);
        const validMime = AllowedUploadMimeSchema.parse(input.mimeType);

        await withTenantContext(db, validUserId, async (tx) => {
          await tx
            .insert(assets)
            .values({
              userId: validUserId,
              sha256: validSha,
              objectKey: input.objectKey,
              mimeType: validMime,
              byteSize: input.byteSize,
              widthPx: input.widthPx ?? null,
              heightPx: input.heightPx ?? null,
              pageCount: input.pageCount ?? null,
              frameCount: input.frameCount ?? null,
            })
            .onConflictDoNothing({ target: [assets.userId, assets.sha256] });
        });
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
        }

        return withTenantContext(db, validUserId, async (tx) => {
          for (const card of request.changes) {
            const incomingUpdatedAt = new Date(card.updatedAt);
            const values = {
              id: card.id,
              userId: validUserId,
              notebookId: card.notebookId,
              sourcePageId: card.sourcePageId,
              sourceRectPt: card.sourceRectPt,
              snippetAssetSha256: card.snippetAssetSha256,
              cardType: card.cardType,
              frontMarkdown: card.frontMarkdown,
              backMarkdown: card.backMarkdown,
              tags: card.tags,
              origin: card.origin,
              srsState: card.srsState,
              easeFactor: card.easeFactor,
              intervalDays: card.intervalDays,
              repetitions: card.repetitions,
              lapses: card.lapses,
              lastRating: card.lastRating,
              lastReviewedAt: card.lastReviewedAt ? new Date(card.lastReviewedAt) : null,
              nextReviewAt: new Date(card.nextReviewAt),
              deletedAt: card.deletedAt ? new Date(card.deletedAt) : null,
              updatedAt: incomingUpdatedAt,
            };

            const existingRows = await tx
              .select({ id: reviewCards.id, userId: reviewCards.userId, updatedAt: reviewCards.updatedAt })
              .from(reviewCards)
              .where(and(eq(reviewCards.userId, validUserId), eq(reviewCards.id, card.id)))
              .limit(1);

            const existing = existingRows[0];
            if (!existing) {
              await tx
                .insert(reviewCards)
                .values(values)
                .onConflictDoUpdate({
                  target: reviewCards.id,
                  set: values,
                  setWhere: and(
                    eq(reviewCards.userId, validUserId),
                    lte(reviewCards.updatedAt, incomingUpdatedAt),
                  ),
                });
            } else if (existing.updatedAt.getTime() <= incomingUpdatedAt.getTime()) {
              await tx
                .update(reviewCards)
                .set(values)
                .where(and(eq(reviewCards.userId, validUserId), eq(reviewCards.id, card.id)));
            }
          }

          const conditions = [eq(reviewCards.userId, validUserId)];
          if (request.notebookId) {
            conditions.push(eq(reviewCards.notebookId, UuidSchema.parse(request.notebookId)));
          }
          if (request.since) {
            conditions.push(gt(reviewCards.updatedAt, new Date(request.since)));
          }

          const rows = await tx
            .select()
            .from(reviewCards)
            .where(and(...conditions))
            .orderBy(asc(reviewCards.updatedAt));

          const cards = rows.map(mapReviewCardRow);
          let cursorMs = Date.now();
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
        });
      },
    },

    library: {
      async getLibrary(userId: string): Promise<LibraryPayload> {
        const validUserId = UuidSchema.parse(userId);

        return withTenantContext(db, validUserId, async (tx) => {
          const folderRows = await tx
            .select()
            .from(folders)
            .where(and(eq(folders.userId, validUserId), isNull(folders.deletedAt)))
            .orderBy(asc(folders.sortIndex));

          const notebookRows = await tx
            .select()
            .from(notebooks)
            .where(and(eq(notebooks.userId, validUserId), isNull(notebooks.deletedAt)))
            .orderBy(desc(notebooks.updatedAt));

          const now = new Date();
          const dueRows = await tx
            .select({
              notebookId: reviewCards.notebookId,
              count: sql<number>`count(*)::int`,
            })
            .from(reviewCards)
            .where(
              and(
                eq(reviewCards.userId, validUserId),
                isNull(reviewCards.deletedAt),
                lte(reviewCards.nextReviewAt, now),
              ),
            )
            .groupBy(reviewCards.notebookId);

          const dueCounts = new Map<string, number>();
          for (const row of dueRows) {
            dueCounts.set(row.notebookId, Number(row.count) || 0);
          }

          const pageDocs = await tx
            .select({
              docKey: yjsDocuments.docKey,
              notebookId: yjsDocuments.notebookId,
              snapshotBlob: yjsDocuments.snapshotBlob,
            })
            .from(yjsDocuments)
            .where(and(eq(yjsDocuments.userId, validUserId), isNull(yjsDocuments.pageId)));

          const pagesByNotebook: Record<string, PageDescriptor[]> = {};
          const activeNotebookIds = new Set(notebookRows.map((nb) => nb.id));
          for (const doc of pageDocs) {
            if (!activeNotebookIds.has(doc.notebookId)) continue;
            if (doc.docKey !== buildNotebookPagesDocKey(validUserId, doc.notebookId)) continue;
            pagesByNotebook[doc.notebookId] = decodePageListBlob(doc.snapshotBlob);
          }

          return {
            folders: folderRows.map(mapFolderRow),
            notebooks: notebookRows.map((nb) => mapNotebookRow(nb, dueCounts.get(nb.id) ?? 0)),
            pagesByNotebook,
          };
        });
      },

      async upsertFolder(userId: string, folder: Folder): Promise<Folder> {
        const validUserId = UuidSchema.parse(userId);
        if (folder.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant folder mutation denied', 403);
        }

        try {
          return await withTenantContext(db, validUserId, async (tx) => {
            const values = {
              id: folder.id,
              userId: validUserId,
              parentId: folder.parentId,
              name: folder.name,
              colorToken: folder.colorToken,
              sortIndex: folder.sortIndex,
              deletedAt: folder.deletedAt ? new Date(folder.deletedAt) : null,
              updatedAt: new Date(folder.updatedAt),
            };

            const inserted = await tx
              .insert(folders)
              .values(values)
              .onConflictDoUpdate({
                target: folders.id,
                set: values,
                setWhere: eq(folders.userId, validUserId),
              })
              .returning();

            const saved = inserted[0];
            if (!saved) {
              throw new LibraryAccessError('forbidden', 'Cross-tenant folder mutation denied', 403);
            }
            return mapFolderRow(saved);
          });
        } catch (err) {
          if (err instanceof LibraryAccessError) throw err;
          const code = extractPgErrorCode(err);
          if (code === '23505' || code === '42501') {
            throw new LibraryAccessError('forbidden', 'Cross-tenant folder mutation denied', 403);
          }
          throw err;
        }
      },

      async upsertNotebook(userId: string, notebook: NotebookSummary): Promise<NotebookSummary> {
        const validUserId = UuidSchema.parse(userId);
        if (notebook.userId !== validUserId) {
          throw new LibraryAccessError('forbidden', 'Cross-tenant notebook mutation denied', 403);
        }

        try {
          return await withTenantContext(db, validUserId, async (tx) => {
            const values = {
              id: notebook.id,
              userId: validUserId,
              folderId: notebook.folderId,
              title: notebook.title,
              coverSpec: notebook.coverSpec,
              defaultPageSpec: notebook.defaultPageSpec,
              lastOpenedPageId: notebook.lastOpenedPageId,
              pageCount: notebook.pageCount,
              driveBackupFileId: notebook.driveBackupFileId,
              isBookmarked: notebook.isBookmarked,
              deletedAt: notebook.deletedAt ? new Date(notebook.deletedAt) : null,
              createdAt: new Date(notebook.createdAt),
              updatedAt: new Date(notebook.updatedAt),
            };

            const inserted = await tx
              .insert(notebooks)
              .values(values)
              .onConflictDoUpdate({
                target: notebooks.id,
                set: {
                  folderId: values.folderId,
                  title: values.title,
                  coverSpec: values.coverSpec,
                  defaultPageSpec: values.defaultPageSpec,
                  lastOpenedPageId: values.lastOpenedPageId,
                  pageCount: values.pageCount,
                  driveBackupFileId: values.driveBackupFileId,
                  isBookmarked: values.isBookmarked,
                  deletedAt: values.deletedAt,
                  updatedAt: values.updatedAt,
                },
                setWhere: eq(notebooks.userId, validUserId),
              })
              .returning();

            const saved = inserted[0];
            if (!saved) {
              throw new LibraryAccessError('forbidden', 'Cross-tenant notebook mutation denied', 403);
            }
            return mapNotebookRow(saved, notebook.dueReviewCount);
          });
        } catch (err) {
          if (err instanceof LibraryAccessError) throw err;
          const code = extractPgErrorCode(err);
          if (code === '23505' || code === '42501') {
            throw new LibraryAccessError('forbidden', 'Cross-tenant notebook mutation denied', 403);
          }
          throw err;
        }
      },

      async saveNotebookPages(
        userId: string,
        notebookId: string,
        pages: PageDescriptor[],
      ): Promise<PageDescriptor[]> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);
        const validatedPages = PageListJsonSchema.parse(pages);
        const snapshotBlob = textEncoder.encode(JSON.stringify(validatedPages));

        if (snapshotBlob.byteLength > UPLOAD_LIMITS.yjsSnapshotMaxBytes) {
          throw new LibraryAccessError(
            'payload_too_large',
            `Serialized page list exceeds ${UPLOAD_LIMITS.yjsSnapshotMaxBytes} byte limit`,
            413,
          );
        }

        const docKey = buildNotebookPagesDocKey(validUserId, validNotebookId);
        const now = new Date();

        return withTenantContext(db, validUserId, async (tx) => {
          const ownerRows = await tx
            .select({ id: notebooks.id })
            .from(notebooks)
            .where(and(eq(notebooks.userId, validUserId), eq(notebooks.id, validNotebookId)))
            .limit(1);

          if (!ownerRows[0]) {
            throw new LibraryAccessError('forbidden', 'Notebook ownership check failed', 403);
          }

          await tx
            .insert(yjsDocuments)
            .values({
              docKey,
              userId: validUserId,
              notebookId: validNotebookId,
              pageId: null,
              stateVector: new Uint8Array(0),
              snapshotBlob,
              extractedSearchText: null,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: yjsDocuments.docKey,
              set: {
                snapshotBlob,
                updatedAt: now,
              },
              setWhere: eq(yjsDocuments.userId, validUserId),
            });

          await tx
            .update(notebooks)
            .set({ pageCount: validatedPages.length, updatedAt: now })
            .where(and(eq(notebooks.userId, validUserId), eq(notebooks.id, validNotebookId)));

          return validatedPages;
        });
      },

      async deleteNotebook(userId: string, notebookId: string): Promise<boolean> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);

        return withTenantContext(db, validUserId, async (tx) => {
          const deleted = await tx
            .delete(notebooks)
            .where(and(eq(notebooks.userId, validUserId), eq(notebooks.id, validNotebookId)))
            .returning({ id: notebooks.id });

          return deleted.length > 0;
        });
      },

      async verifyNotebookOwnership(userId: string, notebookId: string): Promise<boolean> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);

        return withTenantContext(db, validUserId, async (tx) => {
          const rows = await tx
            .select({ id: notebooks.id })
            .from(notebooks)
            .where(
              and(
                eq(notebooks.userId, validUserId),
                eq(notebooks.id, validNotebookId),
                isNull(notebooks.deletedAt),
              ),
            )
            .limit(1);

          return rows.length > 0;
        });
      },

      async getNotebookBackupFileId(userId: string, notebookId: string): Promise<string | null> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);

        return withTenantContext(db, validUserId, async (tx) => {
          const rows = await tx
            .select({ driveBackupFileId: notebooks.driveBackupFileId })
            .from(notebooks)
            .where(and(eq(notebooks.userId, validUserId), eq(notebooks.id, validNotebookId)))
            .limit(1);

          return rows[0]?.driveBackupFileId ?? null;
        });
      },

      async saveNotebookBackupFileId(
        userId: string,
        notebookId: string,
        driveFileId: string,
      ): Promise<void> {
        const validUserId = UuidSchema.parse(userId);
        const validNotebookId = UuidSchema.parse(notebookId);

        await withTenantContext(db, validUserId, async (tx) => {
          await tx
            .update(notebooks)
            .set({ driveBackupFileId: driveFileId, updatedAt: new Date() })
            .where(and(eq(notebooks.userId, validUserId), eq(notebooks.id, validNotebookId)));
        });
      },
    },

    yjsDocuments: {
      async loadDocumentSnapshot(userId: string, docKey: string): Promise<Uint8Array | null> {
        const validUserId = UuidSchema.parse(userId);

        return withTenantContext(db, validUserId, async (tx) => {
          const rows = await tx
            .select({ snapshotBlob: yjsDocuments.snapshotBlob })
            .from(yjsDocuments)
            .where(and(eq(yjsDocuments.userId, validUserId), eq(yjsDocuments.docKey, docKey)))
            .limit(1);

          const blob = rows[0]?.snapshotBlob;
          return blob ? new Uint8Array(blob) : null;
        });
      },

      async storeDocumentSnapshot(payload: StoreDocumentSnapshotInput): Promise<void> {
        const validUserId = UuidSchema.parse(payload.userId);
        const validNotebookId = UuidSchema.parse(payload.notebookId);
        const validPageId = payload.pageId ? UuidSchema.parse(payload.pageId) : null;

        if (payload.snapshotBlob.byteLength > UPLOAD_LIMITS.yjsSnapshotMaxBytes) {
          throw new Error(
            `Yjs snapshot size ${payload.snapshotBlob.byteLength} exceeds maximum ${UPLOAD_LIMITS.yjsSnapshotMaxBytes} bytes`,
          );
        }

        await withTenantContext(db, validUserId, async (tx) => {
          await tx
            .insert(yjsDocuments)
            .values({
              docKey: payload.docKey,
              userId: validUserId,
              notebookId: validNotebookId,
              pageId: validPageId,
              stateVector: payload.stateVector,
              snapshotBlob: payload.snapshotBlob,
              updatedAt: new Date(),
            })
            .onConflictDoUpdate({
              target: yjsDocuments.docKey,
              set: {
                stateVector: payload.stateVector,
                snapshotBlob: payload.snapshotBlob,
                updatedAt: new Date(),
              },
              setWhere: eq(yjsDocuments.userId, validUserId),
            });
        });
      },
    },

    googleOAuth: {
      async getByUserId(userId: string): Promise<StoredGoogleVaultRow | null> {
        const validUserId = UuidSchema.parse(userId);

        return withTenantContext(db, validUserId, async (tx) => {
          const rows = await tx
            .select()
            .from(oauthAccounts)
            .where(and(eq(oauthAccounts.userId, validUserId), eq(oauthAccounts.provider, 'google')))
            .limit(1);

          const row = rows[0];
          return row ? mapOAuthRow(row) : null;
        });
      },

      async upsert(row: StoredGoogleVaultRow): Promise<void> {
        const validUserId = UuidSchema.parse(row.userId);

        await withTenantContext(db, validUserId, async (tx) => {
          const existingRows = await tx
            .select({ id: oauthAccounts.id })
            .from(oauthAccounts)
            .where(and(eq(oauthAccounts.userId, validUserId), eq(oauthAccounts.provider, 'google')))
            .limit(1);

          const values = {
            userId: validUserId,
            provider: 'google' as const,
            providerAccountId: row.providerAccountId,
            grantedScopes: [...row.grantedScopes],
            kekVersion: row.kekVersion,
            refreshTokenIv: row.refreshToken?.iv ?? null,
            refreshTokenCt: row.refreshToken?.ciphertext ?? null,
            refreshTokenTag: row.refreshToken?.authTag ?? null,
            accessTokenIv: row.accessToken?.iv ?? null,
            accessTokenCt: row.accessToken?.ciphertext ?? null,
            accessTokenTag: row.accessToken?.authTag ?? null,
            accessTokenExpiresAt: row.accessTokenExpiresAt
              ? new Date(row.accessTokenExpiresAt)
              : null,
            updatedAt: new Date(row.updatedAt),
          };

          const existing = existingRows[0];
          if (existing) {
            await tx
              .update(oauthAccounts)
              .set(values)
              .where(and(eq(oauthAccounts.id, existing.id), eq(oauthAccounts.userId, validUserId)));
          } else {
            await tx
              .insert(oauthAccounts)
              .values({
                id: crypto.randomUUID(),
                ...values,
              })
              .onConflictDoUpdate({
                target: [oauthAccounts.provider, oauthAccounts.providerAccountId],
                set: values,
                setWhere: eq(oauthAccounts.userId, validUserId),
              });
          }
        });
      },

      async deleteByUserId(userId: string): Promise<void> {
        const validUserId = UuidSchema.parse(userId);

        await withTenantContext(db, validUserId, async (tx) => {
          await tx
            .delete(oauthAccounts)
            .where(and(eq(oauthAccounts.userId, validUserId), eq(oauthAccounts.provider, 'google')));
        });
      },
    },

    aiLedger: {
      async recordUsage(entry: AiUsageLedgerEntry): Promise<void> {
        const validUserId = UuidSchema.parse(entry.userId);

        await withTenantContext(db, validUserId, async (tx) => {
          await tx.insert(aiUsageLedger).values({
            userId: validUserId,
            action: entry.action,
            model: entry.model,
            inputTokens: Math.max(0, Math.trunc(entry.inputTokens)),
            outputTokens: Math.max(0, Math.trunc(entry.outputTokens)),
            createdAt: new Date(entry.createdAt),
          });
        });
      },
    },
  };
}
