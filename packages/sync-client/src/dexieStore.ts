import Dexie, { type Table } from 'dexie';
import * as Y from 'yjs';
import {
  UPLOAD_LIMITS,
  UuidSchema,
  YjsDocKeySchema,
  parseYjsDocKey,
  type AllowedUploadMime,
  type Folder,
  type NotebookSummary,
  type ReviewCard,
} from '@cianotes/shared-types';

export const COMPACT_EVERY_N_UPDATES = 50;

export interface YjsSnapshotRow {
  docKey: string;
  snapshotUint8: Uint8Array;
  updatedAt: number;
}

export interface YjsUpdateRow {
  docKey: string;
  seq: number;
  updateUint8: Uint8Array;
  createdAt: number;
}

export type AssetOutboxStatus = 'pending' | 'uploading' | 'failed' | 'uploaded';

export interface AssetOutboxRow {
  sha256: string;
  mimeType: AllowedUploadMime;
  byteSize: number;
  status: AssetOutboxStatus;
  attempts: number;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface SyncCursorRow {
  key: string;
  cursor: string;
  updatedAt: number;
}

export function getUserDatabaseName(userId: string): string {
  const validUserId = UuidSchema.parse(userId);
  return `cianotes_${validUserId}`;
}

/**
 * Single per-user Dexie.js database (`cianotes_${userId}`) replacing `y-indexeddb`
 * so 300-page notebooks share one IndexedDB connection instead of 300 separate DBs.
 */
export class CiaNotesDexieDb extends Dexie {
  notebooks!: Table<NotebookSummary, string>;
  folders!: Table<Folder, string>;
  yjs_snapshots!: Table<YjsSnapshotRow, string>;
  yjs_updates!: Table<YjsUpdateRow, [string, number]>;
  review_cards!: Table<ReviewCard, string>;
  asset_outbox!: Table<AssetOutboxRow, string>;
  sync_cursors!: Table<SyncCursorRow, string>;

  constructor(userId: string) {
    super(getUserDatabaseName(userId));
    this.version(1).stores({
      notebooks: 'id, folderId, updatedAt, deletedAt, isBookmarked',
      folders: 'id, parentId, sortIndex, updatedAt',
      yjs_snapshots: 'docKey, updatedAt',
      yjs_updates: '[docKey+seq], docKey',
      review_cards: 'id, [notebookId+nextReviewAt], notebookId, updatedAt, deletedAt',
      asset_outbox: 'sha256, status, createdAt',
      sync_cursors: 'key',
    });
  }
}

export interface DexieYjsStoreOptions {
  db?: CiaNotesDexieDb;
  compactEveryNUpdates?: number;
}

export interface AppendUpdateResult {
  seq: number;
  compacted: boolean;
}

/**
 * Sharded Yjs persistence adapter backed by a single per-user Dexie.js DB.
 * Automatically compacts incremental stroke updates into `yjs_snapshots` via
 * `Y.mergeUpdates()` every 50 commits (`COMPACT_EVERY_N_UPDATES`).
 */
export class DexieYjsStore {
  readonly userId: string;
  readonly dbName: string;
  readonly db: CiaNotesDexieDb;
  readonly compactEveryNUpdates: number;
  private readonly ownsDb: boolean;

  constructor(userId: string, options: DexieYjsStoreOptions = {}) {
    this.userId = UuidSchema.parse(userId);
    this.dbName = getUserDatabaseName(this.userId);
    this.db = options.db ?? new CiaNotesDexieDb(this.userId);
    this.ownsDb = options.db === undefined;
    const threshold = options.compactEveryNUpdates ?? COMPACT_EVERY_N_UPDATES;
    if (!Number.isInteger(threshold) || threshold < 1) {
      throw new Error(`compactEveryNUpdates must be a positive integer (got ${threshold})`);
    }
    this.compactEveryNUpdates = threshold;
  }

  private assertOwnedDocKey(docKey: string): string {
    const validKey = YjsDocKeySchema.parse(docKey);
    const parsed = parseYjsDocKey(validKey);
    if (parsed.userId !== this.userId) {
      throw new Error(
        `Cross-tenant local storage access denied for doc "${validKey}" (owner mismatch)`,
      );
    }
    return validKey;
  }

  private async compactWithinTransaction(docKey: string): Promise<Uint8Array | null> {
    const snapshotRow = await this.db.yjs_snapshots.get(docKey);
    const updateRows = await this.db.yjs_updates
      .where('docKey')
      .equals(docKey)
      .toArray();
    updateRows.sort((a, b) => a.seq - b.seq);

    if (!snapshotRow && updateRows.length === 0) {
      return null;
    }

    const parts: Uint8Array[] = [];
    if (snapshotRow) {
      parts.push(new Uint8Array(snapshotRow.snapshotUint8));
    }
    for (const row of updateRows) {
      parts.push(new Uint8Array(row.updateUint8));
    }

    const merged = parts.length === 1 && parts[0] ? parts[0] : Y.mergeUpdates(parts);
    if (merged.byteLength > UPLOAD_LIMITS.yjsSnapshotMaxBytes) {
      throw new Error(
        `Compacted Yjs snapshot (${merged.byteLength}B) exceeds ${UPLOAD_LIMITS.yjsSnapshotMaxBytes}B limit`,
      );
    }

    await this.db.yjs_snapshots.put({
      docKey,
      snapshotUint8: merged.slice(),
      updatedAt: Date.now(),
    });
    await this.db.yjs_updates.where('docKey').equals(docKey).delete();

    return merged;
  }

  async loadDoc(docKey: string, doc: Y.Doc = new Y.Doc()): Promise<Y.Doc> {
    const validKey = this.assertOwnedDocKey(docKey);

    const { snapshotRow, updateRows } = await this.db.transaction(
      'r',
      this.db.yjs_snapshots,
      this.db.yjs_updates,
      async () => {
        const snapshot = await this.db.yjs_snapshots.get(validKey);
        const updates = await this.db.yjs_updates
          .where('docKey')
          .equals(validKey)
          .toArray();
        updates.sort((a, b) => a.seq - b.seq);
        return { snapshotRow: snapshot, updateRows: updates };
      },
    );

    if (snapshotRow) {
      Y.applyUpdate(doc, new Uint8Array(snapshotRow.snapshotUint8), 'dexie-load');
    }
    for (const row of updateRows) {
      Y.applyUpdate(doc, new Uint8Array(row.updateUint8), 'dexie-load');
    }

    return doc;
  }

  async appendUpdate(docKey: string, update: Uint8Array): Promise<AppendUpdateResult> {
    const validKey = this.assertOwnedDocKey(docKey);
    if (update.byteLength > UPLOAD_LIMITS.yjsUpdateMaxBytes) {
      throw new Error(
        `Yjs update (${update.byteLength}B) exceeds ${UPLOAD_LIMITS.yjsUpdateMaxBytes}B limit`,
      );
    }

    return this.db.transaction(
      'rw',
      this.db.yjs_snapshots,
      this.db.yjs_updates,
      async () => {
        const existing = await this.db.yjs_updates
          .where('docKey')
          .equals(validKey)
          .toArray();
        let maxSeq = 0;
        for (const row of existing) {
          if (row.seq > maxSeq) maxSeq = row.seq;
        }
        const seq = maxSeq + 1;

        await this.db.yjs_updates.put({
          docKey: validKey,
          seq,
          updateUint8: update.slice(),
          createdAt: Date.now(),
        });

        const totalPending = existing.length + 1;
        let compacted = false;
        if (totalPending >= this.compactEveryNUpdates) {
          await this.compactWithinTransaction(validKey);
          compacted = true;
        }

        return { seq, compacted };
      },
    );
  }

  async compactDoc(docKey: string): Promise<Uint8Array | null> {
    const validKey = this.assertOwnedDocKey(docKey);
    return this.db.transaction(
      'rw',
      this.db.yjs_snapshots,
      this.db.yjs_updates,
      async () => this.compactWithinTransaction(validKey),
    );
  }

  async deleteDoc(docKey: string): Promise<void> {
    const validKey = this.assertOwnedDocKey(docKey);
    await this.db.transaction(
      'rw',
      this.db.yjs_snapshots,
      this.db.yjs_updates,
      async () => {
        await this.db.yjs_snapshots.delete(validKey);
        await this.db.yjs_updates.where('docKey').equals(validKey).delete();
      },
    );
  }

  async getPendingUpdateCount(docKey: string): Promise<number> {
    const validKey = this.assertOwnedDocKey(docKey);
    return this.db.yjs_updates.where('docKey').equals(validKey).count();
  }

  async hasSnapshot(docKey: string): Promise<boolean> {
    const validKey = this.assertOwnedDocKey(docKey);
    const row = await this.db.yjs_snapshots.get(validKey);
    return row !== undefined;
  }

  close(): void {
    if (this.ownsDb) {
      this.db.close();
    }
  }
}
