import Dexie, { type Table } from 'dexie';
import { Sha256Schema, UuidSchema } from '@cianotes/shared-types';
import { getUserDatabaseName } from './dexieStore.js';

interface BlobFallbackRow {
  sha256: string;
  bytes: Uint8Array;
  updatedAt: number;
}

class BlobFallbackDexieDb extends Dexie {
  blobs!: Table<BlobFallbackRow, string>;

  constructor(userId: string) {
    super(getUserBlobFallbackDbName(userId));
    this.version(1).stores({
      blobs: 'sha256, updatedAt',
    });
  }
}

const memoryFallbackPartitions = new Map<string, Map<string, Uint8Array>>();

function getMemoryPartition(userId: string): Map<string, Uint8Array> {
  let partition = memoryFallbackPartitions.get(userId);
  if (!partition) {
    partition = new Map<string, Uint8Array>();
    memoryFallbackPartitions.set(userId, partition);
  }
  return partition;
}

export function getUserBlobFallbackDbName(userId: string): string {
  const validUserId = UuidSchema.parse(userId);
  return `cianotes_blobs_${validUserId}`;
}

export function getOpfsBlobPath(userId: string, sha256: string): string {
  const validUserId = UuidSchema.parse(userId);
  const validSha = Sha256Schema.parse(sha256);
  return `/opfs/users/${validUserId}/blobs/${validSha}`;
}

function hasOpfsSupport(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

function hasIndexedDbSupport(): boolean {
  return typeof indexedDB !== 'undefined';
}

function isNotFoundError(err: unknown): boolean {
  return (
    err !== null &&
    typeof err === 'object' &&
    'name' in err &&
    (err as { name: string }).name === 'NotFoundError'
  );
}

/**
 * Per-user content-addressed binary vault stored at OPFS `/opfs/users/${userId}/blobs/${sha256}`.
 * Falls back cleanly to a per-user IndexedDB blob database (`cianotes_blobs_${userId}`) or
 * an isolated in-memory partition when OPFS is unavailable.
 */
export class OpfsBlobVault {
  readonly userId: string;
  private fallbackDb: BlobFallbackDexieDb | null = null;

  constructor(userId: string) {
    this.userId = UuidSchema.parse(userId);
  }

  private getFallbackDb(): BlobFallbackDexieDb {
    if (!this.fallbackDb) {
      this.fallbackDb = new BlobFallbackDexieDb(this.userId);
    }
    return this.fallbackDb;
  }

  private async getBlobsDir(create: boolean): Promise<FileSystemDirectoryHandle | null> {
    if (!hasOpfsSupport()) return null;
    try {
      const root = await navigator.storage.getDirectory();
      const opfsDir = await root.getDirectoryHandle('opfs', { create });
      const usersDir = await opfsDir.getDirectoryHandle('users', { create });
      const userDir = await usersDir.getDirectoryHandle(this.userId, { create });
      return await userDir.getDirectoryHandle('blobs', { create });
    } catch (err) {
      if (!create && isNotFoundError(err)) return null;
      throw err;
    }
  }

  async put(sha256: string, bytes: Uint8Array): Promise<void> {
    const validSha = Sha256Schema.parse(sha256);
    const copy = bytes.slice();

    if (hasOpfsSupport()) {
      const dir = await this.getBlobsDir(true);
      if (dir) {
        const fileHandle = await dir.getFileHandle(validSha, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(copy);
        await writable.close();
        return;
      }
    }

    if (hasIndexedDbSupport()) {
      await this.getFallbackDb().blobs.put({
        sha256: validSha,
        bytes: copy,
        updatedAt: Date.now(),
      });
      return;
    }

    getMemoryPartition(this.userId).set(validSha, copy);
  }

  async get(sha256: string): Promise<Uint8Array | null> {
    const validSha = Sha256Schema.parse(sha256);

    if (hasOpfsSupport()) {
      const dir = await this.getBlobsDir(false);
      if (!dir) return null;
      try {
        const fileHandle = await dir.getFileHandle(validSha, { create: false });
        const file = await fileHandle.getFile();
        return new Uint8Array(await file.arrayBuffer());
      } catch (err) {
        if (isNotFoundError(err)) return null;
        throw err;
      }
    }

    if (hasIndexedDbSupport()) {
      const row = await this.getFallbackDb().blobs.get(validSha);
      return row ? new Uint8Array(row.bytes) : null;
    }

    const found = getMemoryPartition(this.userId).get(validSha);
    return found ? found.slice() : null;
  }

  async has(sha256: string): Promise<boolean> {
    const validSha = Sha256Schema.parse(sha256);

    if (hasOpfsSupport()) {
      const dir = await this.getBlobsDir(false);
      if (!dir) return false;
      try {
        await dir.getFileHandle(validSha, { create: false });
        return true;
      } catch (err) {
        if (isNotFoundError(err)) return false;
        throw err;
      }
    }

    if (hasIndexedDbSupport()) {
      const count = await this.getFallbackDb().blobs.where('sha256').equals(validSha).count();
      return count > 0;
    }

    return getMemoryPartition(this.userId).has(validSha);
  }

  async delete(sha256: string): Promise<void> {
    const validSha = Sha256Schema.parse(sha256);

    if (hasOpfsSupport()) {
      const dir = await this.getBlobsDir(false);
      if (!dir) return;
      try {
        await dir.removeEntry(validSha);
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
      return;
    }

    if (hasIndexedDbSupport()) {
      await this.getFallbackDb().blobs.delete(validSha);
      return;
    }

    getMemoryPartition(this.userId).delete(validSha);
  }

  async clear(): Promise<void> {
    if (hasOpfsSupport()) {
      try {
        const root = await navigator.storage.getDirectory();
        const opfsDir = await root.getDirectoryHandle('opfs', { create: false });
        const usersDir = await opfsDir.getDirectoryHandle('users', { create: false });
        await usersDir.removeEntry(this.userId, { recursive: true });
      } catch (err) {
        if (!isNotFoundError(err)) throw err;
      }
    }

    if (this.fallbackDb) {
      this.fallbackDb.close();
      this.fallbackDb = null;
    }
    if (hasIndexedDbSupport()) {
      await Dexie.delete(getUserBlobFallbackDbName(this.userId));
    }

    memoryFallbackPartitions.delete(this.userId);
  }

  close(): void {
    if (this.fallbackDb) {
      this.fallbackDb.close();
      this.fallbackDb = null;
    }
  }
}

/**
 * Shared-device sign-out purge: removes ONLY the specified user's IndexedDB database
 * (`cianotes_${userId}`), fallback blob DB (`cianotes_blobs_${userId}`), in-memory
 * blob partition, and OPFS `/opfs/users/${userId}/` directory.
 */
export async function wipeUserLocalData(userId: string): Promise<void> {
  const validUserId = UuidSchema.parse(userId);

  memoryFallbackPartitions.delete(validUserId);

  if (hasIndexedDbSupport()) {
    await Dexie.delete(getUserDatabaseName(validUserId));
    await Dexie.delete(getUserBlobFallbackDbName(validUserId));
  }

  if (hasOpfsSupport()) {
    try {
      const root = await navigator.storage.getDirectory();
      const opfsDir = await root.getDirectoryHandle('opfs', { create: false });
      const usersDir = await opfsDir.getDirectoryHandle('users', { create: false });
      await usersDir.removeEntry(validUserId, { recursive: true });
    } catch (err) {
      if (!isNotFoundError(err)) throw err;
    }
  }
}
